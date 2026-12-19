"""How much of the drawn duct linework (1.44 black, straight) sits on a measured duct side."""
import sys, json, pymupdf
sys.path.insert(0, 'scripts'); import duct as D
idx = json.load(open('out/worcester-sheets.json')); d = json.load(open('out/worcester-duct.json'))
for sid in sys.argv[1:]:
    v = idx[sid]; p = pymupdf.open(v['file'])[v['page']]
    H, V = D.segments(p); ppf = D.scale_pt_per_ft(p)
    pcs = [pc for r in d['labels'] if r['sheet'] == sid for pc in r['pieces']] + [e['piece'] for e in d['network'] if e['sheet'] == sid]
    tot = cov = 0; un = []
    for o, L in (('H', H), ('V', V)):
        for c, a, b in L.ls:
            if b - a < 6: continue
            tot += b - a
            iv = sorted((pc[3], pc[4]) for pc in pcs if pc[0] == o and (abs(pc[1]-c) < 1.5 or abs(pc[2]-c) < 1.5))
            got = 0; cur = a
            for lo, hi in iv:
                lo, hi = max(lo, cur), min(hi, b)
                if hi > lo: got += hi - lo; cur = hi
            cov += got
            if b - a - got > 2*ppf: un.append((round((b-a-got)/ppf, 1), o, round(c), round(a), round(b)))
    print(sid, 'duct-style line ft', round(tot/ppf), 'on measured duct', round(cov/ppf), f'({100*cov/tot:.0f}%)')
    for u in sorted(un, reverse=True)[:25]: print('  ', u)
