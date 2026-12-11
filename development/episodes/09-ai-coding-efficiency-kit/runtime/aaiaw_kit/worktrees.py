"""Root-owned, offline Git snapshots and existing-file proposals (Linux only).

This module runs only fixed local Git built-ins. It never runs worker code,
verification commands, hooks, filters, clients, or a cleanup command. Native Git
worktrees share administration: source files/index/HEAD are preserved, but Git
adds its worktree registration. A worktree is NOT an OS security sandbox.

The caller must trust the installed Git/Python runtime and absolute executable
search path, establish provenance (``trusted=True`` is an assertion, not a trust
detector), own the storage directory, and exclude concurrent mutation of
the source, Git configuration/objects, candidate, and evidence. The caller also
owns cross-job path leases, transport/tool permissions, and result acceptance.
Never give a worker this handle, Python execution, or filesystem tools. Give it
only FileEvidence and accept only Replacement values through trusted root code.

Supported sources are complete, ordinary local checkouts. Includes, attributes,
hooks, filters, fsmonitor, sparse/partial repositories, links, replacement objects,
and unsupported configuration are refused, not disabled. No network, credential,
policy, or global configuration changes are attempted. Unsupported native Git or
descriptor primitives fail closed. No Windows compatibility is claimed.

Application writes existing pinned descriptors without creating/deleting/renaming
targets or changing modes. A batch is NOT atomic. On failure it is one-shot and
retains the candidate, original/proposed bytes, completed paths, and uncertain
path. It never rolls back or removes evidence. Caller-led recovery is separate.
"""

from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass, field
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import shutil
import signal
import stat
import subprocess
import sys
import time
from typing import Iterator, Sequence
import unicodedata
import uuid

from .core import KitError


class WorktreeError(KitError):
    """A refusal or incomplete operation; locations identify retained evidence."""

    def __init__(self, message: str, *, candidate: Path | None = None,
                 evidence_dir: Path | None = None, applied_paths: tuple[str, ...] = (),
                 uncertain_path: str | None = None, lifecycle_unresolved: bool = False):
        super().__init__(message)
        self.candidate = candidate
        self.evidence_dir = evidence_dir
        self.applied_paths = applied_paths
        self.uncertain_path = uncertain_path
        self.lifecycle_unresolved = lifecycle_unresolved


@dataclass(frozen=True)
class Limits:
    file_bytes: int = 131072
    total_read_bytes: int = 524288
    proposal_bytes: int = 524288
    max_assigned_files: int = 16
    snapshot_files: int = 10000
    snapshot_bytes: int = 67108864
    git_output_bytes: int = 4194304
    git_timeout_seconds: int = 15

    def __post_init__(self):
        ceilings = (131072, 524288, 524288, 16, 10000, 67108864, 4194304, 15)
        for name, ceiling in zip(self.__dataclass_fields__, ceilings):
            value = getattr(self, name)
            if type(value) is not int or not 1 <= value <= ceiling:
                raise WorktreeError("Limits must be positive integers within the supported ceilings.")


@dataclass(frozen=True)
class FileEvidence:
    path: str
    sha256: str
    content_utf8: str


@dataclass(frozen=True)
class Replacement:
    path: str
    expected_sha256: str
    content_utf8: str


@dataclass(frozen=True)
class _PreparedFile:
    path: str
    identity: tuple[int, ...]
    original: bytes
    replacement: bytes


@dataclass(frozen=True)
class PreparedReplacements:
    """Opaque root-owned value. Do not construct or deserialize worker handles."""

    _files: tuple[_PreparedFile, ...]
    _owner: object


@dataclass(frozen=True)
class ApplicationReport:
    applied_paths: tuple[str, ...]
    evidence_dir: Path


@dataclass
class _State:
    prepared: PreparedReplacements | None = None
    consumed: bool = False


def _supported() -> None:
    required = ("O_PATH", "O_NOFOLLOW", "O_DIRECTORY", "O_CLOEXEC")
    if (sys.platform != "linux" or any(not hasattr(os, flag) for flag in required)
            or os.open not in os.supports_dir_fd or os.stat not in os.supports_dir_fd
            or not Path("/proc/self/fd").is_dir()):
        raise WorktreeError("Safe snapshot support requires Linux descriptor and procfs primitives.")


def _identity(value: os.stat_result) -> tuple[int, ...]:
    return (value.st_dev, value.st_ino, value.st_mode, value.st_nlink, value.st_size,
            value.st_mtime_ns, value.st_ctime_ns)


def _reparse(value: os.stat_result) -> bool:
    return bool(getattr(value, "st_file_attributes", 0)
                & getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 1024))


def _regular(value: os.stat_result) -> None:
    if not stat.S_ISREG(value.st_mode) or value.st_nlink != 1 or _reparse(value):
        raise WorktreeError("Only single-link regular files are supported.")


def _absolute(path: str | Path) -> Path:
    value = Path(path).absolute()
    if ".." in value.parts or any(ord(char) < 32 for char in str(value)):
        raise WorktreeError("Use an unambiguous absolute filesystem path.")
    return value


@contextmanager
def _directory(path: Path) -> Iterator[int]:
    """Open every directory component without following filesystem links."""
    fd = os.open("/", os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
    try:
        for part in _absolute(path).parts[1:]:
            next_fd = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
                              | os.O_CLOEXEC, dir_fd=fd)
            os.close(fd)
            fd = next_fd
            if _reparse(os.fstat(fd)):
                raise WorktreeError("Linked or reparse directories are unsupported.")
        yield fd
    finally:
        os.close(fd)


_RESERVED = {"con", "prn", "aux", "nul", "conin$", "conout$"}
_RESERVED.update(f"{prefix}{number}" for prefix in ("com", "lpt") for number in range(1, 10))
_PROTECTED = {".git", ".codex", ".claude", ".agents", ".aaiaw-kit"}


def _relative(name: str, *, assignment: bool = False) -> str:
    if (not isinstance(name, str) or not name or "\\" in name or ":" in name
            or any(ord(c) < 32 or ord(c) == 127 for c in name)):
        raise WorktreeError("Paths must be canonical repository-relative names.")
    try:
        name.encode("utf-8", "strict")
    except UnicodeError as error:
        raise WorktreeError("Paths must be valid UTF-8.") from error
    parts = name.split("/")
    if len(parts) > 64:
        raise WorktreeError("Paths exceed the supported 64-component depth.")
    for part in parts:
        if (part in {"", ".", ".."} or part.endswith((".", " "))
                or unicodedata.normalize("NFC", part) != part
                or part.split(".", 1)[0].casefold() in _RESERVED):
            raise WorktreeError("Ambiguous or nonportable paths are unsupported.")
        lower = part.casefold()
        if lower == ".git" or lower in {".gitattributes", ".gitmodules"}:
            raise WorktreeError("Git control paths and attribute processing are unsupported.")
        if assignment and (lower in _PROTECTED or lower in {"agents.md", "claude.md"}):
            raise WorktreeError("Assignments cannot change instruction or client control files.")
    return name


def _names(names: Sequence[str], *, assignment: bool = False) -> tuple[str, ...]:
    result, prefixes, files, directories = [], {}, set(), set()
    for name in names:
        name = _relative(name, assignment=assignment)
        if name in files:
            raise WorktreeError("Duplicate paths are unsupported.")
        parts = name.split("/")
        for index in range(1, len(parts) + 1):
            prefix = "/".join(parts[:index])
            key = prefix.casefold()
            if key in prefixes and prefixes[key] != prefix:
                raise WorktreeError("Case or normalization aliases are unsupported.")
            if index < len(parts) and prefix in files:
                raise WorktreeError("File/directory ownership conflicts are unsupported.")
            if index < len(parts):
                directories.add(prefix)
            prefixes[key] = prefix
        if name in directories:
            raise WorktreeError("File/directory ownership conflicts are unsupported.")
        files.add(name)
        result.append(name)
    return tuple(result)


@contextmanager
def _file(root: Path, name: str, *, write: bool = False, metadata: bool = False):
    """O_PATH inspects a leaf before opening it, including FIFO/device cases."""
    if metadata:
        if not name or name in {".", ".."} or "/" in name or "\\" in name:
            raise WorktreeError("Metadata reads require a coordinator-owned basename.")
    else:
        _relative(name)
    parts = name.split("/")
    with _directory(root) as root_fd:
        parent = os.dup(root_fd)
        pin = data_fd = None
        try:
            for part in parts[:-1]:
                next_fd = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
                                  | os.O_CLOEXEC, dir_fd=parent)
                os.close(parent)
                parent = next_fd
                if _reparse(os.fstat(parent)):
                    raise WorktreeError("Reparse directories are unsupported.")
            pin = os.open(parts[-1], os.O_PATH | os.O_NOFOLLOW | os.O_CLOEXEC, dir_fd=parent)
            pinned = os.fstat(pin)
            _regular(pinned)
            data_fd = os.open(f"/proc/self/fd/{pin}",
                              (os.O_RDWR if write else os.O_RDONLY) | os.O_CLOEXEC)
            if _identity(os.fstat(data_fd)) != _identity(pinned):
                raise WorktreeError("File identity changed while opening it.")
            named = os.stat(parts[-1], dir_fd=parent, follow_symlinks=False)
            if _identity(named) != _identity(pinned):
                raise WorktreeError("File path changed while opening it.")
            yield data_fd
            current = os.stat(parts[-1], dir_fd=parent, follow_symlinks=False)
            _regular(current)
            if (current.st_dev, current.st_ino) != (pinned.st_dev, pinned.st_ino):
                raise WorktreeError("File path changed during the operation.")
        finally:
            for fd in (data_fd, pin, parent):
                if fd is not None:
                    os.close(fd)


def _read_fd(fd: int, limit: int) -> tuple[bytes, tuple[int, ...]]:
    before = os.fstat(fd)
    _regular(before)
    if before.st_size > limit:
        raise WorktreeError("File exceeds its byte limit.")
    os.lseek(fd, 0, os.SEEK_SET)
    chunks, remaining = [], limit + 1
    while remaining:
        chunk = os.read(fd, min(65536, remaining))
        if not chunk:
            break
        chunks.append(chunk)
        remaining -= len(chunk)
    data = b"".join(chunks)
    after = os.fstat(fd)
    _regular(after)
    if len(data) > limit or _identity(before) != _identity(after):
        raise WorktreeError("File changed during a bounded read.")
    return data, _identity(after)


def _read(root: Path, name: str, limit: int) -> tuple[bytes, tuple[int, ...]]:
    with _file(root, name) as fd:
        return _read_fd(fd, limit)


def _absolute_bytes(path: Path, limit: int = 16777216) -> bytes:
    # Metadata names such as .git are allowed as parent directories, never assignments.
    with _file(path.parent, path.name, metadata=True) as fd:
        return _read_fd(fd, limit)[0]


def _text(data: bytes) -> str:
    if b"\0" in data:
        raise WorktreeError("Assigned files and proposals must be UTF-8 text without NUL.")
    try:
        return data.decode("utf-8", "strict")
    except UnicodeError as error:
        raise WorktreeError("Assigned files and proposals must be valid UTF-8.") from error


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _scan(root: Path, limit: int, *, skip_git: bool = False) -> dict[str, os.stat_result]:
    result: dict[str, os.stat_result] = {}
    count = 0

    def walk(fd: int, prefix: str):
        nonlocal count
        if prefix.count("/") >= 64:
            raise WorktreeError("Filesystem inventory exceeds the supported directory depth.")
        for name in sorted(os.listdir(fd)):
            if skip_git and not prefix and name == ".git":
                continue
            count += 1
            if count > limit:
                raise WorktreeError("Filesystem inventory exceeds its limit.")
            relative = f"{prefix}/{name}" if prefix else name
            value = os.stat(name, dir_fd=fd, follow_symlinks=False)
            if _reparse(value):
                raise WorktreeError("Reparse points are unsupported.")
            if stat.S_ISDIR(value.st_mode):
                child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
                                | os.O_CLOEXEC, dir_fd=fd)
                try:
                    walk(child, relative)
                finally:
                    os.close(child)
            else:
                _regular(value)
                result[relative] = value

    with _directory(root) as root_fd:
        walk(root_fd, "")
    return result


@dataclass(frozen=True)
class _Git:
    executable: str
    source: Path
    environment: dict[str, str]
    limits: Limits

    def run(self, *args: str) -> bytes:
        argv = [self.executable, "--no-pager", "--no-optional-locks", "--no-lazy-fetch",
                "--no-replace-objects", "--literal-pathspecs", *args]
        process = subprocess.Popen(argv, cwd=self.source, env=self.environment, shell=False,
                                   stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, close_fds=True, start_new_session=True)
        output = {"stdout": bytearray(), "stderr": bytearray()}
        deadline = time.monotonic() + self.limits.git_timeout_seconds
        try:
            with selectors.DefaultSelector() as selector:
                selector.register(process.stdout, selectors.EVENT_READ, "stdout")
                selector.register(process.stderr, selectors.EVENT_READ, "stderr")
                while selector.get_map():
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        raise WorktreeError("Local Git operation exceeded its deadline.")
                    for key, _ in selector.select(min(remaining, 0.1)):
                        chunk = os.read(key.fileobj.fileno(), 65536)
                        if not chunk:
                            selector.unregister(key.fileobj)
                            continue
                        output[key.data].extend(chunk)
                        if sum(map(len, output.values())) > self.limits.git_output_bytes:
                            raise WorktreeError("Local Git output exceeded its capture limit.")
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise WorktreeError("Local Git operation exceeded its deadline.")
                if process.wait(timeout=remaining):
                    raise WorktreeError("Local Git refused the operation; no fallback was attempted.")
                if _group_exists(process.pid):
                    raise WorktreeError("Local Git left a running process group; snapshot is incomplete.")
            return bytes(output["stdout"])
        except subprocess.TimeoutExpired as error:
            raise WorktreeError("Local Git operation exceeded its deadline.") from error
        finally:
            stopped = _stop_git_group(process)
            process.stdout.close()
            process.stderr.close()
            if not stopped:
                raise WorktreeError("Owned Git process termination could not be confirmed; retain evidence.",
                                    lifecycle_unresolved=True)


def _group_exists(group: int) -> bool:
    try:
        os.killpg(group, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def _stop_git_group(process: subprocess.Popen) -> bool:
    """Stop only the new session owned by this invocation, with a bounded wait.

    Verified local Git does not daemonize. An unexpected surviving group remains
    unresolved, never evidence of safe cleanup. No worker-supplied PID is used.
    """
    deadline = time.monotonic() + 2.0
    try:
        if process.poll() is None and os.getpgid(process.pid) != process.pid:
            return False
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait(timeout=max(0.001, deadline - time.monotonic()))
        while _group_exists(process.pid):
            if time.monotonic() >= deadline:
                return False
            time.sleep(0.01)
        return True
    except (OSError, subprocess.TimeoutExpired):
        return False


def _git(source: Path, limits: Limits) -> _Git:
    if any(key.startswith("GIT_") and key != "GIT_PAGER" for key in os.environ):
        raise WorktreeError("Inherited Git overrides are unsupported; review them in the caller.")
    search_path = os.environ.get("PATH", "")
    for entry in search_path.split(os.pathsep):
        if not entry or not Path(entry).is_absolute() or ".." in Path(entry).parts:
            raise WorktreeError("Git requires a trusted absolute executable search path.")
        resolved = Path(entry).resolve()
        if resolved == source or source in resolved.parents:
            raise WorktreeError("Repository-local executable search paths are unsupported.")
    executable = shutil.which("git")
    if not executable:
        raise WorktreeError("A supported local Git installation is required.")
    executable_path = Path(executable).resolve(strict=True)
    value = executable_path.stat()
    if (not stat.S_ISREG(value.st_mode) or not os.access(executable_path, os.X_OK)
            or executable_path == source or source in executable_path.parents):
        raise WorktreeError("Use a trusted installed Git executable outside the repository.")
    # Fixed local built-ins never request credentials. Do not pass account tokens,
    # tracing, shell startup, or worker-controlled environment into the subprocess.
    environment = {key: os.environ[key] for key in ("PATH", "HOME", "XDG_CONFIG_HOME", "TMPDIR")
                   if key in os.environ}
    environment.update({"LC_ALL": "C", "LANG": "C"})
    return _Git(str(executable_path), source, environment, limits)


def _metadata(git_dir: Path, limits: Limits) -> None:
    files = _scan(git_dir, limits.snapshot_files * 5 + 100)
    forbidden = {"commondir", "config.worktree", "info/attributes", "info/grafts",
                 "info/sparse-checkout", "objects/info/alternates", "objects/info/http-alternates"}
    for name in files:
        if (name in forbidden or name.endswith((".promisor", ".lock"))
                or name.startswith(("refs/replace/", "sharedindex."))):
            raise WorktreeError("Unsupported Git metadata, lock, or object storage mechanism.")
        if name.startswith("hooks/") and not name.endswith(".sample"):
            raise WorktreeError("Potential Git hooks are unsupported.")
    if "packed-refs" in files:
        if any(b" refs/replace/" in line for line in _absolute_bytes(git_dir / "packed-refs").splitlines()):
            raise WorktreeError("Replacement refs are unsupported.")


def _configuration(git: _Git) -> tuple[tuple[Path, str | None], ...]:
    guards: dict[Path, str | None] = {}
    # Inspect without expanding includes before running any other config-aware
    # built-in. Inactive conditional includes could activate in the new path.
    values = git.run("config", "--no-includes", "--null", "--show-origin", "--list").split(b"\0")
    if values[-1:] == [b""]:
        values.pop()
    if len(values) % 2:
        raise WorktreeError("Unsupported Git configuration output.")
    blocked = {"core.hookspath", "core.attributesfile", "core.worktree", "core.splitindex",
               "core.alternaterefscommand", "core.sparsecheckout", "core.sparsecheckoutcone",
               "extensions.worktreeconfig", "extensions.relativeworktrees", "extensions.partialclone"}
    for index in range(0, len(values), 2):
        origin = values[index].decode("utf-8", "strict")
        entry = values[index + 1].decode("utf-8", "strict")
        key, _, value = entry.partition("\n")
        key = key.lower()
        if (key in blocked or key.startswith(("include.", "includeif.", "filter.",
                                               "core.fsmonitor", "submodule."))
                or (key.startswith("remote.") and key.endswith((".promisor", ".partialclonefilter")))
                or (key.startswith("extensions.") and key != "extensions.objectformat")
                or (key == "core.bare" and value.lower() not in {"false", "no", "off", "0"})
                or (key == "core.autocrlf" and value.lower() not in {"false", "no", "off", "0"})
                or (key == "core.eol" and value.lower() not in {"lf", "native"})):
            raise WorktreeError("Unsupported Git configuration; settings were not changed.")
        if not origin.startswith("file:"):
            raise WorktreeError("Only ordinary file-based Git configuration is supported.")
        path = Path(origin[5:])
        path = _absolute(path if path.is_absolute() else git.source / path)
        guards[path] = _sha(_absolute_bytes(path))
    for variable in ("GIT_CONFIG_SYSTEM", "GIT_CONFIG_GLOBAL", "GIT_ATTR_SYSTEM", "GIT_ATTR_GLOBAL"):
        for raw in git.run("var", variable).decode("utf-8", "strict").splitlines():
            path = _absolute(raw)
            exists = os.path.lexists(path)
            if "ATTR" in variable and exists:
                raise WorktreeError("Global or system Git attributes are unsupported.")
            guards[path] = _sha(_absolute_bytes(path)) if exists else None
    return tuple(sorted(guards.items(), key=lambda item: str(item[0])))


def _check_guards(guards: tuple[tuple[Path, str | None], ...]) -> None:
    for path, digest in guards:
        actual = _sha(_absolute_bytes(path)) if os.path.lexists(path) else None
        if actual != digest:
            raise WorktreeError("Git configuration or attributes changed after preflight.")


@dataclass(frozen=True)
class _Blob:
    mode: str
    oid: str
    size: int


def _tree(git: _Git, oid: str, object_format: str) -> dict[str, _Blob]:
    raw = git.run("ls-tree", "-r", "-l", "-z", "--full-tree", oid)
    result: dict[str, _Blob] = {}
    total = 0
    for item in raw.split(b"\0"):
        if not item:
            continue
        metadata, separator, path = item.partition(b"\t")
        fields = metadata.split()
        if not separator or len(fields) != 4:
            raise WorktreeError("Unsupported Git tree record.")
        mode, kind, blob, size = (part.decode("ascii", "strict") for part in fields)
        if mode not in {"100644", "100755"} or kind != "blob" or not size.isdecimal():
            raise WorktreeError("Only ordinary regular-file Git tree entries are supported.")
        if not re.fullmatch(r"[0-9a-f]{" + str(40 if object_format == "sha1" else 64) + "}", blob):
            raise WorktreeError("Unexpected Git object identity.")
        name = path.decode("utf-8", "strict")
        _relative(name)
        if name in result:
            raise WorktreeError("Duplicate Git tree path.")
        result[name] = _Blob(mode, blob, int(size))
        total += int(size)
        if len(result) > git.limits.snapshot_files or total > git.limits.snapshot_bytes:
            raise WorktreeError("Pinned tree exceeds the snapshot limits.")
    _names(tuple(result))
    return result


def _contents(root: Path, tree: dict[str, _Blob], object_format: str, limits: Limits) -> None:
    inventory = _scan(root, limits.snapshot_files * 3 + 100, skip_git=True)
    _names(tuple(inventory))
    if set(inventory) != set(tree):
        raise WorktreeError("Source/candidate contains missing, untracked, or ignored files.")
    for name, blob in tree.items():
        value = inventory[name]
        if value.st_size != blob.size or bool(value.st_mode & stat.S_IXUSR) != (blob.mode == "100755"):
            raise WorktreeError("Source/candidate differs from its committed tree.")
        data, _ = _read(root, name, limits.snapshot_bytes)
        digest = hashlib.new(object_format, f"blob {len(data)}\0".encode("ascii") + data).hexdigest()
        if digest != blob.oid:
            raise WorktreeError("Source/candidate content differs from its committed blob.")


def _record(directory: Path, name: str, value: dict) -> None:
    payload = (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2) + "\n").encode("utf-8")
    with _directory(directory) as fd:
        permissions = os.fstat(fd)
        if permissions.st_uid != os.geteuid() or permissions.st_mode & 0o077:
            raise WorktreeError("Evidence storage must remain private to its owner.")
        output = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW
                         | os.O_CLOEXEC, 0o600, dir_fd=fd)
        try:
            _write_all(output, payload)
            os.fsync(output)
            os.fsync(fd)
        finally:
            os.close(output)


def _write_all(fd: int, data: bytes) -> None:
    offset = 0
    while offset < len(data):
        count = os.write(fd, data[offset:])
        if count <= 0:
            raise OSError("Write made no progress.")
        offset += count


@dataclass(frozen=True)
class Snapshot:
    """Ephemeral root-owned handle. Never reconstruct it from worker JSON."""

    candidate: Path
    evidence_dir: Path
    base_oid: str
    assigned_paths: tuple[str, ...]
    _limits: Limits = field(repr=False)
    _admin: Path = field(repr=False)
    _directory_ids: tuple[tuple[Path, tuple[int, int]], ...] = field(repr=False)
    _metadata_hashes: tuple[tuple[Path, str | None], ...] = field(repr=False)
    _baselines: tuple[tuple[str, tuple[int, ...], str], ...] = field(repr=False)
    _tree: dict[str, _Blob] = field(repr=False)
    _object_format: str = field(repr=False)
    _owner: object = field(default_factory=object, repr=False)
    _state: _State = field(default_factory=_State, repr=False, compare=False)

    def verify_identity(self) -> None:
        try:
            _supported()
            for path, identity in self._directory_ids:
                with _directory(path) as fd:
                    value = os.fstat(fd)
                    if (value.st_dev, value.st_ino) != identity:
                        raise WorktreeError("Snapshot directory identity changed.")
                    if path in {self.evidence_dir, self.evidence_dir.parent}:
                        if value.st_uid != os.geteuid() or value.st_mode & 0o077:
                            raise WorktreeError("Snapshot evidence directories must remain private.")
                    if path in {self.evidence_dir.parent.parent, self.candidate}:
                        if value.st_uid != os.geteuid() or value.st_mode & 0o022:
                            raise WorktreeError("Snapshot storage ownership or write permissions changed.")
            _check_guards(self._metadata_hashes)
            if _absolute_bytes(self._admin / "HEAD") != (self.base_oid + "\n").encode("ascii"):
                raise WorktreeError("Candidate is not detached at the exact pinned commit.")
        except (OSError, ValueError) as error:
            raise WorktreeError("Snapshot identity verification failed.", candidate=self.candidate,
                                evidence_dir=self.evidence_dir) from error

    def read_assigned(self) -> tuple[FileEvidence, ...]:
        self.verify_identity()
        try:
            result, total = [], 0
            baselines = {name: (identity, digest) for name, identity, digest in self._baselines}
            for name in self.assigned_paths:
                data, identity = _read(self.candidate, name, self._limits.file_bytes)
                total += len(data)
                if total > self._limits.total_read_bytes:
                    raise WorktreeError("Assigned evidence exceeds the aggregate byte limit.")
                if not self._state.consumed and baselines[name] != (identity, _sha(data)):
                    raise WorktreeError("Assigned file changed after the snapshot was created.")
                result.append(FileEvidence(name, _sha(data), _text(data)))
            return tuple(result)
        except (OSError, ValueError) as error:
            raise WorktreeError("Assigned evidence could not be read safely.", candidate=self.candidate,
                                evidence_dir=self.evidence_dir) from error

    def prepare_replacements(self, replacements: Sequence[Replacement]) -> PreparedReplacements:
        self.verify_identity()
        try:
            if self._state.consumed or self._state.prepared is not None:
                raise WorktreeError("A snapshot accepts one prepared application only.")
            if not isinstance(replacements, (list, tuple)) or not 1 <= len(replacements) <= len(self.assigned_paths):
                raise WorktreeError("Provide a bounded nonempty sequence of replacements.")
            if any(type(item) is not Replacement for item in replacements):
                raise WorktreeError("Only existing-file Replacement values are accepted.")
            names = _names(tuple(item.path for item in replacements), assignment=True)
            if not set(names).issubset(self.assigned_paths):
                raise WorktreeError("A replacement is outside the explicit assignment.")
            _contents(self.candidate, self._tree, self._object_format, self._limits)
            evidence = {item.path: item for item in self.read_assigned()}
            prepared, total = [], 0
            for item in replacements:
                if (not isinstance(item.expected_sha256, str)
                        or not re.fullmatch(r"[0-9a-f]{64}", item.expected_sha256)
                        or item.expected_sha256 != evidence[item.path].sha256):
                    raise WorktreeError("Replacement expected hash does not match the snapshot.")
                if not isinstance(item.content_utf8, str):
                    raise WorktreeError("Replacement content must be UTF-8 text.")
                replacement = item.content_utf8.encode("utf-8", "strict")
                _text(replacement)
                total += len(replacement)
                if len(replacement) > self._limits.file_bytes or total > self._limits.proposal_bytes:
                    raise WorktreeError("Replacement bytes exceed their limits.")
                original, identity = _read(self.candidate, item.path, self._limits.file_bytes)
                if _sha(original) != item.expected_sha256:
                    raise WorktreeError("Replacement source changed during preparation.")
                prepared.append(_PreparedFile(item.path, identity, original, replacement))
            value = PreparedReplacements(tuple(prepared), self._owner)
            _record(self.evidence_dir, "prepared.json", {"base_oid": self.base_oid, "files": [
                {"path": item.path, "original_sha256": _sha(item.original),
                 "replacement_sha256": _sha(item.replacement), "original_utf8": _text(item.original),
                 "replacement_utf8": _text(item.replacement)} for item in prepared]})
            self._state.prepared = value
            return value
        except (OSError, ValueError) as error:
            raise WorktreeError("Replacement preparation failed; candidate retained.",
                                candidate=self.candidate, evidence_dir=self.evidence_dir) from error

    def apply_replacements(self, prepared: PreparedReplacements) -> ApplicationReport:
        if (type(prepared) is not PreparedReplacements or prepared._owner is not self._owner
                or prepared is not self._state.prepared or self._state.consumed):
            raise WorktreeError("Application requires this snapshot's unused prepared value.",
                                candidate=self.candidate, evidence_dir=self.evidence_dir)
        self._state.consumed = True
        applied: list[str] = []
        uncertain = None
        try:
            self.verify_identity()
            _contents(self.candidate, self._tree, self._object_format, self._limits)
            for item in prepared._files:
                current, identity = _read(self.candidate, item.path, self._limits.file_bytes)
                if identity != item.identity or current != item.original:
                    raise WorktreeError("A prepared target changed before application.")
            _record(self.evidence_dir, "application-started.json", {"paths": [p.path for p in prepared._files]})
            for item in prepared._files:
                uncertain = item.path
                _write_existing(self, item)
                applied.append(item.path)
                uncertain = None
                _record(self.evidence_dir, f"applied-{len(applied):02d}.json",
                        {"path": item.path, "sha256": _sha(item.replacement)})
            _record(self.evidence_dir, "application-completed.json", {"applied_paths": applied})
            return ApplicationReport(tuple(applied), self.evidence_dir)
        except (OSError, ValueError) as error:
            try:
                _record(self.evidence_dir, "application-failed.json",
                        {"status": "incomplete", "applied_paths": applied, "uncertain_path": uncertain,
                         "reason": type(error).__name__})
            except (OSError, ValueError):
                pass  # The exception still names retained candidate and in-memory progress.
            raise WorktreeError("Application incomplete; inspect retained candidate and evidence.",
                                candidate=self.candidate, evidence_dir=self.evidence_dir,
                                applied_paths=tuple(applied), uncertain_path=uncertain) from error


def _write_existing(snapshot: Snapshot, replacement: _PreparedFile) -> None:
    """Write only an already-open verified inode; no mode/ownership operations."""
    snapshot.verify_identity()
    with _file(snapshot.candidate, replacement.path, write=True) as fd:
        current, identity = _read_fd(fd, snapshot._limits.file_bytes)
        if identity != replacement.identity or current != replacement.original:
            raise WorktreeError("Target changed immediately before writing.")
        os.lseek(fd, 0, os.SEEK_SET)
        _write_all(fd, replacement.replacement)
        os.ftruncate(fd, len(replacement.replacement))
        os.fsync(fd)
        actual, _ = _read_fd(fd, snapshot._limits.file_bytes)
        if actual != replacement.replacement:
            raise WorktreeError("Written candidate bytes could not be verified.")


def create_snapshot(source: str | Path, storage_parent: str | Path, base_oid: str,
                    assigned_paths: Sequence[str], *, trusted: bool = False,
                    limits: Limits = Limits()) -> Snapshot:
    """Create a pinned detached candidate without executing repository code.

    storage_parent must already exist outside source and be owned by this user,
    without group/other write permission. Failures after creation retain all paths.
    No automatic removal, reset, fetch, stash, config edit, or integration occurs.
    """
    candidate = evidence = None
    try:
        _supported()
        if trusted is not True or type(limits) is not Limits:
            raise WorktreeError("The trusted root caller must explicitly authorize the source.")
        source, storage = _absolute(source), _absolute(storage_parent)
        if storage == source or source in storage.parents or storage in source.parents:
            raise WorktreeError("Use separate source and private snapshot storage directories.")
        with _directory(source):
            pass
        with _directory(storage) as fd:
            value = os.fstat(fd)
            if value.st_uid != os.geteuid() or value.st_mode & 0o022:
                raise WorktreeError("Snapshot storage must be privately writable by its owner.")
        if not isinstance(assigned_paths, (list, tuple)) or not 1 <= len(assigned_paths) <= limits.max_assigned_files:
            raise WorktreeError("Assignments must be a bounded nonempty list of exact existing files.")
        assigned = _names(assigned_paths, assignment=True)
        git_dir = source / ".git"
        with _directory(git_dir):
            pass  # Linked source worktrees and gitdir indirection are unsupported.
        _metadata(git_dir, limits)
        git = _git(source, limits)
        guards = _configuration(git)
        object_format = git.run("rev-parse", "--show-object-format").decode("ascii").strip()
        if object_format not in {"sha1", "sha256"}:
            raise WorktreeError("Unsupported Git object format.")
        length = 40 if object_format == "sha1" else 64
        if not isinstance(base_oid, str) or not re.fullmatch(r"[0-9a-f]{" + str(length) + "}", base_oid):
            raise WorktreeError("Use the exact full lowercase commit OID, never a branch or abbreviation.")
        if git.run("cat-file", "-t", base_oid) != b"commit\n":
            raise WorktreeError("The pinned OID must name a commit directly.")
        head = git.run("rev-parse", "--verify", "HEAD").decode("ascii").strip()
        source_tree = _tree(git, head, object_format)
        pinned_tree = source_tree if head == base_oid else _tree(git, base_oid, object_format)
        for entry in git.run("ls-files", "-v", "-z").split(b"\0"):
            if entry and not entry.startswith(b"H "):
                raise WorktreeError("Index flags, conflicts, or sparse entries are unsupported.")
        staged = git.run("diff-index", "--cached", "--raw", "--no-renames", "--no-ext-diff", "--no-textconv", "-z", "HEAD", "--")
        if staged:
            raise WorktreeError("The source index contains staged changes.")
        _contents(source, source_tree, object_format, limits)
        total = 0
        for name in assigned:
            if name not in pinned_tree or pinned_tree[name].size > limits.file_bytes:
                raise WorktreeError("An assigned file is missing or exceeds its byte limit.")
            data = git.run("cat-file", "blob", pinned_tree[name].oid)
            _text(data)
            total += len(data)
        if total > limits.total_read_bytes:
            raise WorktreeError("Assigned evidence exceeds its aggregate byte limit.")
        source_index = _sha(_absolute_bytes(git_dir / "index"))
        source_head = _sha(_absolute_bytes(git_dir / "HEAD"))
        _check_guards(guards)
        _metadata(git_dir, limits)
        with _directory(storage) as fd:
            session_name = "aaiaw-" + uuid.uuid4().hex
            os.mkdir(session_name, 0o700, dir_fd=fd)
        session = storage / session_name
        evidence, candidate = session / "evidence", session / "candidate"
        evidence.mkdir(mode=0o700)
        _record(evidence, "snapshot-request.json", {"base_oid": base_oid, "assigned_paths": list(assigned),
                                                    "execution_kind": "local_git_worktree"})
        git.run("worktree", "add", "--detach", str(candidate), base_oid)
        _check_guards(guards)
        if (git.run("rev-parse", "--verify", "HEAD").decode("ascii").strip() != head
                or _sha(_absolute_bytes(git_dir / "HEAD")) != source_head
                or _sha(_absolute_bytes(git_dir / "index")) != source_index):
            raise WorktreeError("Source HEAD or index changed during snapshot creation.")
        _contents(source, source_tree, object_format, limits)
        pointer = _absolute_bytes(candidate / ".git")
        if not pointer.startswith(b"gitdir: ") or pointer.count(b"\n") != 1:
            raise WorktreeError("Unsupported candidate Git pointer.")
        admin = Path(pointer[8:-1].decode("utf-8", "strict"))
        if not admin.is_absolute() or admin.parent != git_dir / "worktrees":
            raise WorktreeError("Candidate Git administration is not owned by the source.")
        with _directory(admin):
            pass
        if (_absolute_bytes(admin / "HEAD") != (base_oid + "\n").encode("ascii")
                or _absolute_bytes(admin / "commondir") != b"../..\n"
                or _absolute_bytes(admin / "gitdir") != (str(candidate / ".git") + "\n").encode("utf-8")):
            raise WorktreeError("Candidate identity or detached pin verification failed.")
        _contents(candidate, pinned_tree, object_format, limits)
        metadata = list(guards)
        for path in (candidate / ".git", admin / "HEAD", admin / "commondir", admin / "gitdir", admin / "index"):
            metadata.append((path, _sha(_absolute_bytes(path))))
        directory_ids = []
        for path in (source, git_dir, storage, session, evidence, candidate, admin):
            with _directory(path) as fd:
                value = os.fstat(fd)
                directory_ids.append((path, (value.st_dev, value.st_ino)))
        baselines = []
        for name in assigned:
            data, identity = _read(candidate, name, limits.file_bytes)
            baselines.append((name, identity, _sha(data)))
        snapshot = Snapshot(candidate, evidence, base_oid, assigned, limits, admin,
                            tuple(directory_ids), tuple(metadata), tuple(baselines), pinned_tree, object_format)
        snapshot.verify_identity()
        snapshot.read_assigned()
        _record(evidence, "snapshot-ready.json", {"base_oid": base_oid, "detached": True,
                                                 "source_files_index_head_preserved": True})
        return snapshot
    except (OSError, ValueError, UnicodeError) as error:
        if evidence is not None and evidence.is_dir():
            try:
                _record(evidence, "snapshot-failed.json", {"status": "incomplete", "reason": type(error).__name__})
            except (OSError, ValueError):
                pass
        detail = str(error) if isinstance(error, WorktreeError) else type(error).__name__
        raise WorktreeError("Snapshot refused or incomplete: " + detail + " No fallback or cleanup was attempted.",
                            candidate=candidate, evidence_dir=evidence,
                            lifecycle_unresolved=getattr(error, "lifecycle_unresolved", False)) from error
