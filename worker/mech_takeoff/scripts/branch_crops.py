"""Numbered crop sheets of branch-duct candidates for the visual review (red box = candidate)."""
import json, pymupdf
from PIL import Image, ImageDraw
idx = json.load(open('out/worcester-sheets.json')); C_ = json.load(open('out/worcester-branch-candidates.json'))
docs = {}
for n0 in range(0, len(C_), 12):
    ims = []
    for n, e in enumerate(C_[n0:n0+12], n0):
        v = idx[e['sheet']]; p = docs.setdefault(e['sheet'], pymupdf.open(v['file'])[v['page']])
        o, c1, c2, lo, hi = e['piece']
        R = pymupdf.Rect(lo, c1, hi, c2) if o == 'H' else pymupdf.Rect(c1, lo, c2, hi)
        cx, cy = (R.x0+R.x1)/2, (R.y0+R.y1)/2; h = max(R.width, R.height)/2 + 45
        C = pymupdf.Rect(cx-h, cy-h, cx+h, cy+h)
        pix = p.get_pixmap(clip=C, matrix=pymupdf.Matrix(380/C.width, 380/C.width))
        im = Image.frombytes('RGB', (pix.width, pix.height), pix.samples).resize((380, 380)); k = 380/C.width
        dr = ImageDraw.Draw(im)
        dr.rectangle(((R.x0-C.x0)*k, (R.y0-C.y0)*k, (R.x1-C.x0)*k, (R.y1-C.y0)*k), outline='red', width=2)
        dr.rectangle((0, 0, 44, 22), fill='yellow'); dr.text((4, 5), str(n), fill='black')
        ims.append(im)
    g = Image.new('RGB', (380*4, 380*3), 'white')
    for i, im in enumerate(ims): g.paste(im, ((i % 4)*380, (i//4)*380))
    g.save(f'out/bc-{n0//12}.png')
