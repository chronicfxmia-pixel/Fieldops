"""Run duct tracing on every duct plan, de-duplicate overlapping part plans, total LF by size."""
import sys, json, collections, pymupdf
sys.path.insert(0, 'scripts')
import duct as D, count as C, tags as T, network as N, math

def run(idx, sched):
    known = {r['tag'] for r in sched}
    floors = collections.defaultdict(dict)
    for sid, v in idx.items():
        if sid.startswith('M04'): floors[C.floor_of(sid)][sid] = pymupdf.open(v['file'])[v['page']]
    rows, seen = [], collections.defaultdict(list)
    extra, fits = [], []
    measured, orphans, devs = [], [], []     # global-frame pieces, for carrying size across sheet edges / missed joints
    # learn the building column grid from floors whose part plans chain on their own
    global REL
    REL = {}
    for fl in sorted(floors, key=lambda f: -len(floors[f])):
        pages = floors[fl]; inst = {}
        for s, p in pages.items():
            d = collections.defaultdict(list)
            for tag, w, m in T.find(p, known): d[tag].append(((w[0]+w[2])/2, (w[1]+w[3])/2, m))
            inst[s] = d
        o = C.align(pages, inst)
        if len({v[0] for v in o.values()}) == 1 and len(pages) > 2: REL = C.learn_rel(pages, o); break
    for fl, pages in floors.items():
        inst = {}
        for s, p in pages.items():
            d = collections.defaultdict(list)
            for tag, w, m in T.find(p, known): d[tag].append(((w[0]+w[2])/2, (w[1]+w[3])/2, m))
            inst[s] = d
        off = C.align(pages, inst, REL)
        for s, p in pages.items():
            res, ppf, (H, V) = D.run_sheet(p)
            fr, dx, dy = off[s]
            eq = [((w[0]+w[2])/2, (w[1]+w[3])/2) for tag, w, m in T.find(p, known) if not C.DEVICE.match(tag)]
            devs.extend((fr, ((w[0]+w[2])/2 + dx, (w[1]+w[3])/2 + dy)) for tag, w, m in T.find(p, known) if C.DEVICE.match(tag))
            P, size, F, net = N.build(p, res, H, V, ppf, eq)
            F = [f for f in F if f['kind'] != 'elbow'] + N.elbows(p, P, net)
            for f in F:
                g = (f['at'][0] + dx, f['at'][1] + dy)
                if any(q['frame'] == fr and q['kind'] == f['kind'] and math.dist(q['g'], g) < 8 for q in fits): continue
                wa = N.width(P[f['a']]) / (ppf/12)
                fits.append(dict(sheet=s, kind=f['kind'], at=[round(f['at'][0], 1), round(f['at'][1], 1)], g=g, frame=fr,
                                 size=size.get(f['a'], (None,))[0], width_in=round(wa)))
            G = lambda pc: (pc[0], pc[1] + (dy if pc[0] == 'H' else dx), pc[2] + (dy if pc[0] == 'H' else dx), pc[3] + (dx if pc[0] == 'H' else dy), pc[4] + (dx if pc[0] == 'H' else dy))
            def side(pc, k):
                return any(q is not pc and q[0] == pc[0] and abs(q[3 - k] - pc[k]) < 1.2 and min(pc[4], q[4]) - max(pc[3], q[3]) > 0.5*(pc[4]-pc[3]) for q in P)
            for i, pc in enumerate(P):
                if i in net:
                    measured.append(dict(fr=fr, g=G(pc), sz=size.get(i)))
                    continue
                if side(pc, 1) and side(pc, 2): continue          # the gap between two neighbouring ducts
                if N.is_box(pc, H, V, ppf): continue              # casings / boxes drawn with duct lines
                orphans.append(dict(sheet=s, fr=fr, g=G(pc), pc=pc, ppf=ppf))
            for i in net:
                if i in size and size[i][5] == 'label': continue
                if i not in size and N.is_box(P[i], H, V, ppf):
                    o_, a1, a2, b1, b2 = P[i]; cx, cy = ((b1+b2)/2, (a1+a2)/2) if o_ == 'H' else ((a1+a2)/2, (b1+b2)/2)
                    if any(math.dist((cx, cy), e_) < 3*ppf for e_ in eq): continue   # equipment casing, not duct
                o, c1, c2, lo, hi = P[i]
                g = (o, c1 + (dy if o == 'H' else dx), c2 + (dy if o == 'H' else dx), lo + (dx if o == 'H' else dy), hi + (dx if o == 'H' else dy))
                ov = sum(max(0, min(q[4], g[4]) - max(q[3], g[3])) for q in seen[(fr, o)] if abs(q[1]-g[1]) < 3 and abs(q[2]-g[2]) < 3)
                seen[(fr, o)].append(g)
                lf = (hi - lo - ov) / ppf
                if lf < 0.3: continue
                sz = size.get(i)
                extra.append(dict(sheet=s, how=(('label-near' if sz[5] == 'label-near' else 'carried') if sz else 'unsized'), text=sz[0] if sz else None,
                                  w=sz[1] if sz else round((c2-c1)/(ppf/12)), d=sz[2] if sz else None, shape=sz[3] if sz else None,
                                  system=sz[4] if sz else None, lf=round(lf, 1), piece=[o, round(c1, 1), round(c2, 1), round(lo, 1), round(hi, 1)]))
            for r in res:
                kept = []
                for pc in r['pieces']:
                    o, c1, c2, lo, hi = pc
                    g = (o, c1 + (dy if o == 'H' else dx), c2 + (dy if o == 'H' else dx), lo + (dx if o == 'H' else dy), hi + (dx if o == 'H' else dy))
                    # same piece already measured on the neighbouring part plan
                    ov = 0
                    for q in seen[(fr, o)]:
                        if abs(q[1]-g[1]) < 3 and abs(q[2]-g[2]) < 3: ov += max(0, min(q[4], g[4]) - max(q[3], g[3]))
                    seen[(fr, o)].append(g)
                    kept.append((hi - lo - ov) / ppf)
                lf = round(sum(kept), 1) if r['lf'] is not None else None
                why = r['why'] + ('; part already measured on another sheet' if r['lf'] and lf is not None and lf < r['lf'] - 0.5 else '')
                rows.append(dict(sheet=s, text=r['text'], w=r['w'], d=r['d'], shape=r['shape'], system=r['system'],
                                 lf=lf, why=('flexible duct runout (zig-zag drawn) - counted, length not measured' if r.get('flex') else why if not r.get('recovered') else 'not traced from the label itself; sized the unsized duct of the same width at its arrow / beside it'), bbox=[round(x, 1) for x in r['bbox']], pieces=r['pieces'], riser=r.get('riser'), recovered=r.get('recovered'), flex=r.get('flex'), lined_in=r.get('lined_in'), typo=r.get('typo'), typo_piece=r.get('typo_piece')))
    # carry size onto pieces the sheet network missed: same duct continuing straight on (often across the
    # edge between part plans) or round a corner at the same drawn width. Repeat until nothing changes.
    pend = orphans; changed = True
    while changed:
        changed = False; left = []
        for o_ in pend:
            g = o_['g']; w = g[2] - g[1]; hit = None
            if g[4] - g[3] < max(2*o_['ppf'], 2*w): left.append(o_); continue   # short stubs here were flanges / unit connections
            for m in measured:
                if m['fr'] != o_['fr']: continue
                q = m['g']
                if q[0] == g[0]:
                    if abs(q[1]-g[1]) < 2 and abs(q[2]-g[2]) < 2 and max(q[3], g[3]) - min(q[4], g[4]) <= max(6, 0.8*w): hit = (m, 'straight'); break
                elif abs((q[2]-q[1]) - w) < 1.5:
                    ge = [(g[3], (g[1]+g[2])/2), (g[4], (g[1]+g[2])/2)] if g[0] == 'H' else [((g[1]+g[2])/2, g[3]), ((g[1]+g[2])/2, g[4])]
                    qe = [(q[3], (q[1]+q[2])/2), (q[4], (q[1]+q[2])/2)] if q[0] == 'H' else [((q[1]+q[2])/2, q[3]), ((q[1]+q[2])/2, q[4])]
                    if min(math.dist(a, b) for a in ge for b in qe) < 1.8*w + 8: hit = (m, 'elbow')
            if not hit: left.append(o_); continue
            m, how = hit; changed = True
            ov = sum(max(0, min(q[4], g[4]) - max(q[3], g[3])) for q in seen[(o_['fr'], g[0])] if abs(q[1]-g[1]) < 3 and abs(q[2]-g[2]) < 3)
            seen[(o_['fr'], g[0])].append(g)
            measured.append(dict(fr=o_['fr'], g=g, sz=m['sz']))
            lf = (g[4] - g[3] - ov) / o_['ppf']
            if lf < 0.3: continue
            sz = m['sz']; pc = o_['pc']
            extra.append(dict(sheet=o_['sheet'], how='carried' if sz else 'unsized', via=f'{how} from neighbouring duct (missed joint / next sheet)', text=sz[0] if sz else None,
                              w=sz[1] if sz else round(w/(o_['ppf']/12)), d=sz[2] if sz else None, shape=sz[3] if sz else None, system=sz[4] if sz else None,
                              lf=round(lf, 1), piece=[pc[0], round(pc[1], 1), round(pc[2], 1), round(pc[3], 1), round(pc[4], 1)]))
        pend = left
    # branch duct to an air device. Lines alone could not tell these from unit casings / wall lines
    # (2-4 of 16 real), so: write every candidate with a crop, a VISUAL review marks each one
    # (config/worcester-branch-verdicts.json), and only pieces marked duct are counted - LOW, visual only.
    def rect(g):
        return (g[3], g[1], g[4], g[2]) if g[0] == 'H' else (g[1], g[3], g[2], g[4])
    def d_pt_rect(pt, r):
        return math.hypot(max(r[0] - pt[0], 0, pt[0] - r[2]), max(r[1] - pt[1], 0, pt[1] - r[3]))
    try: verdicts = json.load(open('config/worcester-branch-verdicts.json'))
    except FileNotFoundError: verdicts = {}
    cands = []
    for o_ in pend:
        g = o_['g']; w = g[2] - g[1]; ppf_ = o_['ppf']
        if w > 20*ppf_/12 or g[4] - g[3] < max(2*ppf_, 2*w): continue
        ends = [(g[3], (g[1]+g[2])/2), (g[4], (g[1]+g[2])/2)] if g[0] == 'H' else [((g[1]+g[2])/2, g[3]), ((g[1]+g[2])/2, g[4])]
        if not any(m['fr'] == o_['fr'] and min(d_pt_rect(e, rect(m['g'])) for e in ends) < max(4, 0.6*w) for m in measured): continue
        if not any(f == o_['fr'] and d_pt_rect(pt, rect(g)) < 4*ppf_ for f, pt in devs): continue
        pc = o_['pc']; key = f"{o_['sheet']}:{pc[0]}:{round(pc[1])}:{round(pc[2])}:{round(pc[3])}:{round(pc[4])}"
        cands.append(dict(key=key, sheet=o_['sheet'], piece=[pc[0], round(pc[1], 1), round(pc[2], 1), round(pc[3], 1), round(pc[4], 1)], w=round(w/(ppf_/12))))
        if verdicts.get(key, {}).get('duct') is not True: continue
        ov = sum(max(0, min(q[4], g[4]) - max(q[3], g[3])) for q in seen[(o_['fr'], g[0])] if abs(q[1]-g[1]) < 3 and abs(q[2]-g[2]) < 3)
        seen[(o_['fr'], g[0])].append(g)
        lf = (g[4] - g[3] - ov) / ppf_
        if lf < 0.3: continue
        extra.append(dict(sheet=o_['sheet'], how='unsized', via='branch to an air device - VISUAL ONLY: confirmed as duct by looking at the crop, no label',
                          visual=verdicts[key].get('note'), text=None, w=round(w/(ppf_/12)), d=None, shape=None, system=None, lf=round(lf, 1), piece=cands[-1]['piece']))
    json.dump(cands, open('out/worcester-branch-candidates.json', 'w'), indent=1)
    # pieces joined to nothing were tried as 'small runs' (Dec 15) - 15 of 16 sampled were casing walls
    # and flanges, so they are NOT counted. Real unlabelled branch drops stay a known miss.
    for f in fits: f.pop('g')
    return rows, extra, fits

if __name__ == '__main__':
    idx = json.load(open('out/worcester-sheets.json')); sched = json.load(open('out/worcester-schedules.json'))
    rows, extra, fits = run(idx, sched)
    json.dump(dict(labels=rows, network=extra, fittings=fits), open('out/worcester-duct.json', 'w'), indent=1)
    print('label-near LF', round(sum(e['lf'] for e in extra if e['how'] == 'label-near')), '|', 'carried LF', round(sum(e['lf'] for e in extra if e['how'] == 'carried')), '| unsized LF', round(sum(e['lf'] for e in extra if e['how'] == 'unsized')))
    print('fittings', collections.Counter(f['kind'] for f in fits))
    tot = collections.defaultdict(float); n = collections.Counter()
    for r in rows:
        if r.get('typo'): n['typo label'] += 1; continue
        k = 'traced' if r['lf'] else ('recovered' if r.get('recovered') else 'flex' if r.get('flex') else '') or ('same run' if r['lf'] == 0 else ('riser' if 'riser' in r['why'] else 'not found'))
        n[k] += 1
        if r['lf']: tot[(r['shape'], r['w'], r['d'])] += r['lf']
    print(dict(n), 'labels;', round(sum(tot.values())), 'LF traced')
    for k, v in sorted(tot.items(), key=lambda kv: -kv[1])[:25]: print(k, round(v, 1))
