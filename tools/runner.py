"""Common options and wall-clock timings for the two browser test runners."""
import argparse
import math
import os
import signal
import time
from dataclasses import dataclass


def seconds(text):
    value = float(text)
    if not math.isfinite(value) or value <= 0:
        raise argparse.ArgumentTypeError('expected a positive number of seconds')
    return value


def parser(description, timeout):
    p = argparse.ArgumentParser(description=description, allow_abbrev=False)
    p.add_argument('--jobs', '-j', type=int, choices=range(1, 5), default=1,
                   help='maximum concurrent workers (default 1)')
    p.add_argument('--timeout', type=seconds, default=timeout, metavar='S',
                   help='timeout in seconds per test file (default %(default)s)')
    return p


def prepare(handler=signal.default_int_handler):
    # The server, Chrome and any relay children inherit the runner's priority.
    if hasattr(os, 'setpriority'):
        os.setpriority(os.PRIO_PROCESS, 0, 19)
    for name in ('SIGINT', 'SIGTERM', 'SIGHUP'):
        sig = getattr(signal, name, None)
        if sig is None or (name == 'SIGHUP' and signal.getsignal(sig) == signal.SIG_IGN):
            continue  # preserve nohup
        signal.signal(sig, handler)


@dataclass
class Result:
    name: str
    status: str
    seconds: float
    log: str = ''


def summary(results, start):
    elapsed = time.monotonic() - start
    width = max(len(r.name) for r in results)
    print()
    for r in results:
        print(f'{r.name:<{width}}  {r.status:<7} {r.seconds:7.2f} s')
    passed = sum(r.status == 'PASS' for r in results)
    print(f'{passed}/{len(results)} passed in {elapsed:.2f} s (wall time)')
    print('Slowest:')
    for r in sorted(results, key=lambda r: -r.seconds)[:5]:
        print(f'  {r.seconds:7.2f} s  {r.name}')
