"""Second-set test: Hopkinton Fire Station HVAC upgrade (R.W. Sullivan, 2024). Same engine as Worcester with
three job settings: duct drawn in black 1.68 (pieces as closed rectangles), sizes written with no system word,
duct plans are sheets H-101..H-103. No spec in the public set -> gauge from SMACNA-style default bands, LOW."""
import sys, json, collections, re, pymupdf
sys.path.insert(0, 'scripts'); import duct as D, network as N
D.BARE = True
STYLE = (1.68, (0.0, 0.0, 0.0))
LB_SF = {26: 0.906, 24: 1.156, 22: 1.406, 20: 1.656, 18: 2.156}
def gauge(w): return 26 if w <= 12 else 24 if w <= 30 else 22 if w <= 54 else 20   # ASSUMED (no spec)
def perim_ft(shape, w, d): return (3.1416*w if shape == 'round' else 2*(w + d)) / 12

doc = pymupdf.open('test-drawings/hopkinton-fire-hvac/drawings.pdf')
pages = {}
for i, p in enumerate(doc):
    m = re.findall(r'\bH-1\d\dP?\b', p.get_text())
    if m: pages[collections.Counter(m).most_common(1)[0][0]] = i
labels, net_rows, fits = [], [], []
for sid, i in sorted(pages.items()):
    p = doc[i]
    res, ppf, (H, V) = D.run_sheet(p, STYLE)
    P, size, F, net = N.build(p, res, H, V, ppf)
    for r in res: labels.append(dict(sheet=sid, **{k: r.get(k) for k in ('text', 'w', 'd', 'shape', 'lf', 'why', 'bbox', 'pieces', 'lined_in')}))
    for i2 in net:
        if i2 in size and size[i2][5] == 'label': continue
        o, c1, c2, lo, hi = P[i2]; sz = size.get(i2)
        net_rows.append(dict(sheet=sid, how=(sz[5] if sz else 'unsized'), text=sz[0] if sz else None, w=sz[1] if sz else round((c2-c1)/(ppf/12)),
                             d=sz[2] if sz else None, shape=sz[3] if sz else None, lf=round((hi-lo)/ppf, 1), piece=[o, c1, c2, lo, hi]))
    fits += [dict(sheet=sid, kind=f['kind']) for f in F]
    print(sid, 'page', i+1, '| labels', len(res), '| traced', sum(1 for r in res if r['lf']), '| LF', round(sum(r['lf'] or 0 for r in res), 1))
rows = [r for r in labels if r['lf']] + [r for r in net_rows if r['how'] != 'unsized']
tot = collections.defaultdict(lambda: [0, 0, 0])
for r in rows:
    li = r.get('lined_in') or 0; w, d = r['w'] + li, r['d'] + li
    sf = perim_ft(r['shape'], w, d) * r['lf']; g = gauge(max(w, d) if r['shape'] == 'rect' else w)
    k = tot[(r['text'].split()[0], g)]; k[0] += r['lf']; k[1] += sf; k[2] += sf * LB_SF[g]
for k, v in sorted(tot.items(), key=lambda kv: -kv[1][2]): print(f'  {k[0]:>8}  {k[1]} ga  {v[0]:6.1f} LF {v[1]:7.1f} SF {v[2]:7.1f} lb')
print('TOTAL sized', round(sum(v[0] for v in tot.values()), 1), 'LF', round(sum(v[2] for v in tot.values())), 'lb | unsized', round(sum(r['lf'] for r in net_rows if r['how'] == 'unsized'), 1), 'LF')
print('fittings', collections.Counter(f['kind'] for f in fits))
json.dump(dict(pages=pages, labels=labels, network=net_rows, fittings=fits), open('out/hopkinton-duct.json', 'w'), indent=1, default=float)
