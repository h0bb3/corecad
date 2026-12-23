"""Gives each colour of the style sheets its dark pair: #e2ebe7 becomes light-dark(#e2ebe7, #2d3532).

    python tools/pair_colours.py              pair what stands alone in style.css, view.html, signed-in.html and move.html
    python tools/pair_colours.py --check      exit 1 when a colour there stands alone
    python tools/pair_colours.py "#e2ebe7"    print the dark pair of a colour, for a colour that is drawn by script

The light colour is kept as it is, so the light page does not change. The dark one keeps the hue and
has the lightness turned over: paper becomes near black, ink near white, and what lies between keeps its
distance to the paper. A shadow stays a shadow, and is made stronger. A pair that is already there is left
alone, so a dark colour that was chosen by hand stays.
"""
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGES = ['style.css', 'view.html', 'signed-in.html', 'move.html']

COLOUR = re.compile(r'#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|(?<![-\w])(?:white|black)(?![-\w])')
SHADOWS = ('box-shadow', 'text-shadow', 'filter')
TEAL = math.radians(195)  # the hue of the page's greys, for a grey that has none
# what is kept out of the search: comments, pairs that are there, addresses
MASKED = re.compile(r'/\*.*?\*/|light-dark\([^()]*\)|url\([^()]*\)|var\([^()]*\)', re.S)


def parse(text):
    """'#rgb', '#rrggbbaa', 'white' ... -> (r, g, b, alpha), each 0 to 1."""
    if text in ('white', 'black'):
        v = 1.0 if text == 'white' else 0.0
        return v, v, v, 1.0
    h = text[1:]
    if len(h) in (3, 4):
        h = ''.join(c * 2 for c in h)
    n = [int(h[i : i + 2], 16) / 255 for i in range(0, len(h), 2)]
    return n[0], n[1], n[2], (n[3] if len(n) == 4 else 1.0)


def to_oklch(r, g, b):
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (r, g, b)]
    l = 0.4122214708 * lin[0] + 0.5363325363 * lin[1] + 0.0514459929 * lin[2]
    m = 0.2119034982 * lin[0] + 0.6806995451 * lin[1] + 0.1073969566 * lin[2]
    s = 0.0883024619 * lin[0] + 0.2817188376 * lin[1] + 0.6299787005 * lin[2]
    l, m, s = (math.copysign(abs(v) ** (1 / 3), v) for v in (l, m, s))
    L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
    a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    b2 = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    return L, math.hypot(a, b2), math.atan2(b2, a)


def from_oklch(L, C, h):
    a, b = C * math.cos(h), C * math.sin(h)
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    lin = (
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    )
    return [12.92 * c if c <= 0.0031308 else 1.055 * abs(c) ** (1 / 2.4) * (1 if c > 0 else -1) - 0.055 for c in lin]


def hexa(rgb, alpha=1.0):
    out = '#' + ''.join(f'{round(min(1, max(0, c)) * 255):02x}' for c in rgb)
    return out if alpha >= 0.999 else out + f'{round(alpha * 255):02x}'


def dark_of(text, shadow=False):
    """The dark pair of a colour. `shadow`: it stands in a shadow, where a dark see-through colour stays dark."""
    r, g, b, alpha = parse(text)
    L, C, h = to_oklch(r, g, b)
    if shadow and alpha < 1 and C < 0.06 and L < 0.5:
        return hexa((0, 0, 0), min(0.6, 0.12 + 1.9 * alpha))
    away = 1 - L  # how far from the paper
    L2 = 0.23 + 1.1 * away if away <= 0.55 else 0.835 + (away - 0.55) * 0.267
    if C >= 0.1:
        L2 = max(L2, 0.7)  # a colour that signals stays bright
    elif L2 < 0.5:
        C, h = C + 0.008, (h if C >= 0.004 else TEAL)  # the dark greys carry a little of the page's teal
    if alpha < 1 and C >= 0.06:
        alpha = min(0.9, alpha * 1.6)  # a wash of colour shows less on dark
    while C > 0 and not all(-0.0005 <= c <= 1.0005 for c in from_oklch(L2, C, h)):
        C -= 0.002  # more colour than a screen has at this lightness
    return hexa(from_oklch(L2, max(C, 0), h), alpha)


def pair_block(block):
    """The declarations of one rule, with each colour that stands alone made a pair. @returns (text, how many)"""
    count = 0
    out = []
    for decl in re.split(r'(;)', block):
        name, colon, value = decl.partition(':')
        if not colon:
            out.append(decl)
            continue
        shadow = name.strip() in SHADOWS
        kept = []

        def hold(m):
            kept.append(m.group(0))
            return f'\x00{len(kept) - 1}\x00'

        def pair(m):
            nonlocal count
            count += 1
            light = m.group(0)
            return f'light-dark({light}, {dark_of(light, shadow)})'

        value = COLOUR.sub(pair, MASKED.sub(hold, value))
        out.append(name + colon + re.sub(r'\x00(\d+)\x00', lambda m: kept[int(m.group(1))], value))
    return ''.join(out), count


def pair_css(css):
    count = 0
    kept = []

    def hold(m):
        kept.append(m.group(0))
        return f'\x01{len(kept) - 1}\x01'

    def block(m):
        nonlocal count
        text, n = pair_block(m.group(1))
        count += n
        return '{' + text + '}'

    css = re.sub(r'\{([^{}]*)\}', block, re.sub(r'/\*.*?\*/', hold, css, flags=re.S))
    return re.sub(r'\x01(\d+)\x01', lambda m: kept[int(m.group(1))], css), count


def pair_page(text, name):
    if not name.endswith('.html'):
        return pair_css(text)
    count = 0

    def style(m):
        nonlocal count
        css, n = pair_css(m.group(2))
        count += n
        return m.group(1) + css + m.group(3)

    return re.sub(r'(<style[^>]*>)(.*?)(</style>)', style, text, flags=re.S), count


def alone(write=False):
    """How many colours stand alone, by page (only the pages that have any). `write`: pair them."""
    found = {}
    for name in PAGES:
        path = ROOT / name
        after, n = pair_page(path.read_text(encoding='utf-8'), name)
        if n:
            found[name] = n
            if write:
                path.write_text(after, encoding='utf-8', newline='\n')
    return found


def main():
    args = sys.argv[1:]
    if args and args[0] != '--check':
        for a in args:
            print(a, '->', dark_of(a))
        return
    found = alone(write=not args)
    for name, n in found.items():
        print(f'{name}: {n} colour{"s" if n > 1 else ""} {"without a dark pair" if args else "paired"}')
    if args and found:
        raise SystemExit('Run python tools/pair_colours.py, look at the dark page, and adjust the dark colours by hand where needed.')
    if not found:
        print('Every colour has its pair.')


if __name__ == '__main__':
    main()
