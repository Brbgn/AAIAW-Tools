"""Offline worktree boundaries using only fictional temporary repositories.

These are component tests, not native delegation, Windows, model-quality, or
savings evidence. No fixture code, hooks, filters, or verification commands are
executed. Git commands below create and inspect local synthetic repositories.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))
from aaiaw_kit import worktrees
from aaiaw_kit.worktrees import (
    Limits,
    Replacement,
    WorktreeError,
    create_snapshot,
)


LINUX_FD_SUPPORT = (
    sys.platform.startswith("linux")
    and hasattr(os, "O_PATH")
    and hasattr(os, "O_NOFOLLOW")
    and hasattr(os, "O_DIRECTORY")
    and Path("/proc/self/fd").is_dir()
)


def digest(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


@unittest.skipUnless(LINUX_FD_SUPPORT and shutil.which("git"),
                     "Requires Linux descriptor support and local Git.")
class WorktreeBoundaryTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="aaiaw-worktree-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.source = self.root / "source"
        self.storage = self.root / "storage"
        self.home = self.root / "home"
        self.xdg = self.root / "xdg"
        self.template = self.root / "empty-template"
        for directory in (self.source, self.storage, self.home, self.xdg, self.template):
            directory.mkdir(mode=0o700)

        # Do not inherit Git routing, command-scope config, or credentials from
        # the caller. HOME and XDG contain no user configuration.
        environment = {
            key: value for key, value in os.environ.items()
            if not key.startswith("GIT_")
        }
        environment.update(HOME=str(self.home), XDG_CONFIG_HOME=str(self.xdg),
                           LC_ALL="C", LANG="C")
        self.environment = mock.patch.dict(os.environ, environment, clear=True)
        self.environment.start()
        self.addCleanup(self.environment.stop)
        self.git_executable = shutil.which("git")
        self.git("init", "--template=" + str(self.template), "--object-format=sha1",
                 "-b", "main")
        self.git("config", "user.name", "Fictional Fixture")
        self.git("config", "user.email", "fixture@example.invalid")
        (self.source / "sub").mkdir()
        (self.source / "a.txt").write_bytes("original α\r\n".encode("utf-8"))
        (self.source / "sub" / "b.txt").write_bytes(b"second original\n")
        (self.source / "code.py").write_bytes(b"raise RuntimeError('never execute')\n")
        self.commit_all("Initial fictional fixture")
        self.base = self.git("rev-parse", "HEAD").stdout.decode().strip()

    def git(self, *arguments, check=True):
        result = subprocess.run(
            [self.git_executable, "--no-pager", "-C", str(self.source), *arguments],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False,
            # Fixture setup must not execute a system-configured hook. This
            # override is supplied only to these fixed synthetic Git commands;
            # the component itself receives the original isolated environment.
            timeout=10, env={**os.environ, "GIT_CONFIG_NOSYSTEM": "1"},
        )
        if check and result.returncode:
            self.fail("Synthetic fixture Git command failed: " +
                      result.stderr.decode("utf-8", errors="replace"))
        return result

    def commit_all(self, message):
        self.git("add", "--all")
        self.git("commit", "--no-gpg-sign", "-m", message)

    def snapshot(self, assigned=("a.txt", "sub/b.txt"), *, limits=None, base=None):
        return create_snapshot(
            self.source, self.storage, base or self.base, assigned,
            trusted=True, limits=limits or Limits(),
        )

    def source_state(self):
        return {
            "head": (self.source / ".git" / "HEAD").read_bytes(),
            "index": (self.source / ".git" / "index").read_bytes(),
            "files": {
                path: (self.source / path).read_bytes()
                for path in ("a.txt", "sub/b.txt", "code.py")
            },
        }

    def replacement(self, snapshot, path="a.txt", text="root-applied replacement\n"):
        evidence = {item.path: item for item in snapshot.read_assigned()}
        return Replacement(path, evidence[path].sha256, text)

    def assert_preflight_refusal(self, **kwargs):
        with self.assertRaises(WorktreeError) as caught:
            self.snapshot(**kwargs)
        self.assertIsNone(caught.exception.candidate)
        self.assertEqual(list(self.storage.iterdir()), [])
        return caught.exception

    def test_exact_pinned_detached_snapshot_preserves_source(self):
        before = self.source_state()
        snapshot = self.snapshot()
        snapshot.verify_identity()
        self.assertEqual(snapshot.base_oid, self.base)
        self.assertEqual(tuple(snapshot.assigned_paths), ("a.txt", "sub/b.txt"))
        self.assertTrue(snapshot.candidate.is_dir())
        self.assertTrue(snapshot.evidence_dir.is_dir())
        result = subprocess.run(
            [self.git_executable, "--no-pager", "-C", str(snapshot.candidate),
             "rev-parse", "HEAD"], capture_output=True, timeout=10, check=True,
        )
        self.assertEqual(result.stdout.decode().strip(), self.base)
        detached = subprocess.run(
            [self.git_executable, "--no-pager", "-C", str(snapshot.candidate),
             "symbolic-ref", "-q", "HEAD"], capture_output=True, timeout=10,
        )
        self.assertEqual(detached.returncode, 1)
        self.assertEqual(self.source_state(), before)

    def test_older_full_commit_is_not_replaced_by_current_branch(self):
        old_bytes = (self.source / "a.txt").read_bytes()
        (self.source / "a.txt").write_bytes(b"new main content\n")
        self.commit_all("Advance source branch")
        before = self.source_state()
        snapshot = self.snapshot(base=self.base)
        self.assertEqual((snapshot.candidate / "a.txt").read_bytes(), old_bytes)
        snapshot.verify_identity()
        self.assertEqual(self.source_state(), before)

    def test_sha256_repository_requires_its_full_64_character_oid(self):
        self.source = self.root / "sha256-source"
        self.source.mkdir(mode=0o700)
        self.git("init", "--template=" + str(self.template), "--object-format=sha256", "-b", "main")
        self.git("config", "user.name", "Fictional Fixture")
        self.git("config", "user.email", "fixture@example.invalid")
        (self.source / "a.txt").write_bytes(b"Fictional SHA-256 fixture.\n")
        self.commit_all("Fictional SHA-256 base")
        self.base = self.git("rev-parse", "HEAD").stdout.decode().strip()
        self.assertEqual(len(self.base), 64)
        self.assert_preflight_refusal(assigned=("a.txt",), base=self.base[:40])
        snapshot = self.snapshot(assigned=("a.txt",))
        snapshot.verify_identity()
        self.assertEqual(snapshot.base_oid, self.base)
        self.assertEqual(snapshot.read_assigned()[0].content_utf8,
                         "Fictional SHA-256 fixture.\n")

    def test_separate_snapshots_have_separate_file_inodes(self):
        first, second = self.snapshot(), self.snapshot()
        self.assertNotEqual(first.candidate, second.candidate)
        self.assertNotEqual(os.stat(first.candidate / "a.txt").st_ino,
                            os.stat(second.candidate / "a.txt").st_ino)
        self.assertNotEqual(os.stat(first.candidate / "a.txt").st_ino,
                            os.stat(self.source / "a.txt").st_ino)

    def test_explicit_trust_is_required(self):
        with self.assertRaises(WorktreeError):
            create_snapshot(self.source, self.storage, self.base, ("a.txt",))
        self.assertEqual(list(self.storage.iterdir()), [])

    def test_full_oid_is_required(self):
        for value in ("HEAD", "main", self.base[:12], self.base.upper(),
                      "0" * len(self.base), self.base + "^{commit}"):
            with self.subTest(value=value):
                self.assert_preflight_refusal(base=value)

    def test_blob_oid_is_not_accepted_as_commit(self):
        blob = self.git("rev-parse", "HEAD:a.txt").stdout.decode().strip()
        self.assert_preflight_refusal(base=blob)

    def test_dirty_tracked_source_is_refused(self):
        (self.source / "a.txt").write_bytes(b"local uncommitted content\n")
        self.assert_preflight_refusal()
        self.assertEqual((self.source / "a.txt").read_bytes(),
                         b"local uncommitted content\n")

    def test_staged_changes_are_refused(self):
        (self.source / "a.txt").write_bytes(b"staged content\n")
        self.git("add", "--", "a.txt")
        self.assert_preflight_refusal()

    def test_untracked_and_ignored_source_files_are_refused(self):
        (self.source / ".gitignore").write_bytes(b"ignored.txt\n")
        self.commit_all("Fixture ignore rule")
        base = self.git("rev-parse", "HEAD").stdout.decode().strip()
        for name in ("extra.txt", "ignored.txt"):
            with self.subTest(name=name):
                (self.source / name).write_bytes(b"preserve local file\n")
                self.assert_preflight_refusal(base=base)
                (self.source / name).unlink()

    def test_assume_unchanged_cannot_hide_source_byte_changes(self):
        self.git("update-index", "--assume-unchanged", "--", "a.txt")
        (self.source / "a.txt").write_bytes(b"hidden dirty bytes\n")
        self.assert_preflight_refusal()

    def test_skip_worktree_cannot_hide_source_byte_changes(self):
        self.git("update-index", "--skip-worktree", "--", "a.txt")
        (self.source / "a.txt").write_bytes(b"hidden sparse-style dirty bytes\n")
        self.assert_preflight_refusal()

    def test_source_links_and_multilinks_are_refused(self):
        original = (self.source / "a.txt").read_bytes()
        outside = self.root / "outside.txt"
        outside.write_bytes(original)
        (self.source / "a.txt").unlink()
        os.symlink(outside, self.source / "a.txt")
        self.assert_preflight_refusal()
        (self.source / "a.txt").unlink()
        os.link(outside, self.source / "a.txt")
        self.assert_preflight_refusal()
        self.assertEqual(outside.read_bytes(), original)

    def test_source_path_with_symlink_parent_is_refused(self):
        link = self.root / "source-link"
        os.symlink(self.source, link, target_is_directory=True)
        with self.assertRaises(WorktreeError):
            create_snapshot(link, self.storage, self.base, ("a.txt",), trusted=True)
        self.assertEqual(list(self.storage.iterdir()), [])

    def test_storage_with_symlink_parent_is_refused(self):
        link = self.root / "storage-link"
        os.symlink(self.storage, link, target_is_directory=True)
        with self.assertRaises(WorktreeError):
            create_snapshot(self.source, link, self.base, ("a.txt",), trusted=True)
        self.assertEqual(list(self.storage.iterdir()), [])

    def test_unsafe_assigned_names_are_refused(self):
        names = (
            "../a.txt", "/a.txt", "sub//b.txt", "sub/./b.txt",
            "sub\\b.txt", "C:a.txt", ".git/config", "a.txt/child",
            "a.txt.", "NUL", "com1.txt", "a\n.txt", "a\x00.txt",
        )
        for name in names:
            with self.subTest(name=repr(name)):
                self.assert_preflight_refusal(assigned=(name,))

    def test_duplicate_and_case_alias_assignments_are_refused(self):
        self.assert_preflight_refusal(assigned=("a.txt", "a.txt"))
        (self.source / "A.txt").write_bytes(b"case collision\n")
        self.commit_all("Fixture case collision")
        base = self.git("rev-parse", "HEAD").stdout.decode().strip()
        self.assert_preflight_refusal(assigned=("a.txt", "A.txt"), base=base)

    def test_unicode_alias_assignments_are_refused(self):
        for name in ("caf\u00e9.txt", "cafe\u0301.txt"):
            (self.source / name).write_bytes(b"unicode alias\n")
        self.commit_all("Fixture Unicode aliases")
        base = self.git("rev-parse", "HEAD").stdout.decode().strip()
        self.assert_preflight_refusal(assigned=("caf\u00e9.txt", "cafe\u0301.txt"),
                                      base=base)

    def test_missing_and_empty_assignments_are_refused(self):
        self.assert_preflight_refusal(assigned=("missing.txt",))
        self.assert_preflight_refusal(assigned=())

    def test_assignment_count_limit_is_enforced(self):
        for number in range(17):
            (self.source / ("file%d.txt" % number)).write_bytes(b"bounded\n")
        self.commit_all("Fixture assignment limit")
        base = self.git("rev-parse", "HEAD").stdout.decode().strip()
        self.assert_preflight_refusal(
            assigned=tuple("file%d.txt" % number for number in range(17)), base=base,
        )

    def test_raw_utf8_evidence_preserves_crlf_and_hash(self):
        snapshot = self.snapshot()
        evidence = {item.path: item for item in snapshot.read_assigned()}
        original = (self.source / "a.txt").read_bytes()
        self.assertEqual(evidence["a.txt"].content_utf8, original.decode("utf-8"))
        self.assertEqual(evidence["a.txt"].sha256, digest(original))
        self.assertIn("\r\n", evidence["a.txt"].content_utf8)

    def test_invalid_utf8_and_nul_are_not_worker_evidence(self):
        for content in (b"\xff\xfe", b"before\0after"):
            with self.subTest(content=content):
                snapshot = self.snapshot(assigned=("a.txt",))
                (snapshot.candidate / "a.txt").write_bytes(content)
                with self.assertRaises(WorktreeError):
                    snapshot.read_assigned()

    def test_committed_nontext_assignment_is_refused_before_candidate_creation(self):
        for content in (b"\xff\xfe", b"before\0after"):
            with self.subTest(content=content):
                (self.source / "a.txt").write_bytes(content)
                self.commit_all("Fixture unsupported assigned text")
                base = self.git("rev-parse", "HEAD").stdout.decode().strip()
                self.assert_preflight_refusal(assigned=("a.txt",), base=base)

    def test_file_read_limit_counts_bytes(self):
        with self.assertRaises(WorktreeError):
            snapshot = self.snapshot(assigned=("a.txt",), limits=Limits(file_bytes=4))
            snapshot.read_assigned()

    def test_total_read_limit_is_enforced(self):
        with self.assertRaises(WorktreeError):
            snapshot = self.snapshot(limits=Limits(total_read_bytes=16))
            snapshot.read_assigned()

    def test_invalid_limit_values_are_refused(self):
        invalid = (
            {"file_bytes": 0}, {"total_read_bytes": -1},
            {"proposal_bytes": 524289}, {"max_assigned_files": 17},
            {"snapshot_files": 10001}, {"snapshot_bytes": 67108865},
            {"git_output_bytes": 4194305}, {"git_timeout_seconds": 16},
            {"file_bytes": True},
        )
        for arguments in invalid:
            with self.subTest(arguments=arguments):
                with self.assertRaises((WorktreeError, ValueError, TypeError)):
                    self.snapshot(limits=Limits(**arguments))

    def test_existing_replacements_preserve_source_inode_and_permissions(self):
        snapshot = self.snapshot()
        source_before = self.source_state()
        target = snapshot.candidate / "a.txt"
        old_stat = target.stat()
        replacement = self.replacement(snapshot, text="replacement \u2713\r\n")
        prepared = snapshot.prepare_replacements((replacement,))
        self.assertEqual(target.read_bytes(), (self.source / "a.txt").read_bytes())
        report = snapshot.apply_replacements(prepared)
        self.assertEqual(tuple(report.applied_paths), ("a.txt",))
        self.assertEqual(report.evidence_dir, snapshot.evidence_dir)
        self.assertEqual(target.read_bytes(), "replacement \u2713\r\n".encode("utf-8"))
        self.assertEqual(target.stat().st_ino, old_stat.st_ino)
        self.assertEqual(stat.S_IMODE(target.stat().st_mode),
                         stat.S_IMODE(old_stat.st_mode))
        self.assertEqual(self.source_state(), source_before)

    def test_unassigned_missing_and_duplicate_proposals_are_refused(self):
        snapshot = self.snapshot(assigned=("a.txt",))
        original = (snapshot.candidate / "a.txt").read_bytes()
        good = self.replacement(snapshot)
        batches = (
            (Replacement("sub/b.txt", digest(b"second original\n"), "bad\n"),),
            (Replacement("missing.txt", digest(b""), "bad\n"),),
            (good, good),
        )
        for batch in batches:
            with self.subTest(batch=batch):
                with self.assertRaises(WorktreeError):
                    snapshot.prepare_replacements(batch)
                self.assertEqual((snapshot.candidate / "a.txt").read_bytes(), original)
                self.assertFalse((snapshot.candidate / "missing.txt").exists())

    def test_wrong_hash_in_second_proposal_writes_nothing(self):
        snapshot = self.snapshot()
        originals = {name: (snapshot.candidate / name).read_bytes()
                     for name in snapshot.assigned_paths}
        good = self.replacement(snapshot)
        bad = Replacement("sub/b.txt", "0" * 64, "unaccepted\n")
        with self.assertRaises(WorktreeError):
            snapshot.prepare_replacements((good, bad))
        self.assertEqual(
            {name: (snapshot.candidate / name).read_bytes()
             for name in snapshot.assigned_paths}, originals,
        )

    def test_proposal_text_is_bounded_utf8_without_nul(self):
        for text in ("\ud800", "contains\0nul", "x" * 131073):
            with self.subTest(length=len(text)):
                snapshot = self.snapshot(assigned=("a.txt",))
                original = (snapshot.candidate / "a.txt").read_bytes()
                with self.assertRaises((WorktreeError, UnicodeError)):
                    snapshot.prepare_replacements((self.replacement(snapshot, text=text),))
                self.assertEqual((snapshot.candidate / "a.txt").read_bytes(), original)

    def test_proposal_total_limit_is_enforced(self):
        snapshot = self.snapshot(limits=Limits(proposal_bytes=20))
        evidence = {item.path: item for item in snapshot.read_assigned()}
        proposals = (
            Replacement("a.txt", evidence["a.txt"].sha256, "a" * 11),
            Replacement("sub/b.txt", evidence["sub/b.txt"].sha256, "b" * 11),
        )
        with self.assertRaises(WorktreeError):
            snapshot.prepare_replacements(proposals)

    def test_apply_revalidates_entire_batch_before_writing(self):
        snapshot = self.snapshot()
        evidence = {item.path: item for item in snapshot.read_assigned()}
        prepared = snapshot.prepare_replacements(tuple(
            Replacement(name, item.sha256, "new " + name)
            for name, item in evidence.items()
        ))
        first_before = (snapshot.candidate / "a.txt").read_bytes()
        (snapshot.candidate / "sub/b.txt").write_bytes(b"changed after preparation\n")
        with self.assertRaises(WorktreeError):
            snapshot.apply_replacements(prepared)
        self.assertEqual((snapshot.candidate / "a.txt").read_bytes(), first_before)

    def test_prepared_batch_cannot_be_applied_to_another_snapshot(self):
        first, second = self.snapshot(), self.snapshot()
        prepared = first.prepare_replacements((self.replacement(first),))
        original = (second.candidate / "a.txt").read_bytes()
        with self.assertRaises(WorktreeError):
            second.apply_replacements(prepared)
        self.assertEqual((second.candidate / "a.txt").read_bytes(), original)

    def test_application_is_one_shot(self):
        snapshot = self.snapshot()
        prepared = snapshot.prepare_replacements((self.replacement(snapshot),))
        snapshot.apply_replacements(prepared)
        with self.assertRaises(WorktreeError):
            snapshot.apply_replacements(prepared)
        with self.assertRaises(WorktreeError):
            snapshot.prepare_replacements((self.replacement(snapshot),))
        self.assertTrue(snapshot.read_assigned())

    def test_partial_failure_retains_candidate_evidence_and_source(self):
        snapshot = self.snapshot()
        source_before = self.source_state()
        evidence = {item.path: item for item in snapshot.read_assigned()}
        prepared = snapshot.prepare_replacements(tuple(
            Replacement(name, item.sha256, "applied " + name + "\n")
            for name, item in evidence.items()
        ))
        original_write = worktrees._write_existing

        def fail_second(owner, replacement):
            if replacement.path == "sub/b.txt":
                raise OSError("Synthetic second-write failure")
            return original_write(owner, replacement)

        with mock.patch.object(worktrees, "_write_existing", side_effect=fail_second):
            with self.assertRaises(WorktreeError) as caught:
                snapshot.apply_replacements(prepared)
        error = caught.exception
        self.assertEqual(error.candidate, snapshot.candidate)
        self.assertEqual(error.evidence_dir, snapshot.evidence_dir)
        self.assertEqual(tuple(error.applied_paths), ("a.txt",))
        self.assertEqual(error.uncertain_path, "sub/b.txt")
        self.assertTrue(snapshot.candidate.is_dir())
        self.assertTrue(snapshot.evidence_dir.is_dir())
        self.assertEqual((snapshot.candidate / "a.txt").read_bytes(), b"applied a.txt\n")
        self.assertEqual(self.source_state(), source_before)
        with self.assertRaises(WorktreeError):
            snapshot.apply_replacements(prepared)

    def test_child_code_and_shell_text_are_only_data(self):
        snapshot = self.snapshot(assigned=("code.py",))
        marker = self.root / "must-not-exist"
        content = (
            "from pathlib import Path\n"
            "Path(" + repr(str(marker)) + ").write_text('never execute')\n"
            "# $(touch never-execute) ; arbitrary worker command text\n"
        )
        prepared = snapshot.prepare_replacements((
            self.replacement(snapshot, path="code.py", text=content),
        ))
        snapshot.apply_replacements(prepared)
        self.assertFalse(marker.exists())
        self.assertEqual((snapshot.candidate / "code.py").read_text(), content)

    def test_shell_metacharacters_in_literal_filename_are_not_commands(self):
        name = "data;$(no-command).txt"
        (self.source / name).write_bytes(b"literal name\n")
        self.commit_all("Fixture literal filename")
        base = self.git("rev-parse", "HEAD").stdout.decode().strip()
        snapshot = self.snapshot(assigned=(name,), base=base)
        self.assertEqual(snapshot.read_assigned()[0].path, name)
        self.assertFalse((self.source / "no-command").exists())
        self.assertFalse((snapshot.candidate / "no-command").exists())

    def test_candidate_leaf_symlink_and_hardlink_are_refused(self):
        for kind in ("symlink", "hardlink"):
            with self.subTest(kind=kind):
                snapshot = self.snapshot(assigned=("a.txt",))
                target = snapshot.candidate / "a.txt"
                outside = self.root / ("outside-" + kind + ".txt")
                outside.write_bytes(target.read_bytes())
                target.unlink()
                if kind == "symlink":
                    os.symlink(outside, target)
                else:
                    os.link(outside, target)
                with self.assertRaises(WorktreeError):
                    snapshot.read_assigned()
                self.assertEqual(outside.read_bytes(), (self.source / "a.txt").read_bytes())

    def test_candidate_parent_symlink_is_refused(self):
        snapshot = self.snapshot(assigned=("sub/b.txt",))
        moved = snapshot.candidate / "old-sub"
        (snapshot.candidate / "sub").rename(moved)
        os.symlink(moved, snapshot.candidate / "sub", target_is_directory=True)
        with self.assertRaises(WorktreeError):
            snapshot.read_assigned()

    def test_candidate_fifo_is_refused_without_blocking(self):
        snapshot = self.snapshot(assigned=("a.txt",))
        target = snapshot.candidate / "a.txt"
        target.unlink()
        os.mkfifo(target, 0o600)
        with self.assertRaises(WorktreeError):
            snapshot.read_assigned()

    def test_candidate_git_pointer_tampering_is_refused(self):
        snapshot = self.snapshot()
        pointer = snapshot.candidate / ".git"
        pointer.write_text("gitdir: " + str(self.source / ".git") + "\n", encoding="utf-8")
        with self.assertRaises(WorktreeError):
            snapshot.verify_identity()
        with self.assertRaises(WorktreeError):
            snapshot.read_assigned()

    def test_candidate_attached_head_is_refused(self):
        snapshot = self.snapshot()
        subprocess.run(
            [self.git_executable, "--no-pager", "-C", str(snapshot.candidate),
             "symbolic-ref", "HEAD", "refs/heads/main"],
            capture_output=True, timeout=10, check=True,
        )
        with self.assertRaises(WorktreeError):
            snapshot.verify_identity()

    def test_checkout_hook_presence_is_refused_before_candidate_creation(self):
        hooks = self.source / ".git" / "hooks"
        hooks.mkdir(exist_ok=True)
        hook = hooks / "post-checkout"
        hook.write_text("# Fixture canary, never execute.\n", encoding="utf-8")
        hook.chmod(0o600)  # Even a non-executable potential hook must block.
        self.assert_preflight_refusal()

    def test_checkout_hook_path_config_is_refused(self):
        canary = self.root / "external-hooks"
        canary.mkdir(mode=0o700)
        (canary / "post-checkout").write_text("# Do not execute.\n", encoding="utf-8")
        self.git("config", "core.hooksPath", str(canary))
        self.assert_preflight_refusal()

    def test_filter_and_fsmonitor_configuration_are_refused(self):
        canary = self.root / "non-executable-canary"
        canary.write_text("# Do not execute.\n", encoding="utf-8")
        canary.chmod(0o600)
        for key in ("filter.fixture.clean", "filter.fixture.smudge",
                    "filter.fixture.process", "core.fsmonitor"):
            with self.subTest(key=key):
                self.git("config", key, str(canary))
                self.assert_preflight_refusal()
                self.git("config", "--unset-all", key)

    def test_attributes_files_and_config_are_refused(self):
        attributes = self.source / ".gitattributes"
        attributes.write_bytes(b"*.txt -text\n")
        self.commit_all("Fixture attributes declaration")
        self.assert_preflight_refusal(base=self.git("rev-parse", "HEAD").stdout.decode().strip())

    def test_external_attributes_config_is_refused(self):
        attributes = self.root / "external-attributes"
        attributes.write_bytes(b"*.txt -text\n")
        self.git("config", "core.attributesFile", str(attributes))
        self.assert_preflight_refusal()

    def test_config_include_is_refused_even_when_empty(self):
        included = self.root / "included-config"
        included.write_bytes(b"")
        self.git("config", "include.path", str(included))
        self.assert_preflight_refusal()

    def test_inactive_conditional_config_include_is_refused(self):
        included = self.root / "inactive-included-config"
        included.write_bytes(b"")
        never_selected = self.root / "not-this-repository"
        self.git("config", "includeIf.gitdir:" + str(never_selected) + "/.path",
                 str(included))
        self.assert_preflight_refusal()

    def test_promisor_and_sparse_config_are_refused(self):
        for key in ("remote.origin.promisor", "core.sparseCheckout"):
            with self.subTest(key=key):
                self.git("config", key, "true")
                self.assert_preflight_refusal()
                self.git("config", "--unset-all", key)

    def test_alternates_and_grafts_are_refused(self):
        metadata = self.source / ".git"
        alternates = metadata / "objects" / "info" / "alternates"
        alternates.parent.mkdir(parents=True, exist_ok=True)
        alternate_dir = self.root / "empty-alternate-objects"
        alternate_dir.mkdir()
        alternates.write_text(str(alternate_dir) + "\n", encoding="utf-8")
        self.assert_preflight_refusal()
        alternates.unlink()
        grafts = metadata / "info" / "grafts"
        grafts.parent.mkdir(parents=True, exist_ok=True)
        grafts.write_text(self.base + "\n", encoding="utf-8")
        self.assert_preflight_refusal()

    def test_replacement_refs_are_refused(self):
        replacement = self.source / ".git" / "refs" / "replace" / self.base
        replacement.parent.mkdir(parents=True)
        replacement.write_text(self.base + "\n", encoding="utf-8")
        self.assert_preflight_refusal()

    def test_git_environment_overrides_are_refused(self):
        overrides = {
            "GIT_DIR": str(self.source / ".git"),
            "GIT_WORK_TREE": str(self.source),
            "GIT_INDEX_FILE": str(self.source / ".git" / "index"),
            "GIT_CONFIG_NOSYSTEM": "1",
        }
        for name, value in overrides.items():
            with self.subTest(name=name):
                with mock.patch.dict(os.environ, {name: value}):
                    self.assert_preflight_refusal()

    def test_inherited_pager_is_never_executed(self):
        canary = self.root / "non-executable-pager"
        canary.write_text("# Do not execute.\n", encoding="utf-8")
        canary.chmod(0o600)
        with mock.patch.dict(os.environ, {"GIT_PAGER": str(canary)}):
            snapshot = self.snapshot()
            snapshot.verify_identity()

    def test_linked_source_checkout_is_refused(self):
        first = self.snapshot()
        with self.assertRaises(WorktreeError):
            create_snapshot(first.candidate, self.storage, self.base, ("a.txt",),
                            trusted=True)

    def test_repository_snapshot_limits_are_enforced(self):
        for limits in (Limits(snapshot_files=1), Limits(snapshot_bytes=1)):
            with self.subTest(limits=limits):
                self.assert_preflight_refusal(limits=limits)

    def test_mid_file_failure_retains_partial_bytes_and_full_evidence(self):
        source_before = self.source_state()
        snapshot = self.snapshot(assigned=("a.txt",))
        target = snapshot.candidate / "a.txt"
        original = target.read_bytes()
        proposed = "PROPOSED replacement retained for root review\n"
        prepared = snapshot.prepare_replacements((
            self.replacement(snapshot, text=proposed),
        ))
        original_write_all = worktrees._write_all

        def partial_target_write(fd, data):
            if os.readlink("/proc/self/fd/" + str(fd)) == str(target):
                os.write(fd, data[:5])
                raise OSError("Synthetic failure after a target write prefix")
            return original_write_all(fd, data)

        with mock.patch.object(worktrees, "_write_all", side_effect=partial_target_write):
            with self.assertRaises(WorktreeError) as caught:
                snapshot.apply_replacements(prepared)
        error = caught.exception
        self.assertEqual(error.candidate, snapshot.candidate)
        self.assertEqual(error.evidence_dir, snapshot.evidence_dir)
        self.assertEqual(tuple(error.applied_paths), ())
        self.assertEqual(error.uncertain_path, "a.txt")
        self.assertEqual(target.read_bytes(), proposed.encode("utf-8")[:5] + original[5:])
        retained = json.loads((snapshot.evidence_dir / "prepared.json").read_text())
        self.assertEqual(retained["files"][0]["original_utf8"], original.decode("utf-8"))
        self.assertEqual(retained["files"][0]["replacement_utf8"], proposed)
        failed = json.loads((snapshot.evidence_dir / "application-failed.json").read_text())
        self.assertEqual(failed["status"], "incomplete")
        self.assertEqual(failed["uncertain_path"], "a.txt")
        self.assertEqual(self.source_state(), source_before)
        with self.assertRaises(WorktreeError):
            snapshot.apply_replacements(prepared)

    def test_widened_owned_directory_permissions_refuse_verification_and_application(self):
        source_before = self.source_state()
        for location in ("storage", "session", "evidence", "candidate"):
            with self.subTest(location=location):
                snapshot = self.snapshot(assigned=("a.txt",))
                prepared = snapshot.prepare_replacements((self.replacement(snapshot),))
                paths = {
                    "storage": self.storage,
                    "session": snapshot.candidate.parent,
                    "evidence": snapshot.evidence_dir,
                    "candidate": snapshot.candidate,
                }
                path = paths[location]
                original_mode = stat.S_IMODE(path.stat().st_mode)
                original_bytes = (snapshot.candidate / "a.txt").read_bytes()
                try:
                    path.chmod(0o777)
                    with self.assertRaises(WorktreeError):
                        snapshot.verify_identity()
                    with self.assertRaises(WorktreeError):
                        snapshot.apply_replacements(prepared)
                    self.assertEqual((snapshot.candidate / "a.txt").read_bytes(),
                                     original_bytes)
                finally:
                    path.chmod(original_mode)
                # Restoring permissions does not reset an admitted application.
                with self.assertRaises(WorktreeError):
                    snapshot.apply_replacements(prepared)
        self.assertEqual(self.source_state(), source_before)

    def test_excessive_directory_depth_is_refused_before_candidate_creation(self):
        deep = self.source
        for _ in range(65):
            deep = deep / "d"
            deep.mkdir()
        (deep / "deep.txt").write_bytes(b"bounded fictional depth fixture\n")
        self.commit_all("Fixture unsupported directory depth")
        base = self.git("rev-parse", "HEAD").stdout.decode().strip()
        self.assert_preflight_refusal(base=base)

    def test_unsupported_platform_refuses_before_creating_candidate(self):
        with mock.patch.object(worktrees.sys, "platform", "unsupported-fixture-platform"):
            self.assert_preflight_refusal()

    def test_replacement_inode_with_identical_bytes_is_refused_after_preparation(self):
        source_before = self.source_state()
        snapshot = self.snapshot(assigned=("a.txt",))
        target = snapshot.candidate / "a.txt"
        original = target.read_bytes()
        prepared = snapshot.prepare_replacements((self.replacement(snapshot),))
        retained_inode = self.root / "retained-original-inode"
        target.rename(retained_inode)
        target.write_bytes(original)
        self.assertNotEqual(target.stat().st_ino, retained_inode.stat().st_ino)
        with self.assertRaises(WorktreeError) as caught:
            snapshot.apply_replacements(prepared)
        self.assertEqual(tuple(caught.exception.applied_paths), ())
        self.assertEqual(target.read_bytes(), original)
        self.assertEqual(retained_inode.read_bytes(), original)
        self.assertEqual(self.source_state(), source_before)

    def test_client_and_instruction_paths_cannot_be_assigned(self):
        paths = (
            "AGENTS.md", "CLAUDE.md", ".codex/config.toml",
            ".claude/settings.json", ".agents/policy.txt", ".aaiaw-kit/config.json",
        )
        for name in paths:
            path = self.source / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"Fictional control file, never executed.\n")
        self.commit_all("Fixture protected control paths")
        base = self.git("rev-parse", "HEAD").stdout.decode().strip()
        for name in paths:
            with self.subTest(name=name):
                self.assert_preflight_refusal(assigned=(name,), base=base)

    def test_relative_or_empty_path_search_entries_are_refused(self):
        original = os.environ.get("PATH", "")
        for value in (".:" + original, ":" + original, original + ":",
                      "relative/bin:" + original):
            with self.subTest(value=value):
                with mock.patch.dict(os.environ, {"PATH": value}):
                    self.assert_preflight_refusal()

    def test_failure_after_worktree_creation_retains_candidate_and_evidence(self):
        source_before = self.source_state()
        original_run = worktrees._Git.run

        def fail_after_add(git, *arguments):
            result = original_run(git, *arguments)
            if arguments[:2] == ("worktree", "add"):
                raise WorktreeError("Synthetic failure after native Git creation")
            return result

        with mock.patch.object(worktrees._Git, "run", new=fail_after_add):
            with self.assertRaises(WorktreeError) as caught:
                self.snapshot()
        error = caught.exception
        self.assertIsNotNone(error.candidate)
        self.assertIsNotNone(error.evidence_dir)
        self.assertTrue(error.candidate.is_dir())
        self.assertTrue((error.candidate / ".git").is_file())
        self.assertTrue(error.evidence_dir.is_dir())
        self.assertTrue((error.evidence_dir / "snapshot-failed.json").is_file())
        self.assertEqual((error.candidate / "a.txt").read_bytes(),
                         (self.source / "a.txt").read_bytes())
        self.assertEqual(self.source_state(), source_before)


@unittest.skipUnless(hasattr(os, "killpg") and hasattr(os, "getpgid"),
                     "Requires POSIX process-group symbols; all operations are mocked.")
class GitGroupLifecycleUnitTests(unittest.TestCase):
    """Pure mocked lifecycle checks: no repository, process, or signal is created."""

    def test_owned_group_termination_uses_killpg_and_bounded_wait(self):
        process = mock.Mock()
        process.pid = 424242
        process.poll.return_value = None
        process.wait.return_value = 0
        with mock.patch.object(worktrees.os, "getpgid", return_value=process.pid), \
                mock.patch.object(worktrees.os, "killpg") as killpg, \
                mock.patch.object(worktrees, "_group_exists", return_value=False):
            self.assertTrue(worktrees._stop_git_group(process))
        killpg.assert_called_once_with(process.pid, worktrees.signal.SIGKILL)
        process.wait.assert_called_once()
        timeout = process.wait.call_args.kwargs["timeout"]
        self.assertGreater(timeout, 0)
        self.assertLessEqual(timeout, 2.0)

    def test_permission_and_wait_timeout_remain_unresolved(self):
        for failure in ("permission", "timeout"):
            with self.subTest(failure=failure):
                process = mock.Mock()
                process.pid = 424242
                process.poll.return_value = None
                process.wait.return_value = 0
                if failure == "timeout":
                    process.wait.side_effect = subprocess.TimeoutExpired("fictional-git", 0.1)
                signal_error = PermissionError("fictional refusal") if failure == "permission" else None
                with mock.patch.object(worktrees.os, "getpgid", return_value=process.pid), \
                        mock.patch.object(worktrees.os, "killpg", side_effect=signal_error) as killpg, \
                        mock.patch.object(worktrees, "_group_exists", return_value=False):
                    self.assertFalse(worktrees._stop_git_group(process))
                killpg.assert_called_once_with(process.pid, worktrees.signal.SIGKILL)
                if failure == "permission":
                    process.wait.assert_not_called()
                else:
                    process.wait.assert_called_once()
                    self.assertLessEqual(process.wait.call_args.kwargs["timeout"], 2.0)


if __name__ == "__main__":
    unittest.main()
