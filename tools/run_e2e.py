"""Run whole CoreCAD E2E suites in separate processes, locally unless --live is requested."""
import ctypes
import fnmatch
import multiprocessing
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from contextlib import suppress
from pathlib import Path

from browser import ROOT
import runner


def arguments(argv):
    p = runner.parser(__doc__, 600)
    p.add_argument('suites', nargs='*', help='script names or paths, e.g. e2e.py tools/e2e_api.py')
    p.add_argument('--only', action='append', default=[], help='name substring or glob (repeatable)')
    p.add_argument('--exclude', action='append', default=[], help='omit matches (repeatable)')
    p.add_argument('--list', action='store_true', help='list the selection without running it')
    p.add_argument('--live', action='store_true', help='use the public relay for e2e_bridge.py')
    args = p.parse_intermixed_args(argv)
    found = sorted(path for path in (ROOT / 'tools').glob('e2e*.py') if path.is_file())
    names = {key: path for path in found for key in (path.name, path.stem, 'tools/' + path.name, str(path))}
    chosen = []
    for name in args.suites:
        key = Path(name).as_posix()
        if key not in names:
            p.error(f'unknown suite: {name}')
        if names[key] not in chosen:
            chosen.append(names[key])

    def matches(path, patterns):
        return any(pattern in path.name or fnmatch.fnmatchcase(path.name, pattern) for pattern in patterns)

    suites = [path for path in chosen or found if (not args.only or matches(path, args.only))
              and not matches(path, args.exclude)]
    if not suites:
        p.error('no suites selected')
    if args.live and not any(path.name == 'e2e_bridge.py' for path in suites):
        p.error('--live requires e2e_bridge.py')
    return args, suites


def stop_tree(proc):
    if os.name == 'nt':
        if proc.poll() is None:
            subprocess.run(['taskkill', '/F', '/T', '/PID', str(proc.pid)], capture_output=True)
            proc.kill()
    else:
        # Give the Python suite a chance to close Chrome and its relay normally.
        if proc.poll() is None:
            proc.send_signal(signal.SIGINT)
            with suppress(subprocess.TimeoutExpired):
                proc.wait(2)
        # Also clean up descendants when a suite itself exited early.
        with suppress(ProcessLookupError):
            os.killpg(proc.pid, signal.SIGKILL)
    proc.wait()


def adopt_children():
    if sys.platform == 'linux' and ctypes.CDLL(None).prctl(36, 1, 0, 0, 0) != 0:  # PR_SET_CHILD_SUBREAPER
        raise RuntimeError('Could not enable cleanup of orphaned children')


def init_worker(stop):
    global cancelled, busy
    cancelled, busy = stop, threading.Lock()
    runner.prepare(lambda *_: None)
    # A broken process pool uses SIGTERM to stop the other workers.
    signal.signal(signal.SIGTERM, signal.SIG_DFL)
    adopt_children()

    def exit_with_parent():
        # If the runner itself is killed, the pool cannot wake idle workers.
        multiprocessing.parent_process().join()
        cancelled.value = 1
        with busy:  # an active suite has to finish its cleanup first
            os._exit(1)

    threading.Thread(target=exit_with_parent, daemon=True).start()


def reap(orphaned_suites=False):
    # A worker has only one suite, now joined. Its adopted orphans can include
    # detached Puppeteer process groups. Collect them before removing TMPDIR.
    while sys.platform == 'linux':
        children = [int(pid) for pid in Path('/proc/thread-self/children').read_text().split()]
        if orphaned_suites:
            # After a worker crash the CLI adopts its suites. The multiprocessing
            # resource tracker belongs to the CLI's own session and stays alive.
            children = [pid for pid in children if os.getsid(pid) != os.getsid(0)]
        if not children:
            return
        for pid in children:
            if not os.waitpid(pid, os.WNOHANG)[0]:
                with suppress(ProcessLookupError):
                    os.kill(pid, signal.SIGKILL)
        time.sleep(0.02)


def run_suite(path, args):
    with busy:
        if not cancelled.value:
            return execute(path, args)


def execute(path, args):
    start = time.monotonic()
    command = [sys.executable, '-u', str(path)]
    if args.live and path.name == 'e2e_bridge.py':
        command.append('--live')
    print(f'Running {path.name}', flush=True)
    # A private temp root includes browser.py's profile pool and any local store.
    # A file, unlike a pipe, never blocks on a grandchild keeping stdout open.
    with (tempfile.TemporaryDirectory(dir=args.tmp, ignore_cleanup_errors=sys.platform != 'linux') as tmp,
          tempfile.TemporaryFile() as log):
        env = dict(os.environ, TMPDIR=tmp, TEMP=tmp, TMP=tmp, PYTHONIOENCODING='utf-8')
        proc = subprocess.Popen(command, cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT,
                                start_new_session=os.name != 'nt')
        try:
            while proc.poll() is None:
                remaining = args.timeout - (time.monotonic() - start)
                if remaining <= 0 or cancelled.value:
                    status = 'TIMEOUT'
                    break
                with suppress(subprocess.TimeoutExpired):
                    proc.wait(min(remaining, 0.1))
            else:
                status = 'PASS' if proc.returncode == 0 else 'FAIL'
        finally:
            stop_tree(proc)
            reap()
        output = ''
        if status != 'PASS':
            log.seek(0)
            output = log.read().decode('utf-8', 'replace').rstrip()
    return runner.Result(path.name, status, time.monotonic() - start, output)


def main(argv=None):
    args, suites = arguments(argv)
    if args.list:
        for path in suites:
            print(path.name)
        return 0
    # The outer directory also owns a worker's abandoned profile if the OS
    # terminates that worker. Stop any adopted browsers before removing it.
    # macOS's long default temp path can overflow the relay's Unix socket name.
    base = '/tmp' if sys.platform == 'darwin' else None
    with tempfile.TemporaryDirectory(dir=base, prefix='cc-', ignore_cleanup_errors=sys.platform != 'linux') as args.tmp:
        try:
            return run_all(suites, args)
        finally:
            if __name__ == '__main__':
                reap(orphaned_suites=True)


def run_all(suites, args):
    start = time.monotonic()
    ctx = multiprocessing.get_context('spawn')
    # No lock that can be held by a worker killed under memory pressure.
    stop = ctx.RawValue('b', 0)
    results = []
    with ProcessPoolExecutor(min(args.jobs, len(suites)), mp_context=ctx,
                             initializer=init_worker, initargs=(stop,)) as pool:
        try:
            futures = [pool.submit(run_suite, path, args) for path in suites]
            for path, future in zip(suites, futures):
                try:
                    result = future.result()
                except (BrokenProcessPool, OSError) as e:
                    if isinstance(e, BrokenProcessPool):
                        stop.value = 1
                    result = runner.Result(path.name, 'FAIL', 0, str(e))
                if result.status != 'PASS':
                    print(f'== {path.name} {result.status}\n{result.log}', flush=True)
                results.append(result)
        finally:
            stop.value = 1
    runner.summary(results, start)
    return int(any(r.status != 'PASS' for r in results))


if __name__ == '__main__':
    runner.prepare()
    adopt_children()
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
