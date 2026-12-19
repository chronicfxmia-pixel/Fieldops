"""Dashed duct: duct-weight lines drawn as chains of short dashes (hidden / other-level / existing duct).
Join each chain into one line, then pair parallel chains 3-60 in apart like solid duct."""
import sys, json, collections, pymupdf
sys.path.insert(0, 'scripts'); import duct as D

def dash_lines(page, width=1.44):
    H, V = collections.defaultdict(list), collections.defaultdict(list)
    for d in page.get_drawings():
        if round(d.get('width') or 0, 2) != width or tuple(round(x, 2) for x in (d.get('color') or ())) != (0.0, 0.0, 0.0): continue
        for it in d['items']:
            if it[0] != 'l': continue
            a, b = it[1], it[2]; L = abs(a - b)
            if not (1.5 < L < 14): continue
            if abs(a.y - b.y) < 0.2: H[round(a.y, 1)].append((min(a.x, b.x), max(a.x, b.x)))
            elif abs(a.x - b.x) < 0.2: V[round(a.x, 1)].append((min(a.y, b.y), max(a.y, b.y)))
    out = {}
    for o, G in (('H', H), ('V', V)):
        ls = []
        for c, segs in G.items():
            segs.sort(); run = [segs[0]]
            for s in segs[1:] + [(1e9, 1e9)]:
                gap = s[0] - run[-1][1]
                if 0.8 < gap < 8: run.append(s); continue
                if len(run) >= 4: ls.append((c, run[0][0], run[-1][1]))
                run = [s]
        out[o] = D.Lines(ls)
    return out['H'], out['V']

def pairs(L, ppi):
    res = []
    for l1 in L.ls:
        best = None
        for l2 in L.near(l1[0] + 31*ppi, 29*ppi):
            sp = l2[0] - l1[0]
            if sp < 3*ppi: continue
            lo, hi = max(l1[1], l2[1]), min(l1[2], l2[2])
            if hi - lo < 12*ppi: continue
            if any(l1[0] + .8 < m[0] < l2[0] - .8 and min(hi, m[2]) - max(lo, m[1]) > .3*(hi-lo) for m in L.near((l1[0]+l2[0])/2, sp/2)): continue
            if best is None or sp < best[0]: best = (sp, l2, lo, hi)
        if best: res.append((l1[0], best[1][0], best[2], best[3]))
    return res

if __name__ == '__main__':
    idx = json.load(open('out/worcester-sheets.json')); tot = 0; rows = []
    for sid, v in sorted(idx.items()):
        if not sid.startswith('M04'): continue
        p = pymupdf.open(v['file'])[v['page']]; ppf = D.scale_pt_per_ft(p)
        H, V = dash_lines(p)
        for o, L in (('H', H), ('V', V)):
            for c1, c2, lo, hi in pairs(L, ppf/12):
                rows.append(dict(sheet=sid, piece=[o, round(c1, 1), round(c2, 1), round(lo, 1), round(hi, 1)], w_in=round((c2-c1)/(ppf/12)), lf=round((hi-lo)/ppf, 1)))
        print(sid, len(H.ls) + len(V.ls), 'dashed lines', round(sum(r['lf'] for r in rows if r['sheet'] == sid), 1), 'LF paired')
    json.dump(rows, open('out/worcester-dashed.json', 'w'), indent=1)
    print('TOTAL dashed duct LF', round(sum(r['lf'] for r in rows), 1), len(rows), 'pieces')
