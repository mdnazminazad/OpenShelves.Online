"""
Generates OpenShelves's poster-style book covers as SVG files in public/covers/.
Original artwork: bold editorial layouts in a red / black / cream / blue palette.
Run:  python scripts/make-covers.py
"""
import os
import random

OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'covers')
os.makedirs(OUT, exist_ok=True)

W, H = 600, 800
SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif"
SERIF = "Georgia, 'Times New Roman', serif"

RED = '#d6241c'
DEEP_RED = '#9e1410'
BLACK = '#111111'
CREAM = '#efe8dc'
PAPER = '#f6f3ee'
BLUE = '#1f5cff'
SKY = '#3a8dde'
ORANGE = '#ff5a1f'
GREY = '#c9c5bd'


def esc(s):
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def text_lines(lines, x, y, size, color, family=SANS, weight=800, lh=0.98, anchor='start', ls=-0.03):
    out = []
    for i, ln in enumerate(lines):
        out.append(
            f'<text x="{x}" y="{y + i * size * lh:.1f}" font-family="{family}" font-weight="{weight}" '
            f'font-size="{size}" fill="{color}" text-anchor="{anchor}" letter-spacing="{ls}em">{esc(ln)}</text>'
        )
    return '\n'.join(out)


def small(x, y, s, color, anchor='start', size=15, weight=600):
    return (f'<text x="{x}" y="{y}" font-family="{SANS}" font-weight="{weight}" font-size="{size}" fill="{color}" '
            f'text-anchor="{anchor}" letter-spacing="0.02em">{esc(s)}</text>')


def meta_column(x, y, color, items):
    return '\n'.join(small(x, y + i * 19, it, color, size=12, weight=500) for i, it in enumerate(items))


def frame(body, bg):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" overflow="hidden">'
            f'<defs><clipPath id="c"><rect width="{W}" height="{H}"/></clipPath></defs>'
            f'<g clip-path="url(#c)"><rect width="{W}" height="{H}" fill="{bg}"/>{body}</g></svg>')


# ---------------------------------------------------------------- layouts
def swiss(title, author, seed):
    """cream paper, stacked black title, tall red block, small meta column"""
    r = random.Random(seed)
    bx = r.choice([300, 330, 360])
    body = [
        f'<rect x="{bx}" y="330" width="{W - bx - 40}" height="430" fill="{RED}"/>',
        f'<rect x="{bx + 40}" y="420" width="90" height="300" fill="{BLACK}" opacity="0.92"/>',
        text_lines(title, 40, 112, 74, BLACK),
        meta_column(40, 560, BLACK, ['A OpenShelves', 'hardcover', 'edition', '', author.upper()]),
        small(40, 770, 'OPENSHELVES', BLACK, size=13, weight=800),
    ]
    return frame('\n'.join(body), CREAM)


def signal(title, author, seed):
    """black field, fan of red light rays, serif title"""
    r = random.Random(seed)
    ox, oy = r.choice([(560, 40), (40, 60), (300, 0)])
    rays = []
    for i in range(26):
        ang = r.uniform(0, 1)
        tx = r.randint(-200, 800)
        ty = r.randint(500, 1000)
        op = r.uniform(0.15, 0.85)
        w = r.uniform(0.6, 2.6)
        rays.append(f'<line x1="{ox}" y1="{oy}" x2="{tx}" y2="{ty}" stroke="{ORANGE if ang > 0.6 else RED}" stroke-width="{w:.1f}" opacity="{op:.2f}"/>')
    body = [
        '<defs><radialGradient id="g" cx="50%" cy="90%" r="70%"><stop offset="0" stop-color="#5a0b08"/><stop offset="1" stop-color="#0a0a0a"/></radialGradient></defs>',
        f'<rect width="{W}" height="{H}" fill="url(#g)"/>',
        *rays,
        text_lines(title, 44, 700 - (len(title) - 1) * 67, 66, '#f4efe6', family=SERIF, weight=400, lh=1.02, ls=-0.01),
        small(44, 760, author.upper(), '#f4efe6', size=13),
        small(556, 760, 'OPENSHELVES', '#f4efe6', anchor='end', size=13, weight=800),
    ]
    return frame('\n'.join(body), BLACK)


def sphere(title, author, seed):
    """red studio, chrome sphere and dark stone, title on top"""
    body = [
        '<defs>'
        '<radialGradient id="s" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset="0.25" stop-color="#d9d9d9"/>'
        '<stop offset="0.55" stop-color="#6c6c6c"/><stop offset="0.8" stop-color="#2a2a2a"/><stop offset="1" stop-color="#8c1a14"/></radialGradient>'
        '<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c41f17"/><stop offset="1" stop-color="#7e0f0b"/></linearGradient>'
        '</defs>',
        f'<rect width="{W}" height="{H}" fill="{RED}"/>',
        f'<rect y="520" width="{W}" height="280" fill="url(#f)"/>',
        '<ellipse cx="250" cy="640" rx="120" ry="18" fill="#000" opacity="0.35"/>',
        '<circle cx="250" cy="560" r="95" fill="url(#s)"/>',
        '<path d="M380 640 q20 -70 80 -78 q70 -6 84 52 q10 40 -30 52 q-60 14 -134 -26z" fill="#1b1b1b"/>',
        text_lines(title, 40, 104, 62, '#fff5f0'),
        small(40, 770, author.upper(), '#fff5f0', size=13),
        small(560, 770, 'OPENSHELVES', '#fff5f0', anchor='end', size=13, weight=800),
    ]
    return frame('\n'.join(body), RED)


def arch(title, author, seed):
    """sky blue, white architectural arch and black ribbon"""
    body = [
        f'<rect width="{W}" height="{H}" fill="{SKY}"/>',
        f'<rect width="{W}" height="320" fill="#2f7fd6"/>',
        '<path d="M120 800 V470 a180 180 0 0 1 360 0 V800 z" fill="#f2f2ee"/>',
        '<path d="M190 800 V490 a110 110 0 0 1 220 0 V800 z" fill="#d8d6d0"/>',
        '<path d="M60 360 C 200 250, 260 520, 420 380 S 560 300, 600 420" stroke="#0d0d0d" stroke-width="46" fill="none" stroke-linecap="round"/>',
        text_lines(title, 40, 100, 58, '#ffffff'),
        small(40, 770, author.upper(), BLACK, size=13),
        small(560, 770, 'OPENSHELVES', BLACK, anchor='end', size=13, weight=800),
    ]
    return frame('\n'.join(body), SKY)


def tower(title, author, seed):
    """paper poster: big black title, brutalist tower drawing on red square"""
    floors = ''.join(f'<rect x="372" y="{300 + i * 26}" width="96" height="16" fill="#3b3b3b"/>' for i in range(16))
    body = [
        f'<rect x="300" y="430" width="230" height="300" fill="{RED}"/>',
        '<rect x="360" y="250" width="120" height="520" fill="#7a7a78"/>',
        '<rect x="380" y="210" width="80" height="60" fill="#6a6a68"/>',
        floors,
        text_lines(title, 40, 104, 66, BLACK),
        meta_column(40, 470, BLACK, ['Read more', 'Think deeper', 'Live slower', '', author]),
        small(40, 770, 'OPENSHELVES EDITION', BLACK, size=13, weight=800),
    ]
    return frame('\n'.join(body), PAPER)


def bigletter(title, author, seed):
    """oversized red initial on cream, ladder / grid detail"""
    letter = title[0][0]
    rungs = ''.join(f'<rect x="420" y="{230 + i * 34}" width="80" height="6" fill="{RED}"/>' for i in range(14))
    body = [
        f'<text x="-30" y="700" font-family="{SANS}" font-weight="900" font-size="760" fill="{RED}">{esc(letter)}</text>',
        f'<rect x="400" y="200" width="120" height="500" fill="{GREY}" opacity="0.7"/>',
        '<rect x="418" y="200" width="8" height="500" fill="#d6241c"/><rect x="494" y="200" width="8" height="500" fill="#d6241c"/>',
        rungs,
        text_lines(title, 560, 70, 22, BLACK, weight=700, lh=1.15, anchor='end', ls=0),
        small(560, 770, author.upper(), BLACK, anchor='end', size=13),
    ]
    return frame('\n'.join(body), CREAM)


def paper_plane(title, author, seed):
    """grey paper, red paper plane, stacked title bottom"""
    body = [
        f'<rect width="{W}" height="{H}" fill="#d9dcdf"/>',
        '<path d="M120 300 L470 180 L300 360 Z" fill="#e6261c"/>',
        '<path d="M300 360 L470 180 L330 420 Z" fill="#a8160f"/>',
        '<path d="M120 300 L300 360 L250 330 Z" fill="#c21d15"/>',
        '<path d="M60 420 q120 -40 230 -70" stroke="#ffffff" stroke-width="3" fill="none" stroke-dasharray="8 10"/>',
        text_lines(title, 40, 560, 70, '#1b1b1b'),
        small(40, 770, author.upper(), '#1b1b1b', size=13),
        small(560, 770, 'OPENSHELVES', '#1b1b1b', anchor='end', size=13, weight=800),
    ]
    return frame('\n'.join(body), '#d9dcdf')


def stamp(title, author, seed):
    """black poster, chunky slab title in white with red underline bar"""
    body = [
        f'<rect x="0" y="0" width="{W}" height="{H}" fill="{BLACK}"/>',
        f'<rect x="40" y="300" width="520" height="420" fill="{DEEP_RED}"/>',
        '<circle cx="300" cy="520" r="150" fill="#1a1a1a"/>',
        '<circle cx="300" cy="520" r="90" fill="#e63b2e"/>',
        text_lines(title, 40, 110, 64, '#ffffff', family=SERIF, weight=700, ls=-0.02),
        small(40, 770, author.upper(), '#ffffff', size=13),
        small(560, 770, 'OPENSHELVES', '#ffffff', anchor='end', size=13, weight=800),
    ]
    return frame('\n'.join(body), BLACK)


LAYOUTS = {'swiss': swiss, 'signal': signal, 'sphere': sphere, 'arch': arch, 'tower': tower,
           'bigletter': bigletter, 'plane': paper_plane, 'stamp': stamp}

# the 8 catalogue books (ids match src/api/books.ts)
BOOKS = [
    ('book_1', ['The', 'Starlight', 'Archive'], 'Elena Rostova', 'signal'),
    ('book_2', ['Whispers', 'of the', 'Deep Blue'], 'Marcus Vance', 'arch'),
    ('book_3', ['Quantum', 'Horizon'], 'Dr. Evelyn Reed', 'sphere'),
    ('book_4', ['Shadows', 'in the', 'Glass', 'House'], 'Julian Thorne', 'stamp'),
    ('book_5', ['Letters', 'from', 'Paris'], 'Clara Dupond', 'plane'),
    ('book_6', ['The Art', 'of Deep', 'Focus'], 'Samantha Hayes', 'tower'),
    ('book_7', ['The Silk Road', 'Rediscovered'], 'Tariq Al-Mansoor', 'swiss'),
    ('book_8', ['Chronicles of', 'the Iron Crown'], 'Gareth Pendelton', 'bigletter'),
]

# extra posters used only as moving imagery (hero swirl, ring, wall)
EXTRA = [
    ('poster_01', ['Upward'], 'N. Okafor', 'stamp'),
    ('poster_02', ['Signal'], 'R. Lindqvist', 'signal'),
    ('poster_03', ['Less Noise', 'More', 'Pages'], 'OpenShelves', 'swiss'),
    ('poster_04', ['Paper', 'Takes', 'Flight'], 'I. Moreau', 'plane'),
    ('poster_05', ['Modern', 'Classics', 'for Today'], 'Editors', 'tower'),
    ('poster_06', ['Red', 'Hours'], 'S. Kato', 'sphere'),
    ('poster_07', ['North', 'Light'], 'A. Halvorsen', 'arch'),
    ('poster_08', ['Rivers', 'of Ink'], 'M. Adeyemi', 'bigletter'),
    ('poster_09', ['The Quiet', 'Year'], 'L. Brandt', 'swiss'),
    ('poster_10', ['Night', 'Train'], 'J. Ferreira', 'signal'),
    ('poster_11', ['Small', 'Fires'], 'P. Novak', 'stamp'),
    ('poster_12', ['Atlas', 'of Rooms'], 'C. Duval', 'tower'),
]

for i, (cid, title, author, layout) in enumerate(BOOKS + EXTRA):
    svg = LAYOUTS[layout](title, author, i + 7)
    with open(os.path.join(OUT, f'{cid}.svg'), 'w', encoding='utf-8') as fh:
        fh.write(svg)
print('wrote', len(BOOKS) + len(EXTRA), 'covers to', os.path.normpath(OUT))
