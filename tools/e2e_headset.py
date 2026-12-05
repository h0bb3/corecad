"""The model in a headset, on the page itself (src/view/xr.js): the plate under the model with the switches of
the view's bar and the help, the joints' handles in the room, and the hand that cuts.

Run with: python tools/e2e_headset.py. A headless browser has no headset. test/headset-standin.js is one that
is not there: enough of WebXR for three.js to hold a session and to draw it, with one eye, to the page's own
canvas. This test puts it into the page before the page's own scripts, and plays the head and the hands. The
page opens with its example (the engine: three joints), as a visitor's does.

It is not a headset: what a real one shows, and how well a hand hits a switch there, this test cannot say.
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from browser import Browser, ROOT  # noqa: E402

KEY = 'corecad.autosave.v1'
HELP = 'corecad.xr.help'                        # where a browser keeps that the help was put away
STANDIN = (ROOT / 'test' / 'headset-standin.js').read_text(encoding='utf-8')
RIGHT = [0.22, 1.3, -0.02]                      # where the hand that points is, in the room (metres)
LEFT = ([-0.3, 1.0, 0], [-0.3, 0, -0.2])        # the other one hangs, pointing at the floor


class Headset:
    """The headset that is not there, on a page. `room`: the JavaScript of { switches, handles } on that page."""

    def __init__(self, page, room, hand=RIGHT):
        self.p, self.room, self.hand = page, room, hand         # hand: where the hand that points is

    @staticmethod
    def wear(page):
        """Before the page is opened: its browser has a headset."""
        page.call('Page.addScriptToEvaluateOnNewDocument', source=STANDIN)

    def start(self):
        """After the session began: both hands are there."""
        self.p.js(f'headset.hand(0, {json.dumps(LEFT[0])}, {json.dumps(LEFT[1])})')
        self.point([0, 1.3, -0.45])

    def frames(self, n=3, ms=20):
        self.p.js(f'headset.frame({ms}, {n})')

    def point(self, to):
        """The right hand points at a place of the room."""
        self.p.js(f'headset.hand(1, {json.dumps(self.hand)}, {json.dumps(to)})')
        self.frames()

    def trigger(self, down):
        self.p.js(f'headset.trigger(1, {json.dumps(down)})')
        self.frames()

    def switch(self, name):
        """How a switch of the plate stands: { id, on, at }."""
        found = [s for s in self.p.js(self.room)['switches'] if s['id'] == name]
        assert found, f'no switch {name} on the plate: {self.p.js(self.room)["switches"]}'
        return found[0]

    def press(self, name):
        """Points at a switch of the plate and sets it with the trigger."""
        at = self.switch(name)['at']
        for _ in range(60):
            # The plate goes with the model, gently, and a hand follows it by eye. Here time only passes with the
            # frames that are played: the hand waits until the plate stands.
            self.point(at)
            now = self.switch(name)['at']
            if max(abs(a - b) for a, b in zip(at, now)) < 1e-4:
                break
            at = now
        self.trigger(True)
        self.trigger(False)

    def close(self):
        """Points at the × of the help and pulls the trigger."""
        at = self.p.js(self.room)['close']
        assert at, 'the help is not on the plate: it has no ×'
        for _ in range(60):
            self.point(at)
            now = self.p.js(self.room)['close']
            if max(abs(a - b) for a, b in zip(at, now)) < 1e-4:
                break
            at = now
        self.trigger(True)
        self.trigger(False)

    def handle(self, part):
        found = [h for h in self.p.js(self.room)['handles'] if h['part'] == part]
        assert found, f'no handle for {part}: {self.p.js(self.room)["handles"]}'
        return found[0]

    def pull(self, part):
        """Takes hold of a joint's handle and takes it a quarter turn round, or 10 mm along; lets go."""
        h = self.handle(part)
        self.point(h['at'])
        self.trigger(True)
        self.point(h['ahead'])
        self.frames(4)
        self.trigger(False)


def run(p):
    def step(text):
        print('PASS ' + text)

    def call(command, /, **args):
        r = p.js(f'corecad.run({json.dumps(command)}, {json.dumps(args)})')
        assert r['ok'], f'{command}{args}: {r.get("error")}'
        return r['result']

    def on(name):
        return p.js(f'document.getElementById({json.dumps(name)}).classList.contains("on")')

    def joint(part):
        return p.js(f'corecad.doc.parts.find(x => x.id === {json.dumps(part)}).joint.value')

    Headset.wear(p)
    p.goto('index.html?headset=1')
    p.wait('window.corecadReady && window.corecad && !corecad.busy', timeout=120)
    p.js(f'localStorage.removeItem("{KEY}"); localStorage.removeItem("{HELP}")')
    p.goto('index.html?headset=2')
    p.wait('location.search.includes("headset=2") && window.corecadReady && window.corecad && !corecad.busy && corecad.build && corecad.build.bodies.length === 8', timeout=120)
    p.wait('document.querySelector("#save-state").textContent.trim() === "An example"')
    h = Headset(p, 'corecad.headset')

    # ---- the headset: the button is offered, and the model stands in the room with the plate under it
    p.wait('!document.getElementById("xr").hidden')
    assert not p.js('corecad.headset.on') and p.js('corecad.headset.switches') == []
    p.click('#xr')
    p.wait('corecad.headset.on && document.getElementById("xr").classList.contains("active")', timeout=20)
    h.start()
    room = p.js('corecad.headset')
    assert room['scale'] == '1 : 1', room['scale']
    assert [s['id'] for s in room['switches']] == ['dimensions', 'measure', 'section', 'xray', 'joints', 'help'], room['switches']
    assert all(s['on'] is on(s['id']) for s in room['switches'] if s['id'] != 'help') and h.switch('section')['on'], 'as the bar: the example is cut open, and the plate says so'
    plate = [s['at'] for s in room['switches']]
    assert all(1.0 < a[1] < 1.3 and -0.45 < a[2] < -0.2 for a in plate), f'under the model, towards the head: {plate}'
    assert all(a[0] < b[0] for a, b in zip(plate, plate[1:])), 'in the order of the bar, from the left'
    assert room['handles'] == [], 'no part is chosen and Joints is not on: no handles'
    p.js('headset.zoom(24)')
    h.frames()
    p.screenshot(ROOT / '.scratch' / 'e2e_headset.png')
    step('Headset is offered where there is one; in it the model stands in front, with the bar\'s switches on a plate under it')

    # ---- the help: on the plate until it is put away, and the browser remembers that it was
    assert h.switch('help')['on'] and room['help'] == ['Trigger', 'Grip', 'Grip + trigger', 'Stick', 'A or X', 'B or Y', 'The plate', 'A joint'], room['help']
    stood = h.switch('joints')['at']
    h.press('help')
    assert not h.switch('help')['on'] and p.js('corecad.headset.help') == [] and p.js(f'localStorage.getItem("{HELP}")') == 'off'
    assert max(abs(a - b) for a, b in zip(stood, h.switch('joints')['at'])) < 1e-6, 'the switches stay where they are'
    h.press('help')
    assert h.switch('help')['on'] and len(p.js('corecad.headset.help')) == 8 and p.js(f'localStorage.getItem("{HELP}")') == 'on'
    h.close()                                       # the × in the list's corner
    assert not h.switch('help')['on'] and p.js('corecad.headset.help') == [] and p.js('corecad.headset.close') is None
    assert p.js(f'localStorage.getItem("{HELP}")') == 'off'
    h.press('help')
    assert h.switch('help')['on'] and p.js('corecad.headset.close')
    step('the plate lists what the hands do; the list\'s × puts it away, ? brings it back (and puts it away too), and the browser remembers')

    # ---- Joints, set on the plate: the handles of every joint stand in the room
    h.press('joints')
    assert on('joints') and h.switch('joints')['on'], 'Joints, as by its button in the bar'
    handles = p.js('corecad.headset.handles')
    assert sorted((x['part'], x['type']) for x in handles) == [('o5', 'revolute'), ('o7', 'slider'), ('o8', 'revolute')], handles
    assert abs(h.handle('o5')['value'] - 50) < 1e-9
    h.point(h.handle('o5')['at'])
    p.screenshot(ROOT / '.scratch' / 'e2e_headset_joints.png')
    step('Joints on the plate is the bar\'s Joints: a ring or an arrow for each joint of the engine')

    # ---- a ring, taken hold of with the trigger: the crank goes round with the hand, and the loop of joints with it
    piston = joint('o7')
    h.pull('o5')
    p.wait('!corecad.busy && corecad.doc.parts.find(x => x.id === "o5").joint.value === 140', timeout=30)
    h.frames()
    assert abs(h.handle('o5')['value'] - 140) < 1e-9, 'the handle says where the crank is'
    assert abs(joint('o7') - piston) > 5, 'the rod and the piston went with it'
    assert p.js('document.querySelector("#save-state").textContent.trim()') != 'An example', 'changed: it is the project of the person now'
    p.screenshot(ROOT / '.scratch' / 'e2e_headset_turned.png')
    # an arrow: the piston, 10 mm along its axis, and the crank follows
    piston = joint('o7')
    h.pull('o7')
    p.wait(f'!corecad.busy && Math.abs(corecad.doc.parts.find(x => x.id === "o7").joint.value - {piston + 10}) < 0.051', timeout=30)
    assert abs(joint('o5') - 140) > 5, 'the crank went with the piston'
    assert call('undo')['undone'].startswith('Slide Piston to '), 'one step'
    assert call('undo')['undone'] == 'Turn Crankshaft to 140°', 'and one'
    assert joint('o5') == 50
    step('a ring taken hold of with the trigger turns the crank a quarter turn with the hand, an arrow moves the piston 10 mm: one undo step each')

    # ---- A held: the hand is the knife. Its palm chooses the plane, where it is the depth, and it says both
    h.frames()
    p.js('headset.hand(1, [0.03, 1.3, -0.3], [0.03, 1.3, -1])')      # pointing away, upright: the palm faces sideways
    p.js('headset.button(1, 4, true)')
    h.frames(20)
    cut = p.js('corecad.looking.section')
    assert cut['plane'] == 'YZ' and p.js('corecad.headset.says[1]') == f'YZ  x = {cut["at"]} mm', (cut, p.js('corecad.headset.says'))
    p.js('headset.hand(1, [0.05, 1.3, -0.3], [0.05, 1.3, -1])')      # 20 mm to the side: the cut goes with it
    h.frames(6)
    assert p.js('corecad.looking.section.at') == cut['at'] + 20 and p.js('corecad.headset.says[1]') == f'YZ  x = {cut["at"] + 20} mm'
    p.screenshot(ROOT / '.scratch' / 'e2e_headset_cut.png')
    p.js('headset.button(1, 4, false)')
    h.frames()
    assert p.js('corecad.headset.says[1]') == '' and p.js('corecad.looking.section.at') == cut['at'] + 20, 'let go: the cut stays, and nothing is said'
    assert h.switch('section')['on']
    step('A held cuts the model along the hand: the palm chooses the plane, the hand\'s place the depth, and both are said at the hand')

    # ---- the other switches are the bar's own: see-through, the cut, the numbers
    h.frames()
    h.press('xray')
    assert p.js('corecad.looking.xray') is True and on('xray') and h.switch('xray')['on']
    p.js('headset.button(1, 5, true)')      # B does the same, and the plate follows
    h.frames()
    p.js('headset.button(1, 5, false)')
    h.frames()
    assert p.js('corecad.looking.xray') is False and not h.switch('xray')['on']
    h.press('section')
    assert p.js('corecad.looking.section') is None and not h.switch('section')['on'], 'whole again'
    h.press('section')
    cut = p.js('corecad.looking.section')
    assert cut and cut['plane'] == 'XZ' and cut['flip'] is True and isinstance(cut['at'], (int, float)), f'cut through its middle, square to the way it is looked at: {cut}'
    assert h.switch('section')['on']
    for name in ('dimensions', 'measure'):
        was = on(name)
        h.press(name)
        assert on(name) is (not was) and h.switch(name)['on'] is (not was), name
        if name == 'dimensions':
            p.screenshot(ROOT / '.scratch' / 'e2e_headset_numbers.png')
        h.press(name)
        assert on(name) is was, name
    step('X-ray, Section, Dimensions and Measure on the plate are the bar\'s; B and the plate agree')

    # ---- the plate says how big the model stands; the headset taken off: the page is as it was, with Joints still on
    p.js('headset.hand(1, [0.22, 1.3, -0.02], [0.22, 1.3, -1])')
    p.js('headset.stick(1, -1)')
    h.frames(10, 50)
    p.js('headset.stick(1, 0)')
    h.frames(10, 50)
    assert p.js('corecad.headset.scale') != '1 : 1', p.js('corecad.headset.scale')
    p.js('headset.end()')
    p.wait('!corecad.headset.on && !document.getElementById("xr").classList.contains("active")')
    assert on('joints') and len(p.js('corecad.jointHandles')) == 3, 'the screen has its own handles again'
    p.screenshot(ROOT / '.scratch' / 'e2e_headset_after.png')
    step('the headset taken off: the page shows the model as before, with what was set on the plate')

    p.click('#joints')
    p.js(f'localStorage.removeItem("{KEY}"); localStorage.removeItem("{HELP}")')
    errors = [e for e in p.errors() if 'favicon' not in e]
    assert not errors, errors
    print('ALL HEADSET CHECKS PASSED')


if __name__ == '__main__':
    with Browser(size=(1400, 900)) as b:
        try:
            run(b.page)
        except Exception as e:
            b.page.screenshot(ROOT / '.scratch' / 'e2e_headset_failure.png')
            import traceback
            where = traceback.extract_tb(e.__traceback__)[-1]
            print(f'FAILED at line {where.lineno}: {type(e).__name__}: {e}')
            for k, t in b.page.console[-12:]:
                print(f'   [{k}] {t}')
            sys.exit(1)
