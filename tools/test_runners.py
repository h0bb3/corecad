"""Quick runner checks with stand-in pages and scripts. No Chrome or Node required."""
import contextlib
import io
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import MagicMock, patch

import browser
import run_e2e
import run_tests
import runner


class Pages(unittest.TestCase):
    def test_filters_and_old_arguments(self):
        args = run_tests.arguments(['test/doc.test.html', '--only', 'a test', '--timeout', '17', 'b'])
        self.assertEqual((args.jobs, args.only, args.timeout, args.summary), (1, 'a test', 17, False))
        self.assertEqual(args.pages, ['test/doc.test.html', 'b'])
        for flags, expected in [([], [True] * 6), (['--skip-spikes'], [True] * 4 + [False] * 2),
                                (['--fast'], [True] + [False] * 5)]:
            args = run_tests.arguments(flags)
            names = ['doc', 'kernel', 'kernel-parts', 'example', 'spike', 'spike-other']
            self.assertEqual([run_tests.selected(f'test/{n}.test.html', args) for n in names], expected)

    def test_fast_skips_real_kernel_users(self):
        args = run_tests.arguments(['--fast'])
        for page in (run_tests.ROOT / 'test').glob('*.test.html'):
            if run_tests.selected(str(page), args):
                for call in ('loadKernel(', 'createKernel(', 'createStore('):
                    self.assertNotIn(call, page.read_text(encoding='utf-8'), page.name)

    def test_limits(self):
        for parse in (run_tests.arguments, run_e2e.arguments):
            for flag, value in [('--jobs', '0'), ('--jobs', '5'), ('--timeout', '-1'), ('--timeout', 'nan')]:
                with self.subTest(flag=flag, value=value), contextlib.redirect_stderr(io.StringIO()):
                    with self.assertRaises(SystemExit) as error:
                        parse([flag, value])
                    self.assertEqual(error.exception.code, 2)

    def test_output_and_preflight(self):
        with patch.object(run_tests, 'Browser') as browser, patch.object(run_tests.stamp, 'current') as stamp, \
                patch.object(run_tests.pair_colours, 'alone', return_value={}) as colours:
            p = browser.return_value.__enter__.return_value.page
            p.wait.return_value = dict(passed=1, failed=0, lines=['ok'])
            p.errors.return_value = []
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(run_tests.main(['a', '--only', 'abc']), 0)
            p.goto.assert_called_once_with('a?only=abc')
            self.assertEqual(out.getvalue(), '== a\n   ok\n   1 passed, 0 failed\nALL PASSED\n')
            stamp.return_value = False
            colours.return_value = {'style.css': 1}
            with contextlib.redirect_stdout(io.StringIO()) as out:
                self.assertEqual(run_tests.main(['--fast', 'a', 'b', '--jobs', '2']), 1)
            self.assertIn('NOT CURRENT', out.getvalue())
            self.assertIn('WITHOUT A DARK PAIR', out.getvalue())
            self.assertLess(out.getvalue().index('== a'), out.getvalue().index('== b'))

    def test_console_timeout_and_interrupt(self):
        with patch.object(run_tests, 'Browser') as browser, contextlib.redirect_stdout(io.StringIO()):
            p = browser.return_value.__enter__.return_value.page
            p.wait.return_value = dict(passed=1, failed=0, lines=[])
            p.errors.return_value = ['error']
            args = run_tests.arguments([])
            self.assertEqual(run_tests.run_page(p, 'a', args).status, 'FAIL')
            p.wait.side_effect = TimeoutError()
            self.assertEqual(run_tests.run_pages(['a'], args)[0].status, 'TIMEOUT')
            p.wait.side_effect = KeyboardInterrupt()
            with self.assertRaises(KeyboardInterrupt):
                run_tests.run_pages(['a'], args)
            self.assertEqual(browser.return_value.__exit__.call_count, 2)

    def test_failed_browser_is_replaced(self):
        failed, healthy = MagicMock(), MagicMock()
        failed.__enter__.return_value.page.goto.side_effect = ConnectionError('Chrome exited')
        page = healthy.__enter__.return_value.page
        page.wait.return_value = dict(passed=1, failed=0, lines=[])
        page.errors.return_value = []
        pages = ['a', 'b', 'c', 'd']
        with patch.object(run_tests, 'Browser', side_effect=[failed, healthy, healthy]):
            with contextlib.redirect_stdout(io.StringIO()):
                results = run_tests.run_pages(pages, run_tests.arguments(['--jobs', '2']))
        self.assertEqual(sum(r.status == 'PASS' for r in results), 3)
        self.assertEqual(failed.__exit__.call_count, 1)

    def test_stale_profile_locks(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(browser, 'POOL', Path(tmp)):
            for i in range(32):
                folder = Path(tmp) / f'p{i}'
                folder.mkdir()
                (folder / 'corecad.lock').write_text('99999999')
            with ThreadPoolExecutor(4) as pool:
                profiles = list(pool.map(lambda _: browser.claim_profile()[0], range(4)))
            self.assertEqual(len(set(profiles)), 4)

    def test_timing(self):
        results = [runner.Result(str(t), 'PASS', t) for t in (2, 1, 4, 6, 5, 3)]
        with patch.object(runner.time, 'monotonic', return_value=15.25), contextlib.redirect_stdout(io.StringIO()) as out:
            runner.summary(results, 8)
        self.assertIn('6/6 passed in 7.25 s', out.getvalue())
        slow = out.getvalue().split('Slowest:\n')[1].splitlines()
        self.assertEqual([line.split()[-1] for line in slow], list('65432'))


class Suites(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.tools = self.root / 'tools'
        self.tools.mkdir()
        for name in ('runner.py', 'run_e2e.py', 'browser.py'):
            shutil.copy(run_tests.ROOT / 'tools' / name, self.tools)
        for name in ('e2e.py', 'e2e_api.py', 'e2e_bridge.py'):
            (self.tools / name).write_text('import sys\nassert len(sys.argv) == 1\n')

    def command(self, *args):
        return [sys.executable, str(self.tools / 'run_e2e.py'), *args]

    def invoke(self, *args, code=0):
        proc = subprocess.run(self.command(*args), capture_output=True, text=True, timeout=12)
        self.assertEqual(proc.returncode, code, proc.stdout + proc.stderr)
        return proc.stdout

    def test_selection(self):
        self.assertEqual(self.invoke('--list', '--only', 'e2e_*.py', '--exclude', 'api'), 'e2e_bridge.py\n')
        self.assertEqual(self.invoke('tools/e2e_api.py', 'e2e', 'e2e_api.py', '--list'), 'e2e_api.py\ne2e.py\n')
        self.invoke('--only', 'unknown', code=2)
        self.invoke('unknown.py', code=2)
        self.assertIn('3/3 passed', self.invoke('--jobs', '2'))
        (self.tools / 'e2e_bridge.py').write_text("import sys\nassert sys.argv[1:] == ['--live']\n")
        self.assertIn('3/3 passed', self.invoke('--live'))

    def test_failure_does_not_skip_other_suites(self):
        (self.tools / 'e2e_api.py').write_text("import sys\nprint('diagnosis', file=sys.stderr)\nsys.exit(2)")
        text = self.invoke('--jobs', '2', code=1)
        self.assertIn('diagnosis', text)
        self.assertIn('2/3 passed', text)
        self.assertRegex(text, r'e2e_api.py +FAIL')
        self.assertRegex(text, r'e2e_bridge.py +PASS')

    def test_worker_loss(self):
        # Crash only the disposable worker, before it launches any children.
        driver = self.tools / 'crash.py'
        driver.write_text("""
import os
import run_e2e

def crash(path, args):
    os._exit(3)

run_e2e.execute = crash
if __name__ == '__main__':
    raise SystemExit(run_e2e.main(['e2e', 'e2e_api', '--jobs', '2']))
""")
        result = subprocess.run([sys.executable, str(driver)], capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn('0/2 passed', result.stdout)

    @unittest.skipUnless(hasattr(signal, 'SIGHUP'), 'POSIX signals')
    def test_nohup(self):
        script = """
import signal, runner
signal.signal(signal.SIGHUP, signal.SIG_IGN)
runner.prepare()
signal.raise_signal(signal.SIGHUP)
"""
        subprocess.run([sys.executable, '-c', script], cwd=self.tools, check=True, timeout=5)

    @unittest.skipUnless(sys.platform == 'linux', 'Linux subreaper')
    def test_cleanup_before_next_suite(self):
        (self.tools / 'e2e_api.py').write_text("""
from pathlib import Path
assert not Path('/proc', Path('pid').read_text()).exists()
""")
        (self.root / 'writer.py').write_text("""
import tempfile, time
from pathlib import Path
tmp = Path(tempfile.gettempdir())
Path('ready').touch()
while True:
    for i in range(50):
        (tmp / str(i)).touch()
    time.sleep(.001)
""")
        for timeout in (False, True):
            (self.tools / 'e2e.py').write_text("""
import subprocess, sys, time
from pathlib import Path
p = subprocess.Popen([sys.executable, 'writer.py'], start_new_session=True)
Path('pid').write_text(str(p.pid))
while not Path('ready').exists():
    time.sleep(.01)
print('started')
""" + ('time.sleep(20)' if timeout else ''))
            output = self.invoke('e2e', 'e2e_api', '--timeout', '1.5', code=int(timeout))
            self.assertRegex(output, r'e2e_api.py +PASS')
            if timeout:
                self.assertIn('TIMEOUT', output)
                self.assertIn('started', output)
            else:
                self.assertIn('2/2 passed', output)
            (self.root / 'ready').unlink()

    @unittest.skipUnless(sys.platform == 'linux', 'Linux process groups')
    def test_interrupts(self):
        (self.tools / 'e2e.py').write_text("""
import subprocess, sys, time
from pathlib import Path
p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(20)'])
Path('pid').write_text(str(p.pid))
time.sleep(20)
""")
        for sig in (signal.SIGINT, signal.SIGHUP, signal.SIGTERM):
            previous = signal.signal(signal.SIGINT, signal.SIG_IGN)
            try:
                child = subprocess.Popen(self.command('e2e', '--timeout', '6'), stdout=subprocess.PIPE,
                                         stderr=subprocess.STDOUT, text=True)
            finally:
                signal.signal(signal.SIGINT, previous)
            with child:
                file = self.root / 'pid'
                deadline = time.monotonic() + 5
                while not file.exists() and time.monotonic() < deadline:
                    time.sleep(.02)
                child.send_signal(sig)
                output, _ = child.communicate(timeout=10)
                self.assertEqual(child.returncode, 130, output)
                self.assertFalse(Path('/proc', file.read_text()).exists())
                file.unlink()


if __name__ == '__main__':
    unittest.main()
