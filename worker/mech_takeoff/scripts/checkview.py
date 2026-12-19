"""Hand-check render: everything the takeoff measured, coloured on the sheet, cut into tiles.
green = traced from its own label, blue = size carried / label-near, orange = unsized, red box = label not traced."""
import sys, json, pymupdf
idx = json.load(open('out/worcester-sheets.json')); d = json.load(open('out/worcester-duct.json'))
sid = sys.argv[1]; v = idx[sid]; p = pymupdf.open(v['file'])[v['page']]
def box(pc):
    o, c1, c2, lo, hi = pc
    return pymupdf.Rect(lo, c1, hi, c2) if o == 'H' else pymupdf.Rect(c1, lo, c2, hi)
for r in d['labels']:
    if r['sheet'] != sid: continue
    for pc in r['pieces']: p.draw_rect(box(pc), color=(0, .7, 0), fill=(0, .7, 0), fill_opacity=.35, width=0)
    if r['lf'] is None and not r.get('recovered') and not r.get('flex') and not r.get('riser'):
        p.draw_rect(pymupdf.Rect(r['bbox']) + (-2, -2, 2, 2), color=(1, 0, 0), width=1.5)
for e in d['network']:
    if e['sheet'] != sid: continue
    c = (1, .5, 0) if e['how'] == 'unsized' else (0, .3, 1)
    p.draw_rect(box(e['piece']), color=c, fill=c, fill_opacity=.35, width=0)
R = p.rect; nx, ny = 3, 2
for i in range(nx):
    for j in range(ny):
        c = pymupdf.Rect(R.x0 + R.width*i/nx, R.y0 + R.height*j/ny, R.x0 + R.width*(i+1)/nx, R.y0 + R.height*(j+1)/ny)
        p.get_pixmap(clip=c, dpi=75).save(f'out/chk-{sid}-{j}{i}.png')
