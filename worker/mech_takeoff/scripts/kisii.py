"""Answer-key test: Kisii Cancer Centre (Kenya MOH tender MOH/NCCP/ICB/004-2/2021-2022, public).
Metric set: sizes in mm, duct drawn double-line in colour (colour = zone, no legend), title block says 1:150
but drawn duct widths give the real plan scale (calibrated). Compared with the tender BOQ (duct m2)."""
import sys, json, glob, collections, pymupdf
sys.path.insert(0, 'scripts'); import duct as D, network as N
D.METRIC = True
SRC = (sys.argv[1] if len(sys.argv) > 1 else 'test-drawings/kisii') + '/'
rows, per = [], {}
for f in sorted(glob.glob(SRC + 'HVAC-0*.pdf')):
    p = pymupdf.open(f)[0]; name = f.replace(chr(92), '/').split('/')[-1][:7]
    cols = collections.Counter()
    for d in p.get_drawings():
        c = tuple(round(x, 2) for x in (d.get('color') or ()))
        if round(d.get('width') or 0, 2) == 1.08 and c and len(set(c)) > 1: cols[c] += len(d['items'])
    styles = [(1.08, c) for c, n in cols.most_common(8) if n > 50]
    # title blocks disagree (ground floor says 1:50, others 1:150) but every plan has the same footprint on the
    # sheet: one building scale, measured from duct widths on the first floor (0.684 x 1:150 = 1:219)
    ratio, n = 150/219, 'shared'
    D.PPF = 304.8 / 219 * 72 / 25.4
    best = {}; nets = []
    for st in styles:
        res, ppf, (H, V) = D.run_sheet(p, st)
        P, size, F, net = N.build(p, res, H, V, ppf)
        for x in res:
            k = tuple(round(v) for v in x['bbox'])
            if x['lf'] and (k not in best or not best[k]['lf']): best[k] = x
            best.setdefault(k, x)
        for i in net:
            if i in size and size[i][5] != 'label':
                o, c1, c2, lo, hi = P[i]; nets.append(dict(lf=(hi - lo) / ppf, w=size[i][1], d=size[i][2], shape=size[i][3]))
    tr = [x for x in best.values() if x['lf']]
    def m2(x): return ((3.1416*x['w'] if x['shape'] == 'round' else 2*(x['w'] + x['d'])) * 0.0254) * x['lf'] * 0.3048
    a_lab, a_net = sum(m2(x) for x in tr), sum(m2(x) for x in nets)
    per[name] = dict(scale=round(150/ratio) if ratio else None, cal_n=n, labels=len(best), traced=len(tr),
                     m_traced=round(sum(x['lf'] for x in tr)*0.3048, 1), m2_traced=round(a_lab, 1), m_carried=round(sum(x['lf'] for x in nets)*0.3048, 1), m2_carried=round(a_net, 1))
    print(name, per[name])
tot = sum(v['m2_traced'] + v['m2_carried'] for v in per.values())
print(f"TOTAL duct surface {tot:,.0f} m2 (traced {sum(v['m2_traced'] for v in per.values()):,.0f} + carried {sum(v['m2_carried'] for v in per.values()):,.0f}) vs BOQ 7,000 m2 (supply 3,000 + return 2,000 + extract 2,000)")
json.dump(per, open('out/kisii-result.json', 'w'), indent=1)
