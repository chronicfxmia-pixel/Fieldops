"""Independent check: every parallel pair of duct-style lines 4"-60" apart with an empty interior,
overlapping >= 1.5 ft. Upper bound on drawn duct (includes some equipment casings)."""
import sys, json, pymupdf
sys.path.insert(0, 'scripts'); import duct as D
idx = json.load(open('out/worcester-sheets.json')); d = json.load(open('out/worcester-duct.json'))
for sid in sys.argv[1:]:
    v = idx[sid]; p = pymupdf.open(v['file'])[v['page']]
    H, V = D.segments(p); ppf = D.scale_pt_per_ft(p); ppi = ppf/12
    import network as N
    res, _, _ = D.run_sheet(p); allP = N.build(p, res, H, V, ppf)[0]
    def side(o, c, lo, hi, which):   # line c is the given side (1 = left/top, 2 = right/bottom) of another duct over this span
        return any(q[0] == o and abs(q[which] - c) < 1.2 and min(hi, q[4]) - max(lo, q[3]) > 0.5*(hi - lo) for q in allP)
    pcs = [pc for r in d['labels'] if r['sheet'] == sid for pc in r['pieces']] + [e['piece'] for e in d['network'] if e['sheet'] == sid]
    tot = got = 0; miss = []
    for o, L in (('H', H), ('V', V)):
        used = set()
        for i, l1 in enumerate(L.ls):
            best = None
            for l2 in L.near(l1[0] + 32*ppi, 28*ppi):
                gap = l2[0] - l1[0]
                if gap < 4*ppi or gap > 60*ppi: continue
                lo, hi = max(l1[1], l2[1]), min(l1[2], l2[2])
                if hi - lo < 1.5*ppf: continue
                if any(l1[0] + .8 < m[0] < l2[0] - .8 and min(hi, m[2]) - max(lo, m[1]) > .3*(hi-lo) for m in L.near((l1[0]+l2[0])/2, gap/2)): continue
                if best is None or gap < best[0]: best = (gap, l2, lo, hi)
            if not best: continue
            gap, l2, lo, hi = best
            if side(o, l1[0], lo, hi, 2) and side(o, l2[0], lo, hi, 1): continue   # facing sides of two neighbouring ducts
            tot += hi - lo
            c = sum(max(0, min(hi, pc[4]) - max(lo, pc[3])) for pc in pcs if pc[0] == o and abs(pc[1]-l1[0]) < 2 and abs(pc[2]-l2[0]) < 2)
            c = min(c, hi - lo); got += c
            if hi - lo - c > 1.5*ppf: miss.append((round((hi-lo-c)/ppf, 1), o, round(gap/ppi), round(l1[0]), round(lo), round(hi)))
    print(sid, f'drawn duct pairs {tot/ppf:.0f} ft, measured {got/ppf:.0f} ft ({100*got/tot:.0f}%)')
    for m in sorted(miss, reverse=True)[:int(sys.argv[0] and 15)]: print('   miss ft %.1f %s %d" at %d  %d-%d' % m)
