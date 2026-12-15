# Draws the app icon: 字 from KanjiVG in a practice square, last stroke in red. python tools/icons.py
import json, os, glob
from PIL import Image, ImageDraw
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
enc = next(e[1] for e in json.load(open(os.path.join(root, 'docs', 'kanji.json'), encoding='utf8')) if e[0] == '字')
S = 2048; im = Image.new('RGB', (S, S), '#ffffff'); g = ImageDraw.Draw(im)
for a in range(0, S, 128): g.line((S/2, a, S/2, a+70), fill='#f0b4a8', width=14); g.line((a, S/2, a+70, S/2), fill='#f0b4a8', width=14)
strokes = enc.split(' '); k = S * .74 / 90; o = S * .13
for i, q in enumerate(strokes):
    p = [(o + (ord(q[j]) - 35) * k, o + (ord(q[j+1]) - 35) * k) for j in range(0, len(q), 2)]; c = '#d2321a' if i == len(strokes) - 1 else '#141414'; w = 150
    g.line(p, fill=c, width=w, joint='curve')
    for x, y in p: g.ellipse((x-w/2, y-w/2, x+w/2, y+w/2), fill=c)
for n in (180, 192, 512): im.resize((n, n), Image.LANCZOS).save(os.path.join(root, 'docs', f'icon-{n}.png'))
