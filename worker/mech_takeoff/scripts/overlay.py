"""Debug/proof overlay: traced duct pieces coloured, labels boxed (green=traced, red=not found)."""
import sys, json, pymupdf
sys.path.insert(0, 'scripts'); import duct as D
idx = json.load(open('out/worcester-sheets.json'))
sid = sys.argv[1]; clip = [float(x) for x in sys.argv[2].split(',')] if len(sys.argv) > 2 else None
v = idx[sid]; doc = pymupdf.open(v['file']); p = doc[v['page']]
res, ppf, _ = D.run_sheet(p)
cols = [(1,0,0),(0,0,1),(0,.6,0),(.8,0,.8),(1,.5,0),(0,.6,.6)]
for i, r in enumerate(res):
    c = cols[i % len(cols)]
    for o, c1, c2, lo, hi in r['pieces']:
        R = pymupdf.Rect(lo, c1, hi, c2) if o == 'H' else pymupdf.Rect(c1, lo, c2, hi)
        p.draw_rect(R, color=c, fill=c, fill_opacity=0.3, width=0)
    p.draw_rect(pymupdf.Rect(r['bbox']), color=(0,.7,0) if r['lf'] else (1,0,0), width=1.2)
r = pymupdf.Rect(*clip) if clip else p.rect
p.get_pixmap(dpi=int(sys.argv[3]) if len(sys.argv) > 3 else 60, clip=r).save(f'out/ov-{sid}.png')
