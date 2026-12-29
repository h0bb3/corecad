"""Keyboard and WCAG 2.1 AA regression checks in Chromium. Optional argument: the site URL.

Tests the HTML controls of the modelling and drawing views. Canvas geometry, the
printed SVG and arbitrary content behind translucent panels need visual review.
"""

import json
import re
import sys
import tempfile
from pathlib import Path

import browser
from browser import ROOT, Browser

# Use Chrome's computed styles, including the resolved light-dark pairs. Composite
# translucent fills from the root down. A scroll shadow isn't the text background
# when the button is in view (the focus test checks the actual scrolled position).
CHECKS = r"""
(() => {
  const rgba = color => color.match(/[\d.]+/g).map(Number);
  const over = ([r,g,b,a=1], bg, opacity=1) => [r,g,b].map((c,i) => bg[i] + a*opacity*(c-bg[i]));
  function luminance(rgb) {
    const [r,g,b] = rgb.map(c => c/255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4);
    return .2126*r + .7152*g + .0722*b;
  }
  function contrast(a,b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
  }
  const label = e => e.id || e.dataset.action || e.dataset.modal || e.className || e.tagName;
  function background(el) {
    if (!el) return [255,255,255];
    return over(rgba(getComputedStyle(el).backgroundColor),background(el.parentElement));
  }
  function audit() {
    const issues = new Set(), ids = new Set();
    for (const e of document.querySelectorAll('[id]')) {
      if (ids.has(e.id)) issues.add('duplicate id '+e.id);
      ids.add(e.id);
    }
    for (const attr of ['aria-controls','aria-labelledby','aria-describedby'])
      for (const e of document.querySelectorAll('['+attr+']'))
        for (const key of e.getAttribute(attr).trim().split(/\s+/))
          if (!key || !ids.has(key)) issues.add(label(e)+' broken '+attr+' '+key);

    function scan(el,bg,opacity=1) {
      const s = getComputedStyle(el);
      if (s.display==='none' || s.visibility!=='visible' || el.inert || +s.opacity===0) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches &&
          [s.transitionDuration,s.animationDuration].some(ds => ds.split(',').some(t => parseFloat(t)>0)))
        issues.add(label(el)+' motion');
      if (el.matches('button, input:not([type=hidden]), select, textarea, a[href], [role=button]') &&
          el.closest('[aria-hidden=true]')) issues.add(label(el)+' hidden from assistive technology');
      if (el.matches(':disabled')) return;
      opacity *= +s.opacity;
      const fill = over(rgba(s.backgroundColor),bg,opacity);
      function check(kind,color,minimum,base=fill,alpha=opacity) {
        const ratio = contrast(over(rgba(color),base,alpha),base);
        if (ratio < minimum) issues.add(label(el)+' '+kind+' '+color+' on '+base.map(Math.round)+' '+ratio.toFixed(2)+' < '+minimum);
      }
      const field = el.matches('select,textarea,input:not([type=range],[type=checkbox],[type=radio],[type=hidden])');
      if (field || [...el.childNodes].some(n => n.nodeType===3 && n.textContent.trim())) {
        const large = parseFloat(s.fontSize) >= (+s.fontWeight>=700 ? 56/3 : 24);
        check('text',s.color,large ? 3 : 4.5);
      }
      if (el.matches(':placeholder-shown')) {
        const placeholder = getComputedStyle(el,'::placeholder');
        check('placeholder',placeholder.color,4.5,fill,opacity*placeholder.opacity);
      }
      if ((field && s.borderTopStyle !== 'none') || el.matches('.swatch, .input-unit'))
        check('edge',s.borderTopColor,3,bg);
      if (el.matches('input[type=range],input[type=checkbox]') && s.accentColor!=='auto')
        check('accent',s.accentColor,3,bg);
      if (el.querySelector(':scope > svg[aria-hidden=true]')) check('icon',s.color,3);
      if (!el.matches('select'))
        for (const child of el.children) if (child instanceof HTMLElement) scan(child,fill,opacity);
    }
    scan(document.documentElement,[255,255,255]);
    return [...issues];
  }
  function focus() {
    const e = document.activeElement, s = getComputedStyle(e);
    const out = label(e)+' ';
    if (!e.matches(':focus-visible') || s.outlineStyle==='none' || parseFloat(s.outlineWidth)<2)
      return out+'no visible focus ring';
    const base = background(parseFloat(s.outlineOffset)<0 ? e : e.parentElement);
    const ratio = contrast(over(rgba(s.outlineColor),base),base);
    if (!e.checkVisibility({opacityProperty:true,visibilityProperty:true}) || ratio<3) return out+'ring contrast '+ratio.toFixed(2);
    for (const r of e.getClientRects()) {
      const x = r.x+r.width/2, y = r.y+r.height/2;
      for (const [a,b] of [[r.left+2,y],[r.right-2,y],[x,r.top+2],[x,r.bottom-2]]) {
        const hit = document.elementFromPoint(a,b);
        if (!e.contains(hit)) return out+'clipped or covered at '+[a,b]+' by '+(hit && label(hit));
      }
    }
    return '';
  }
  window.a11y = {audit,focus};
})()
"""


def audit(p, state):
    issues = p.js('a11y.audit()')
    # Browser-computed accessible names include native labels, title fallbacks
    # and aria-labelledby. A symbol by itself is not a useful button name.
    nodes = p.call('Accessibility.getFullAXTree')['nodes']
    roles = {'button', 'combobox', 'textbox', 'spinbutton', 'slider', 'checkbox', 'radio', 'link', 'dialog'}
    controls = [n for n in nodes if not n['ignored'] and n['role']['value'] in roles]
    for node in controls:
        name = node.get('name', {}).get('value', '')
        if not re.search(r'\w', name):
            issues.append(f'{node["role"]["value"]} without a name ({name!r})')
    assert controls and not issues, (state, issues)


def focused(p, selector):
    assert p.js(f'document.activeElement.matches({json.dumps(selector)})'), (
        selector,
        p.js('document.activeElement.id || document.activeElement.className'),
    )
    issue = p.js('a11y.focus()')
    assert not issue, (selector, issue)


def focus(p, selector):
    p.js(f'document.querySelector({json.dumps(selector)}).focus()')
    focused(p, selector)


def walk(p, scope, cycle=False):
    """Check each stop in DOM order and both boundaries of a modal."""
    count = p.js(f"""(() => {{
      const box = document.querySelector({json.dumps(scope)});
      window.stops = [...box.querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
        .filter(e => e.tabIndex>=0 && e.checkVisibility() && !e.closest('[inert]') && !e.matches(':disabled'));
      return stops.length;
    }})()""")
    assert count, scope
    if cycle:
        focused(p, scope + ' *')
    p.js('stops[0].focus()')
    for index in range(count):
        if index:
            p.key('Tab')
        assert p.js(f'document.activeElement === stops[{index}]'), (scope, index)
        focused(p, scope + ' *')
    if cycle:
        for i, shift in [(0, 0), (count - 1, 8)]:
            p.key('Tab', modifiers=shift)
            assert p.js(f'document.activeElement === stops[{i}]'), (scope, 'wrap', shift)
            focused(p, scope + ' *')


def dialog(p, opener, title, shot):
    bom = title == 'Parts list / BOM'
    for key in ['Escape', 'Enter']:
        focus(p, opener)
        p.key('Enter')
        if bom:
            focus(p, '[data-modal=bom]')
            p.key('Enter')
        assert p.js("""document.querySelectorAll('[role=dialog][aria-modal=true]').length === 1 &&
            !!document.querySelector('.modal:is([aria-labelledby],[aria-label])')""")
        names = [
            n['name']['value']
            for n in p.call('Accessibility.getFullAXTree')['nodes']
            if n['role']['value'] == 'dialog'
        ]
        assert names == [title], names
        if key == 'Escape':
            walk(p, '.modal', cycle=True)
            audit(p, title)
            if bom:
                focus(p, '#bom-edit')
                p.key('Enter')
                focused(p, '#bom-edit[aria-pressed=true]')
                walk(p, '.modal', cycle=True)
                audit(p, 'BOM materials')
            if title != 'Connect an agent':
                shot('bom' if bom else opener.strip('#.'))
        else:
            focus(p, '[data-modal=cancel]' if title == 'Export' else '[data-modal=close]')
        p.key(key)
        assert p.js('!document.querySelector(".modal")'), title
        focused(p, opener)


def run(p, page, width, height, theme):
    mobile = width == 390
    print(width, theme, flush=True)
    p.call('Emulation.setDeviceMetricsOverride', width=width, height=height, deviceScaleFactor=1, mobile=mobile)
    p.call(
        'Emulation.setEmulatedMedia',
        features=[
            {'name': 'prefers-color-scheme', 'value': theme},
            {'name': 'prefers-reduced-motion', 'value': 'reduce'},
        ],
    )
    p.goto(page)
    p.wait('window.corecadReady && corecad.settled && corecad.build?.bodies.length===8', timeout=120)
    assert p.js('corecad.doc.meta.name') == 'Engine'
    p.js('document.fonts.ready.then(()=>true)')
    assert p.js("matchMedia('(prefers-reduced-motion: reduce)').matches")
    assert p.js(f"matchMedia('(prefers-color-scheme: {theme})').matches")
    assert p.js("getComputedStyle(document.documentElement).colorScheme.includes('" + theme + "')")
    p.js(CHECKS)

    def shot(name):
        p.screenshot(ROOT / '.scratch' / f'e2e_a11y_{width}_{theme}_{name}.png')

    def drawer(opened):
        assert p.js(
            '[document.querySelector("#tree-toggle").ariaExpanded,document.querySelector(".browser").inert]'
        ) == [str(opened).lower(), mobile and not opened]

    p.key('Tab')
    drawer(False)
    audit(p, 'engine')
    walk(p, '.appbar')
    walk(p, '.toolbar')
    p.key('Tab')
    focused(p, '#viewport canvas[tabindex]' if mobile else '.browser *')
    if p.js('!!document.querySelector(".cube-list:not([hidden])")'):
        focus(p, 'canvas[tabindex]')
        p.key('Tab')
        focused(p, '.cube-list')
        audit(p, 'View cube')
        shot('cube')
    walk(p, '.viewbar')
    walk(p, '#sectionbar')
    for name in ['projection', 'section', 'measure', 'xray']:
        selector = '#' + name
        focus(p, selector)
        button = f'document.getElementById("{name}")'
        before = p.js(f'{button}.ariaPressed')
        assert before == ('false' if name == 'xray' else 'true'), (name, before)
        for value in [str(before == 'false').lower(), before]:
            p.key('Enter')
            p.wait(f'{button}.ariaPressed === "{value}"', timeout=4)
            if name == 'section':
                assert p.js('document.getElementById("sectionbar").hidden') == (value == 'false')
            elif name == 'projection':
                assert p.js(f'{button}.ariaLabel.startsWith({button}.textContent.trim())')
                assert p.js('corecad.looking.camera.projection') == (
                    'orthographic' if value == 'true' else 'perspective'
                )
            else:
                assert p.js(f'{button}.classList.contains("on")') == (value == 'true')
            focused(p, selector)
    focus(p, '#section')
    p.wait('document.querySelector("#toast").hidden')
    shot('engine')
    for opener, title in [
        ('.export-button', 'Export'),
        ('.export-button', 'Parts list / BOM'),
        ('#metrics', 'Properties & mass'),
        ('#connect-button', 'Connect an agent'),
    ]:
        dialog(p, opener, title, shot)

    if mobile:
        focus(p, '#tree-toggle')
        p.key('Enter')
        drawer(True)
        audit(p, 'open drawer')
    focus(p, '[data-action=new-number]')
    p.key('Enter')
    focused(p, '#number-name-input')
    p.type('height')
    p.key('Tab')
    focused(p, '#number-input')
    p.type('42')
    audit(p, 'numbers')
    shot('numbers')
    p.key('Tab')
    focused(p, '#number-desc-input')
    p.key('Tab', modifiers=8)
    focused(p, '#number-input')
    p.key('Escape')
    focused(p, '[data-action=new-number]')
    focus(p, '.part-row')
    p.key('Enter')
    focused(p, '.part-row.selected')
    audit(p, 'selected part')
    p.key('Tab')
    focused(p, '[data-twist]')
    for state in ['false', 'true']:
        p.key('Enter')
        focused(p, f'[data-twist][aria-expanded={state}]')
    p.key('Tab')
    focused(p, '[data-part-colour]')
    p.key('Tab')
    focused(p, '[data-part-eye]')
    p.key('Enter')
    p.wait('corecad.settled')
    focused(p, '.hidden-part [data-part-eye]')
    audit(p, 'hidden part')
    p.key('Enter')
    p.wait('corecad.settled')
    if mobile:
        p.js('document.querySelector("#tree-toggle").click()')
        drawer(False)
        focused(p, '#tree-toggle')
        p.key('Enter')
        focus(p, '#metrics')
        p.key('Tab', modifiers=8)
        drawer(False)
        focused(p, '#viewport *')
    result = p.js("corecad.run('add_drawing',{part:corecad.doc.parts[0].id})")
    assert result['ok'], result.get('error')
    p.wait("!!document.querySelector('.sheet-paper svg')", timeout=60)
    audit(p, 'drawing')
    assert p.js('document.querySelector(".viewbar").inert && document.querySelector("canvas[tabindex]").inert')
    walk(p, '.sheet-bar')
    shot('drawing')
    for action in ('size', 'surface', 'datum', 'gdt'):
        tool = f'[data-action=sheet-{action}]'
        focus(p, tool)
        for state in ('true', 'false'):
            p.key('Enter')
            p.wait(f'document.activeElement.matches("{tool}[aria-pressed={state}]")', timeout=10)
            focused(p, tool)
    # A model tool can still open above the paper.
    focus(p, '.toolbar [data-action=sketch]')
    p.key('Enter')
    focus(p, '#panel [data-action=close-panel]')
    p.key('Enter')
    assert p.js('document.getElementById("panel").hidden && !document.getElementById("sheet").hidden')
    focus(p, '#sheet [data-action=sheet-close]')
    p.key('Escape')
    focused(p, 'canvas[tabindex]')
    assert not p.js('document.querySelector(".viewbar").inert')
    focus(p, '.toolbar [data-action=box]')
    p.key('Enter')
    p.wait('!document.getElementById("panel").hidden && corecad.settled')
    audit(p, 'box')
    p.key('Escape')
    p.wait('corecad.settled')
    if mobile:
        focus(p, '#tree-toggle')
        p.key('Enter')
    focus(p, '[data-feature]')
    p.key('Enter')
    focus(p, '[data-action=edit-feature]')
    p.key('Enter')
    p.wait('corecad.settled && !!document.querySelector("[data-cid]")')
    if mobile and p.js('document.querySelector(".browser").inert'):
        focus(p, '#tree-toggle')
        p.key('Enter')
    focus(p, '[data-cid]')
    p.key('Enter')
    focused(p, '[data-cid].selected')
    audit(p, 'sketch')
    for tool in ('line', 'select'):
        selector = f'#tools [data-action={tool}]'
        focus(p, selector)
        p.key('Enter')
        focused(p, selector + '[aria-pressed=true]')
    focus(p, '[data-action=discard-sketch]')
    p.key('Enter')
    p.wait('corecad.settled && !corecad.editing')
    assert p.js("corecad.run('new_document',{}).then(r=>r.ok)")
    p.wait('corecad.settled && !document.getElementById("welcome").hidden')
    audit(p, 'empty project')
    assert not any(k == 'exception' for k, _ in p.console), 'uncaught browser exception'
    print('PASS', width, theme, flush=True)


if __name__ == '__main__':
    url = sys.argv[1] if len(sys.argv) > 1 else 'index.html'
    for size in [(1440, 900), (390, 844)]:
        for theme in ['light', 'dark']:
            # Never reuse a project's autosave, theme or Connect address.
            with tempfile.TemporaryDirectory() as profile:
                browser.POOL = Path(profile)
                with Browser(size=size) as b:  # __exit__ closes Chrome and the server even on failure
                    run(b.page, url, *size, theme)
