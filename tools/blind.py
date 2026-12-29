"""A device for a blind round: a web page tried by hand by someone who sees nothing but its pictures (t1499).

The reviewer (a fresh agent that has not seen the code) gets an address, three things to do and this file's commands.
Each command answers with a screenshot, the visible words under the point that was touched, and whatever the browser
itself would show (an alert, a file chooser, a saved file). The reviewer must not read the source, the page's HTML or
this file: say so in the brief, and start it in a folder outside the repository (copy this file and browser.py there).

    python blind.py start phone  [URL]     a phone, 390 x 844, touch only (no mouse, no hover)
    python blind.py start desktop [URL]    a desktop, 1280 x 800, mouse and keyboard
    python blind.py NAME shot                    just look again
    python blind.py NAME tap X Y                 tap (phone) or click (desktop) a point
    python blind.py NAME double X Y              double tap / double click
    python blind.py NAME long X Y [SECONDS]      press and hold (default 0.8 s)
    python blind.py NAME drag X0 Y0 X1 Y1        drag a finger / the left mouse button
    python blind.py NAME rdrag X0 Y0 X1 Y1       desktop: drag with the right button
    python blind.py NAME pinch X Y FROM TO       phone: two fingers around X Y, FROM px apart to TO px apart
    python blind.py NAME wheel X Y DELTA         desktop: mouse wheel at a point (positive = down)
    python blind.py NAME hover X Y               desktop: rest the mouse on a point
    python blind.py NAME type TEXT               type into whatever has the focus
    python blind.py NAME key NAME [MODS]         Enter, Escape, Backspace, Delete, Tab, ArrowLeft ... or one character;
                                                 MODS: ctrl, shift, alt (desktop), e.g. key a ctrl
    python blind.py NAME wait SECONDS            wait and look
    python blind.py NAME downloads               the files the page has saved to the device so far
    python blind.py NAME back                    the browser's Back
    python blind.py NAME reload                  load the page again
    python blind.py stop NAME

X and Y are pixels in the screenshot last shown (a phone's are twice its CSS pixels). The address defaults to the
published page. Each start has a fresh profile, so the page opens as on a first visit, and stop removes it. The pictures of a new project
show that tab's private MCP address: keep them out of reports. Without a GPU for headless Chrome the default flags
draw WebGL in software; CHROME_FLAGS replaces them.
"""
import json, os, shutil, tempfile, signal, socket, subprocess, sys, time, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
# What it writes (profiles, screenshots, logs): beside the file where it was copied to for a reviewer, and never in
# the project. A browser's profile holds links out of its folder and the tab's private MCP address, and the relay's
# cloud refuses a checkout with such things in it (bridge: guardRoot). BLIND_DIR names another place.
WORK = Path(os.environ.get('BLIND_DIR') or (Path(tempfile.gettempdir()) / f'corecad-blind-{os.getuid() if hasattr(os, "getuid") else 0}' if (HERE.parent / 'index.html').exists() else HERE))
from browser import Page, Socket, chrome_path  # noqa: E402

DEVICES = {'phone': dict(size=(390, 844), scale=2, touch=True), 'desktop': dict(size=(1280, 800), scale=1, touch=False)}
UA_PHONE = ('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) '
            'Chrome/131.0.0.0 Mobile Safari/537.36')
UNDER = """(() => { const tips = %s; const e = document.elementFromPoint(%f, %f); if (!e) return 'nothing';
  const near = e.closest('button, a, input, select, textarea, label, summary, [role], [title], [aria-label]') || e;
  const say = (v) => (v || '').replace(/\\s+/g, ' ').trim().slice(0, 70);
  const bits = [near.tagName.toLowerCase()];
  const text = say(near.innerText || near.value), title = say(near.title);
  bits.push(text ? '"' + text + '"' : '(no text on it)');
  if (tips && title && title !== text) bits.push('tooltip "' + title + '"');
  if (near.disabled) bits.push('(disabled)');
  return bits.join(' '); })()"""


def serve(name, url):
    d = DEVICES[name.split('-')[0]]
    (w, h), scale, touch = d['size'], d['scale'], d['touch']
    run = WORK / 'run' / name
    shutil.rmtree(run, ignore_errors=True)
    profile, files, shots = run / 'profile', run / 'downloads', WORK / 'shots'
    for p in (profile, files, shots):
        p.mkdir(parents=True, exist_ok=True)
    for old in shots.glob(f'{name}-*.png'):
        old.unlink()
    chrome = subprocess.Popen(
        [chrome_path(), '--headless=new', '--remote-debugging-port=0', f'--user-data-dir={profile}',
         f'--window-size={w},{h}', '--hide-scrollbars', '--no-first-run', '--mute-audio', '--disable-extensions',
         '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
         *os.environ.get('CHROME_FLAGS', '--use-angle=swiftshader --enable-unsafe-swiftshader').split(), 'about:blank'],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    listener = None
    try:
        port_file, end, port = profile / 'DevToolsActivePort', time.time() + 30, None
        while port is None:
            try:
                port = int(port_file.read_text().split()[0])
            except (OSError, IndexError, ValueError):
                if time.time() > end:
                    raise TimeoutError('Chrome did not start')
                time.sleep(0.1)
        tab = next(t for t in json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json')) if t['type'] == 'page')
        p = Page(Socket(tab['webSocketDebuggerUrl']), 'http://127.0.0.1:9')
        p.call('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=scale, mobile=touch)
        if touch:
            p.call('Emulation.setTouchEmulationEnabled', enabled=True, maxTouchPoints=5)
            p.call('Emulation.setUserAgentOverride', userAgent=UA_PHONE, platform='Linux armv81')
        p.call('Browser.setDownloadBehavior', behavior='allow', downloadPath=str(files))
        said = []          # what the browser itself would show: alerts, confirms, file choosers
        events = p._event

        def event(m):
            method, q = m.get('method'), m.get('params', {})
            if method == 'Page.javascriptDialogOpening':
                said.append(f"the browser shows a {q.get('type')} box: \"{q.get('message', '')}\" (answered OK)")
                p.ws.send(json.dumps({'id': 10 ** 9 + len(said), 'method': 'Page.handleJavaScriptDialog', 'params': {'accept': True}}))
            elif method == 'Page.fileChooserOpened':
                said.append('the device opens its file chooser (you have no files to give it; it was closed)')
            events(m)
        p._event = event
        p.call('Page.setInterceptFileChooserDialog', enabled=True)
        p.goto(url, timeout=60)
        time.sleep(4)
        n = [0]

        def shot():
            n[0] += 1
            return p.screenshot(shots / f'{name}-{n[0]:04d}.png')

        def at(a, i=0):
            return float(a[i]) / scale, float(a[i + 1]) / scale

        def touchpoints(kind, pts):
            p.call('Input.dispatchTouchEvent', type=kind, touchPoints=[dict(x=x, y=y, id=i) for i, (x, y) in enumerate(pts)])

        def do(cmd, a):
            under, pause = None, 0.7
            if cmd in ('tap', 'double', 'long', 'hover', 'wheel', 'drag', 'rdrag', 'pinch'):
                x, y = at(a)
                under = p.js(UNDER % ('true' if cmd == 'hover' else 'false', x, y))
            if cmd == 'shot':
                pause = 0
            elif cmd == 'tap' or cmd == 'double':
                for i in range(2 if cmd == 'double' else 1):
                    if touch:
                        touchpoints('touchStart', [(x, y)]); time.sleep(0.05); touchpoints('touchEnd', [])
                    else:
                        p.move(x, y); p.down(count=i + 1); p.up(count=i + 1)
                    time.sleep(0.08)
            elif cmd == 'long':
                hold = float(a[2]) if len(a) > 2 else 0.8
                if touch:
                    touchpoints('touchStart', [(x, y)]); time.sleep(hold); touchpoints('touchEnd', [])
                else:
                    p.move(x, y); p.down(); time.sleep(hold); p.up()
            elif cmd in ('drag', 'rdrag'):
                x1, y1 = at(a, 2)
                if touch:
                    touchpoints('touchStart', [(x, y)])
                    for i in range(1, 17):
                        touchpoints('touchMove', [(x + (x1 - x) * i / 16, y + (y1 - y) * i / 16)]); time.sleep(0.02)
                    touchpoints('touchEnd', [])
                else:
                    p.drag(x, y, x1, y1, steps=16, button='right' if cmd == 'rdrag' else 'left')
            elif cmd == 'pinch':
                if not touch:
                    return {'error': 'a desktop has no fingers: use wheel'}
                d0, d1 = float(a[2]) / scale / 2, float(a[3]) / scale / 2
                touchpoints('touchStart', [(x - d0, y), (x + d0, y)])
                for i in range(1, 17):
                    dd = d0 + (d1 - d0) * i / 16
                    touchpoints('touchMove', [(x - dd, y), (x + dd, y)]); time.sleep(0.02)
                touchpoints('touchEnd', [])
            elif cmd == 'wheel':
                if touch:
                    return {'error': 'a phone has no mouse wheel: drag or pinch'}
                p.wheel(x, y, float(a[2]))
            elif cmd == 'hover':
                if touch:
                    return {'error': 'a phone has no mouse to rest on things'}
                p.move(x, y, steps=4); pause = 1.2
            elif cmd == 'type':
                p.type(' '.join(a))
            elif cmd == 'key':
                mods = sum({'alt': 1, 'ctrl': 2, 'meta': 4, 'shift': 8}[m] for m in a[1:])
                p.key(a[0], mods)
            elif cmd == 'wait':
                pause = float(a[0])
            elif cmd == 'back':
                p.js('history.back()')
            elif cmd == 'reload':
                p.call('Page.reload'); pause = 5
            elif cmd == 'downloads':
                return {'downloads': [f'{f.name} ({f.stat().st_size} bytes)' for f in sorted(files.iterdir())] or ['none yet'], 'shot': shot()}
            else:
                return {'error': f'no such command: {cmd}'}
            time.sleep(pause)
            p.pump()
            out = {'shot': shot()}
            if under:
                out['under the point'] = under
            if said:
                out['the browser says'] = said[:]
                said.clear()
            got = [f.name for f in files.iterdir() if not f.name.endswith('.crdownload')]
            new = [f for f in got if f not in seen]
            if new:
                seen.update(new)
                out['saved to the device'] = new
            return out

        seen = set()
        listener = socket.socket()
        listener.bind(('127.0.0.1', 0))
        listener.listen(4)
        (run / 'port').write_text(str(listener.getsockname()[1]))
        (run / 'pid').write_text(str(os.getpid()))
        shot()
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        while True:
            c, _ = listener.accept()
            with c:
                try:
                    data = b''
                    while not data.endswith(b'\n'):
                        chunk = c.recv(65536)
                        if not chunk:
                            break
                        data += chunk
                    words = json.loads(data)
                    try:
                        out = do(words[0], words[1:])
                    except Exception as e:      # tell the hand, keep the device
                        out = {'error': f'{type(e).__name__}: {e}'}
                    c.sendall((json.dumps(out) + '\n').encode())
                except OSError:
                    pass
    finally:
        if listener:
            listener.close()
        chrome.terminate()
        try:
            chrome.wait(10)
        except subprocess.TimeoutExpired:
            chrome.kill()


def ask(name, words):
    port = int((WORK / 'run' / name / 'port').read_text())
    with socket.create_connection(('127.0.0.1', port), timeout=120) as s:
        s.sendall((json.dumps(words) + '\n').encode())
        data = b''
        while not data.endswith(b'\n'):
            chunk = s.recv(65536)
            if not chunk:
                break
            data += chunk
    return json.loads(data)


def main():
    a = sys.argv[1:]
    if not a or a[0] in ('-h', '--help', 'help'):
        print(__doc__)
    elif a[0] == '_serve':
        serve(a[1], a[2])
    elif a[0] == 'start':
        name, url = a[1], a[2] if len(a) > 2 else 'https://corecad.vibedit.app/'
        if name.split('-')[0] not in DEVICES:
            sys.exit('start phone or start desktop')
        stop(name)
        WORK.mkdir(parents=True, exist_ok=True)
        log = open(WORK / f'{name}.log', 'w')
        subprocess.Popen([sys.executable, str(HERE / 'blind.py'), '_serve', name, url], stdout=log, stderr=log, start_new_session=True)
        port, end = WORK / 'run' / name / 'port', time.time() + 90
        time.sleep(1)
        while not port.exists():
            if time.time() > end:
                sys.exit(f'the device did not start: see {name}.log')
            time.sleep(0.3)
        w, h = DEVICES[name.split('-')[0]]['size']
        s = DEVICES[name.split('-')[0]]['scale']
        print(f'{name} is on, showing {url}. Screenshots are {w * s} x {h * s} pixels.')
        print(json.dumps(ask(name, ['shot']), indent=1))
    elif a[0] == 'stop':
        stop(a[1])
    else:
        print(json.dumps(ask(a[0], a[1:]), indent=1, ensure_ascii=False))


def ours(pid, name):
    """Whether the process is this file serving that device: a number kept from a run that died may be another program's now."""
    try:
        words = [w.decode(errors='replace') for w in Path(f'/proc/{pid}/cmdline').read_bytes().split(b'\0')]
    except OSError:
        try:
            words = subprocess.run(['ps', '-p', str(pid), '-o', 'command='], capture_output=True, text=True, timeout=5).stdout.split()
        except (OSError, subprocess.SubprocessError):
            return False
    try:
        this = any(w.endswith('.py') and Path(w).resolve() == Path(__file__).resolve() for w in words)
    except OSError:
        this = False
    return this and '_serve' in words and name in words


def stop(name):
    pid = WORK / 'run' / name / 'pid'
    try:
        number = int(pid.read_text())
        if ours(number, name):
            os.kill(number, signal.SIGTERM)
            time.sleep(1)
    except (OSError, ValueError):
        pass
    for f in (pid, WORK / 'run' / name / 'port'):
        f.unlink(missing_ok=True)
    # the profile goes with the device: what was saved from the page (run/NAME/downloads) stays for the reviewer
    shutil.rmtree(WORK / 'run' / name / 'profile', ignore_errors=True)


if __name__ == '__main__':
    main()
