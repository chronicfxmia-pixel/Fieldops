import sys, json, collections, pymupdf
sys.path.insert(0, 'scripts'); import duct as D, network as N
idx = json.load(open('out/worcester-sheets.json'))
sid = sys.argv[1]; clip = [float(x) for x in sys.argv[2].split(',')]
v = idx[sid]; doc = pymupdf.open(v['file']); p = doc[v['page']]
rows, ppf, (H, V) = D.run_sheet(p)
P, size, F, net = N.build(p, rows, H, V, ppf)
F = [f for f in F if f['kind'] != 'elbow'] + N.elbows(p, P, net)
lf = collections.Counter()
for i, q in enumerate(P):
    if i not in net: continue
    o, c1, c2, lo, hi = q
    R = pymupdf.Rect(lo, c1, hi, c2) if o == 'H' else pymupdf.Rect(c1, lo, c2, hi)
    k = size[i][5] if i in size else 'unsized'
    col = {'label': (0, .7, 0), 'carried': (0, 0, 1), 'unsized': (1, 0, 0)}[k]
    lf[k] += (hi - lo) / ppf
    p.draw_rect(R, color=col, fill=col, fill_opacity=0.3, width=0)
for f in F:
    col = {'elbow': (1, .5, 0), 'transition': (.6, 0, .8), 'tap': (0, .6, .6)}[f['kind']]
    p.draw_circle(f['at'], 5, color=col, width=2)
print({k: round(v) for k, v in lf.items()}, collections.Counter(f['kind'] for f in F))
p.get_pixmap(dpi=int(sys.argv[3]), clip=pymupdf.Rect(*clip)).save(f'out/net-{sid}.png')
