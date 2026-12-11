"""Own one client's descendant lifetime without changing the caller process.

Linux uses a dedicated child subreaper. Windows assigns the suspended client to
a non-inherited Job Object before any client code runs. Unsupported platforms
fail closed. These mechanisms control ordinary descendant lifetime, not hostile
same-user processes or full-host access. This module has no model/client logic.
"""

from __future__ import annotations

import ctypes
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

CLEANUP_SECONDS = 3.0
FAILURE = 125


def _report(message: str) -> None:
    print("AAIAW supervisor: " + message, file=sys.stderr, flush=True)


def _linux_children() -> list[int]:
    # Kernel-owned ancestry, not PID numbers supplied by a client or state file.
    path = Path(f"/proc/self/task/{os.getpid()}/children")
    try:
        return [int(value) for value in path.read_text().split() if value.isdecimal()]
    except FileNotFoundError:
        # Some kernels omit the optional task/children interface. /proc stat
        # still exposes kernel parentage and the subreaper still adopts orphans.
        children = []
        for entry in Path("/proc").iterdir():
            if not entry.name.isdecimal():
                continue
            try:
                stat = (entry / "stat").read_text()
            except (FileNotFoundError, ProcessLookupError):
                continue
            fields = stat[stat.rfind(")") + 1:].split()
            if len(fields) >= 2 and fields[1] == str(os.getpid()):
                children.append(int(entry.name))
        return children


def _linux_cleanup() -> bool:
    """Reparenting reaches this subreaper even after double forks or setsid()."""
    deadline = time.monotonic() + CLEANUP_SECONDS
    soft_deadline = time.monotonic() + 0.1
    while True:
        try:
            children = _linux_children()
        except OSError:
            _report("kernel child ownership could not be read; cleanup is unverified")
            return False
        for pid in children:
            if pid <= 1:
                _report("invalid kernel child identifier; cleanup stopped")
                return False
            try:
                # Direct children cannot be reaped or have their PID reused by
                # another process. This single-threaded supervisor reaps only
                # after signaling its current snapshot.
                os.kill(pid, signal.SIGTERM if time.monotonic() < soft_deadline else signal.SIGKILL)
            except ProcessLookupError:
                pass
            except PermissionError:
                _report("operating-system permissions prevented descendant cleanup")
                return False
        try:
            while True:
                waited, _ = os.waitpid(-1, os.WNOHANG)
                if waited == 0:
                    break
        except ChildProcessError:
            return True
        if time.monotonic() >= deadline:
            _report("owned descendants did not exit within the cleanup interval")
            return False
        time.sleep(0.01)


def _linux_run(argv: list[str], parent_pid: int) -> int:
    stopping = False

    def stop(_signum: int, _frame: object) -> None:
        nonlocal stopping
        stopping = True

    for signum in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(signum, stop)
    try:
        if parent_pid <= 1 or os.getppid() != parent_pid:
            raise OSError("parent unavailable")
        libc = ctypes.CDLL(None, use_errno=True)
        prctl = libc.prctl
        prctl.argtypes = [ctypes.c_int, ctypes.c_ulong, ctypes.c_ulong,
                          ctypes.c_ulong, ctypes.c_ulong]
        prctl.restype = ctypes.c_int
        # Set the death signal before starting any client. Recheck the parent
        # after prctl to cover a death before registration.
        if prctl(1, signal.SIGTERM, 0, 0, 0) != 0:
            raise OSError("parent-death registration unavailable")
        if prctl(36, 1, 0, 0, 0) != 0:
            raise OSError("subreaper registration unavailable")
        if os.getppid() != parent_pid or stopping:
            raise OSError("parent unavailable")
        _linux_children()
    except (OSError, AttributeError):
        _report("Linux lifetime ownership could not be established; client was not launched")
        return FAILURE
    child = None
    exit_code = FAILURE
    try:
        if stopping:
            return FAILURE
        child = subprocess.Popen(argv, close_fds=True, start_new_session=True)
        while child.poll() is None and not stopping:
            time.sleep(0.01)
        exit_code = child.returncode if child.returncode is not None else 128 + signal.SIGTERM
    except OSError:
        _report("client could not be started")
    finally:
        if not _linux_cleanup():
            exit_code = FAILURE
    # Preserve ordinary client exit statuses. Signals become conventional
    # 128+signal statuses because this is a supervising process.
    return exit_code if exit_code >= 0 else 128 - exit_code


# Fixed-width Windows structures allow offline mocks on other platforms too.
DWORD = ctypes.c_uint32
WORD = ctypes.c_uint16
HANDLE = ctypes.c_void_p
BOOL = ctypes.c_int32
SIZE_T = ctypes.c_size_t
ULONGLONG = ctypes.c_uint64


class _FileTime(ctypes.Structure):
    _fields_ = [("low", DWORD), ("high", DWORD)]


class _StartupInfo(ctypes.Structure):
    _fields_ = [
        ("cb", DWORD), ("reserved", ctypes.c_wchar_p), ("desktop", ctypes.c_wchar_p),
        ("title", ctypes.c_wchar_p), ("x", DWORD), ("y", DWORD), ("x_size", DWORD),
        ("y_size", DWORD), ("x_chars", DWORD), ("y_chars", DWORD),
        ("fill", DWORD), ("flags", DWORD), ("show", WORD), ("reserved_size", WORD),
        ("reserved_bytes", ctypes.c_void_p), ("stdin", HANDLE), ("stdout", HANDLE),
        ("stderr", HANDLE),
    ]


class _ProcessInfo(ctypes.Structure):
    _fields_ = [("process", HANDLE), ("thread", HANDLE), ("pid", DWORD), ("tid", DWORD)]


class _BasicLimits(ctypes.Structure):
    _fields_ = [
        ("process_time", ctypes.c_int64), ("job_time", ctypes.c_int64),
        ("flags", DWORD), ("min_working_set", SIZE_T), ("max_working_set", SIZE_T),
        ("active_limit", DWORD), ("affinity", SIZE_T), ("priority", DWORD),
        ("scheduling", DWORD),
    ]


class _IoCounters(ctypes.Structure):
    _fields_ = [(name, ULONGLONG) for name in (
        "read_ops", "write_ops", "other_ops", "read_bytes", "write_bytes", "other_bytes",
    )]


class _ExtendedLimits(ctypes.Structure):
    _fields_ = [
        ("basic", _BasicLimits), ("io", _IoCounters), ("process_memory", SIZE_T),
        ("job_memory", SIZE_T), ("peak_process_memory", SIZE_T), ("peak_job_memory", SIZE_T),
    ]


class _JobAccounting(ctypes.Structure):
    _fields_ = [
        ("user_time", ctypes.c_int64), ("kernel_time", ctypes.c_int64),
        ("period_user_time", ctypes.c_int64), ("period_kernel_time", ctypes.c_int64),
        ("page_faults", DWORD), ("total_processes", DWORD), ("active_processes", DWORD),
        ("terminated_processes", DWORD),
    ]


def _windows_api():
    api = ctypes.WinDLL("kernel32", use_last_error=True)
    signatures = {
        "CreateJobObjectW": ([ctypes.c_void_p, ctypes.c_wchar_p], HANDLE),
        "SetInformationJobObject": ([HANDLE, ctypes.c_int, ctypes.c_void_p, DWORD], BOOL),
        "QueryInformationJobObject": ([HANDLE, ctypes.c_int, ctypes.c_void_p, DWORD, ctypes.c_void_p], BOOL),
        "AssignProcessToJobObject": ([HANDLE, HANDLE], BOOL),
        "TerminateJobObject": ([HANDLE, DWORD], BOOL),
        "CreateProcessW": ([ctypes.c_wchar_p, ctypes.c_wchar_p, ctypes.c_void_p,
                            ctypes.c_void_p, BOOL, DWORD, ctypes.c_void_p,
                            ctypes.c_wchar_p, ctypes.POINTER(_StartupInfo),
                            ctypes.POINTER(_ProcessInfo)], BOOL),
        "ResumeThread": ([HANDLE], DWORD),
        "TerminateProcess": ([HANDLE, DWORD], BOOL),
        "GetExitCodeProcess": ([HANDLE, ctypes.POINTER(DWORD)], BOOL),
        "GetStdHandle": ([DWORD], HANDLE),
        "SetHandleInformation": ([HANDLE, DWORD, DWORD], BOOL),
        "CloseHandle": ([HANDLE], BOOL),
        "OpenProcess": ([DWORD, BOOL, DWORD], HANDLE),
        "GetCurrentProcess": ([], HANDLE),
        "GetProcessTimes": ([HANDLE, ctypes.POINTER(_FileTime), ctypes.POINTER(_FileTime),
                             ctypes.POINTER(_FileTime), ctypes.POINTER(_FileTime)], BOOL),
        "WaitForSingleObject": ([HANDLE, DWORD], DWORD),
        "WaitForMultipleObjects": ([DWORD, ctypes.POINTER(HANDLE), BOOL, DWORD], DWORD),
    }
    for name, (argtypes, restype) in signatures.items():
        function = getattr(api, name)
        function.argtypes = argtypes
        function.restype = restype
    return api


def _creation_time(api, handle: int) -> int:
    values = [_FileTime() for _ in range(4)]
    if not api.GetProcessTimes(handle, *(ctypes.byref(value) for value in values)):
        raise OSError("process identity unavailable")
    return (values[0].high << 32) | values[0].low


def _windows_empty_job(api, job: int) -> bool:
    if not api.TerminateJobObject(job, FAILURE):
        _report("Windows job termination failed; cleanup is unverified")
        return False
    deadline = time.monotonic() + CLEANUP_SECONDS
    while True:
        info = _JobAccounting()
        if not api.QueryInformationJobObject(job, 1, ctypes.byref(info), ctypes.sizeof(info), None):
            _report("Windows job membership could not be verified after termination")
            return False
        if info.active_processes == 0:
            return True
        if time.monotonic() >= deadline:
            _report("Windows job members did not exit within the cleanup interval")
            return False
        time.sleep(0.01)


def _windows_run(argv: list[str], parent_pid: int) -> int:
    api = _windows_api()
    parent = job = None
    child = _ProcessInfo()
    assigned = False
    exit_code = FAILURE
    try:
        if parent_pid <= 1:
            raise OSError("invalid parent")
        # The handle keeps parent identity stable. A recycled PID from before
        # startup is rejected by comparing process creation times.
        parent = api.OpenProcess(0x00100000 | 0x1000, False, parent_pid)
        if (not parent or api.WaitForSingleObject(parent, 0) != 258
                or _creation_time(api, parent) > _creation_time(api, api.GetCurrentProcess())):
            raise OSError("parent identity unavailable")
        job = api.CreateJobObjectW(None, None)
        if not job:
            raise OSError("job unavailable")
        limits = _ExtendedLimits()
        limits.basic.flags = 0x00002000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not api.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            raise OSError("job lifetime limit unavailable")
        startup = _StartupInfo()
        startup.cb = ctypes.sizeof(startup)
        startup.flags = 0x00000100  # STARTF_USESTDHANDLES
        for name, identifier in (("stdin", -10), ("stdout", -11), ("stderr", -12)):
            handle = api.GetStdHandle(identifier & 0xFFFFFFFF)
            if not handle or handle == ctypes.c_void_p(-1).value:
                raise OSError("standard pipe unavailable")
            if not api.SetHandleInformation(handle, 1, 1):
                raise OSError("standard pipe inheritance unavailable")
            setattr(startup, name, handle)
        command = ctypes.create_unicode_buffer(subprocess.list2cmdline(argv))
        # No shell and no breakaway permission. Assignment occurs before the
        # first client instruction, eliminating a launch-to-assignment race.
        if not api.CreateProcessW(argv[0], command, None, None, True, 0x00000004,
                                  None, None, ctypes.byref(startup), ctypes.byref(child)):
            raise OSError("suspended client creation failed")
        if not api.AssignProcessToJobObject(job, child.process):
            raise OSError("job assignment denied")
        assigned = True
        if api.WaitForSingleObject(parent, 0) != 258:
            raise OSError("parent exited before client startup")
        if api.ResumeThread(child.thread) == 0xFFFFFFFF:
            raise OSError("client resume failed")
        waited = api.WaitForMultipleObjects(2, (HANDLE * 2)(child.process, parent), False, 0xFFFFFFFF)
        if waited == 0:
            code = DWORD()
            if not api.GetExitCodeProcess(child.process, ctypes.byref(code)):
                raise OSError("client status unavailable")
            exit_code = code.value
        elif waited != 1:
            raise OSError("client lifetime wait failed")
    except (OSError, AttributeError):
        _report("Windows lifetime ownership or client startup failed; no unowned client was resumed")
    finally:
        if child.process and not assigned:
            # A failed assignment leaves only our suspended process. It must
            # never be resumed as a permissive fallback.
            if not api.TerminateProcess(child.process, FAILURE):
                _report("suspended client cleanup failed")
            api.WaitForSingleObject(child.process, int(CLEANUP_SECONDS * 1000))
        if job and not _windows_empty_job(api, job):
            exit_code = FAILURE
        for handle in (child.thread, child.process, job, parent):
            if handle:
                api.CloseHandle(handle)
    return exit_code


def main(argv: list[str]) -> int:
    if len(argv) < 4 or argv[0] != "--parent-pid" or not argv[1].isdecimal() or argv[2] != "--":
        _report("invalid supervisor invocation; no client was launched")
        return FAILURE
    parent_pid, command = int(argv[1]), argv[3:]
    if sys.platform.startswith("linux"):
        return _linux_run(command, parent_pid)
    if sys.platform == "win32":
        return _windows_run(command, parent_pid)
    _report("managed execution requires Linux subreaper or Windows Job Object support")
    return FAILURE


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
