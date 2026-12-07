# Test-only Linux lifetime supervisor. No application protocol or environment dump.
import ctypes
import errno
import json
import os
import select
import signal
import sys
import time


def main():
    report_fd, control_fd = 4, 3
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(36, 1, 0, 0, 0) != 0:  # PR_SET_CHILD_SUBREAPER
        raise OSError(ctypes.get_errno(), "subreaper unavailable")
    stopping = False

    def cancel(_signal, _frame):
        nonlocal stopping
        stopping = True

    for number in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(number, cancel)
    error_read, error_write = os.pipe()  # CLOEXEC: empty on successful exec.
    start = time.monotonic()
    root = os.fork()
    if root == 0:
        os.close(error_read)
        os.close(control_fd)
        os.close(report_fd)
        try:
            os.execvpe(sys.argv[1], sys.argv[1:], os.environ)
        except OSError as error:
            os.write(error_write, str(error.errno).encode("ascii"))
            os._exit(127)
    os.close(error_write)
    status = None
    reaped = 0

    def reap():
        nonlocal status, reaped
        while True:
            try:
                pid, value = os.waitpid(-1, os.WNOHANG)
            except ChildProcessError:
                return False
            if pid == 0:
                return True
            if pid == root:
                status = value
            else:
                reaped += 1

    while status is None and not stopping:
        reap()
        if status is not None:
            break
        ready, _, _ = select.select([control_fd], [], [], 0.02)
        if ready:
            os.read(control_fd, 1)  # A request OR owner EOF withdraws the lifetime.
            stopping = True
    cleanup = time.monotonic()
    # Killing an adopted parent adopts its descendants here, even after setsid or
    # double fork. Never settle while waitpid still reports owned children.
    while reap():
        with open("/proc/self/task/%d/children" % os.getpid(), encoding="ascii") as children:
            pids = children.read().split()
        for pid in pids:
            try:
                os.kill(int(pid), signal.SIGKILL)
            except ProcessLookupError:
                pass
        time.sleep(0.005)
    exec_error = os.read(error_read, 32)
    os.close(error_read)
    native_signal = os.WTERMSIG(status) if os.WIFSIGNALED(status) else None
    code = os.WEXITSTATUS(status) if os.WIFEXITED(status) else None
    record = {"code": code, "signal": signal.Signals(native_signal).name if native_signal else None,
              "execErrno": int(exec_error) if exec_error else 0, "retired": True, "reapedDescendants": reaped,
              "executionMs": (cleanup - start) * 1000, "cleanupMs": (time.monotonic() - cleanup) * 1000}
    os.write(report_fd, (json.dumps(record) + "\n").encode("ascii"))
    os.close(report_fd)
    if native_signal:
        if native_signal != signal.SIGKILL:  # SIGKILL has no configurable handler.
            signal.signal(native_signal, signal.SIG_DFL)
        os.kill(os.getpid(), native_signal)  # Replay the actual exec child's wait status.
    return code


try:
    result = main()
except OSError as error:
    # Numeric setup failure only. Never print argv, paths, output or environment.
    try:
        os.write(4, (json.dumps({"retired": False, "setupErrno": error.errno or errno.EIO}) + "\n").encode("ascii"))
    except OSError:
        pass
    result = 125
sys.exit(result)
