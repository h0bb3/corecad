"""Run CoreCAD test pages in headless Chrome. With no arguments run every page."""
import queue
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path

from browser import Browser, ROOT
import pair_colours
import runner
import stamp

# Pages that also load OpenCascade, despite their names.
KERNEL_PAGES = {'clearance', 'drawing', 'example', 'export', 'export2d', 'foundations', 'holes',
                'interference', 'measure', 'properties'}


def arguments(argv):
    p = runner.parser(__doc__, 120)
    p.add_argument('pages', nargs='*', help='test/*.test.html paths')
    p.add_argument('--only', help='run tests whose name contains this text')
    p.add_argument('--fast', action='store_true', help='skip OpenCascade and spike pages')
    p.add_argument('--skip-spikes', action='store_true', help='skip spike pages')
    p.add_argument('--summary', action='store_true', help='append page timings and the five slowest')
    return p.parse_intermixed_args(argv)


def selected(page, args):
    name = Path(page.split('?')[0]).name.removesuffix('.test.html')
    family = name.split('-')[0]
    if family == 'spike' and (args.fast or args.skip_spikes):
        return False
    return not (args.fast and (family == 'kernel' or name in KERNEL_PAGES))


def checks():
    bad = 0
    if not stamp.current():
        print('== src/version.js\n   NOT CURRENT: run  python tools/stamp.py')
        bad += 1
    for name, n in pair_colours.alone().items():
        print(f'== {name}\n   {n} COLOUR(S) WITHOUT A DARK PAIR: run  python tools/pair_colours.py  and look at the dark page')
        bad += 1
    return bad


def run_page(p, page, args):
    start = time.monotonic()
    p.console.clear()
    p.ws.deadline = start + args.timeout
    url = page + (('&' if '?' in page else '?') + 'only=' + args.only if args.only else '')
    try:
        p.goto(url)
        r = p.wait('window.__tests && window.__tests.done && window.__tests', timeout=args.timeout)
        errors = p.errors()
        lines = list(r['lines']) + [f'[console] {e}' for e in errors]
        lines.append(f"{r['passed']} passed, {r['failed']} failed")
        status = 'FAIL' if r['failed'] or errors else 'PASS'
    except Exception as e:
        lines = [f'DID NOT FINISH: {e}'] + [f'[{k}] {t}' for k, t in p.console[-20:]]
        status = 'TIMEOUT' if isinstance(e, TimeoutError) else 'FAIL'
    return runner.Result(page, status, time.monotonic() - start, '\n'.join('   ' + line for line in lines))


def run_pages(pages, args):
    jobs = min(args.jobs, len(pages))
    todo = queue.SimpleQueue()
    results = [None] * len(pages)
    order = list(range(len(pages)))
    if jobs > 1:
        # Start the two long thread builds first. Print in the original order.
        long = {'kernel-revolve.test.html', 'spike-helix.test.html'}
        order.sort(key=lambda i: Path(pages[i]).name not in long)
    for i in order:
        todo.put(i)
    for _ in range(jobs):
        todo.put(None)
    stop = threading.Event()
    browsers = [None] * jobs

    def worker(slot):
        with ExitStack() as stack:
            b = None
            while not stop.is_set():
                i = todo.get()
                if i is None:
                    return
                if jobs == 1:
                    print(f'== {pages[i]}', flush=True)
                if b is None:
                    browsers[slot] = Browser()
                    try:
                        b = stack.enter_context(browsers[slot])
                    except Exception as e:
                        results[i] = runner.Result(pages[i], 'FAIL', 0, f'   Chrome startup failed: {e}')
                        if jobs == 1:
                            print(results[i].log)
                        return  # let any remaining workers finish the queue
                result = results[i] = run_page(b.page, pages[i], args)
                if jobs == 1:
                    print(result.log, flush=True)
                # A timed-out DevTools socket or a dead Chrome must not
                # turn the rest of the queue into spurious failures.
                if result.status != 'PASS':
                    stack.close()
                    b = None

    with ThreadPoolExecutor(jobs) as pool:
        try:
            for future in [pool.submit(worker, slot) for slot in range(jobs)]:
                future.result()
        finally:
            stop.set()
            for b in browsers:
                if b and b.chrome and b.chrome.poll() is None:
                    b.chrome.terminate()
    for i, result in enumerate(results):
        if result is None:
            results[i] = runner.Result(pages[i], 'FAIL', 0, '   No browser available')
        if jobs > 1 or result is None:
            print(f'== {pages[i]}\n{results[i].log}')
    return results


def main(argv=None):
    args = arguments(argv)
    pages = args.pages or sorted(p.relative_to(ROOT).as_posix() for p in (ROOT / 'test').glob('*.test.html'))
    pages = [page for page in pages if selected(page, args)]
    if not pages:
        print('no test pages')
        return 1
    start = time.monotonic()
    bad = checks()
    results = run_pages(pages, args)
    bad += sum(r.status != 'PASS' for r in results)
    print('ALL PASSED' if not bad else f'{bad} PAGE(S) FAILED')
    if args.summary:
        runner.summary(results, start)
    return 1 if bad else 0


if __name__ == '__main__':
    runner.prepare()
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
