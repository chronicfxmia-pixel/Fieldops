"""Count every scheduled tag on the plans once: align part-plans (grid bubbles / shared unique tags),
merge instances that fall on the same spot of the floor, then compare with the schedules."""
import json, re, statistics, collections, pymupdf
import tags as T, grid as G

UNIQUE_TYPES = None  # tags whose schedule row is one piece of equipment (not a device TYPE)
DEVICE = re.compile(r'^(CD|EG|EL|RG|RL|SL|SG|RR|ER|TG)-\d+$')   # air-device types: many per tag

def floor_of(sid):  # M04.01A -> M04.01 ; M05.01 -> M05.01
    m = re.match(r'(M\d\d\.\d\d)', sid); return m.group(1)

def align(pages, inst, rel=None):
    """offsets per sheet into a shared floor frame, chained by shared grid lines (x from columns,
    y from rows) or, failing that, by a unique equipment tag drawn on both sheets.
    Sheets that can't be chained start their own frame (component)."""
    ax = {s: G.axes(p) for s, p in pages.items()}
    order = list(pages); off = {}; comp = 0
    def link(s, t):
        xs = [ax[s][0][k]-ax[t][0][k] for k in ax[s][0] if k in ax[t][0]]
        ys = [ax[s][1][k]-ax[t][1][k] for k in ax[s][1] if k in ax[t][1]]
        ds = [(ps[0][0]-inst[t][tag][0][0], ps[0][1]-inst[t][tag][0][1]) for tag, ps in inst[s].items()
              if not DEVICE.match(tag) and tag in inst[t] and len(ps) == 1 and len(inst[t][tag]) == 1]
        # one shared bubble is not enough: a lone '1' may be a detail tag, not the grid line
        if len(xs) < 2: xs = [d[0] for d in ds]
        if len(ys) < 2: ys = [d[1] for d in ds]
        return (statistics.median(xs), statistics.median(ys)) if xs and ys else None
    for seed in order:
        if seed in off: continue
        off[seed] = (comp, 0.0, 0.0); comp += 1
        changed = True
        while changed:
            changed = False
            for s in order:
                for t in order:
                    if s == t or s not in off or t in off: continue
                    l = link(s, t)
                    if l: off[t] = (off[s][0], off[s][1]+l[0], off[s][2]+l[1]); changed = True
    # still separate frames: place by the building column grid learnt on another floor (x),
    # then find y from air-device tags that sit at the same x on both sheets (overlap strip)
    if rel and len({o[0] for o in off.values()}) > 1:
        base = order[0]
        for t in order:
            if off[t][0] == off[base][0]: continue
            ks = [k for k in ax[base][0] if k in rel]; kt = [k for k in ax[t][0] if k in rel]
            if not ks or not kt: continue
            gx = statistics.median(ax[base][0][k] + off[base][1] - rel[k] for k in ks)   # global x of grid origin
            dx = statistics.median(gx + rel[k] - ax[t][0][k] for k in kt)
            votes = collections.Counter()
            for s in order:
                if off[s][0] != off[base][0]: continue
                for tag, ps in inst[s].items():
                    for q in inst[t].get(tag, []):
                        for p in ps:
                            if abs((p[0] + off[s][1]) - (q[0] + dx)) < 6: votes[round((p[1] + off[s][2] - q[1]) / 2) * 2] += 1
            if not votes or votes.most_common(1)[0][1] < 3:
                # no shared tags in the overlap strip: match horizontal duct lines that run across it
                import duct as D
                Ht = D.segments(pages[t])[0].ls
                for s in order:
                    if off[s][0] != off[base][0]: continue
                    for (c, a, b) in D.segments(pages[s])[0].ls:
                        A0, A1 = a + off[s][1], b + off[s][1]
                        for (c2, a2, b2) in Ht:
                            if min(A1, b2 + dx) - max(A0, a2 + dx) > 20 and abs((A0 - (a2 + dx))) < 3:
                                votes[round((c + off[s][2] - c2) / 2) * 2] += 1
            if votes and votes.most_common(1)[0][1] >= 3:
                dy = votes.most_common(1)[0][0]
                old_c = off[t][0]
                for u in order:   # move t's whole frame
                    if off[u][0] == old_c and u != t: off[u] = (off[base][0], off[u][1] - off[t][1] + dx, off[u][2] - off[t][2] + dy)
                off[t] = (off[base][0], dx, dy)
    return off

def learn_rel(pages, off):
    """column letter -> x relative to the first letter, from frames that span several sheets"""
    rel = collections.defaultdict(list)
    ax = {s: G.axes(p) for s, p in pages.items()}
    frames = collections.defaultdict(list)
    for s, o in off.items(): frames[o[0]].append(s)
    for fr, ss in frames.items():
        if len(ss) < 2: continue
        g = collections.defaultdict(list)
        for s in ss:
            for k, x in ax[s][0].items(): g[k].append(x + off[s][1])
        if 'A' not in g: continue
        a0 = statistics.median(g['A'])
        for k, xs in g.items(): rel[k].append(statistics.median(xs) - a0)
    return {k: statistics.median(v) for k, v in rel.items()}

def run(idx, sched, prefixes=('M04', 'M05', 'M01')):
    known = {r['tag'] for r in sched}
    floors = collections.defaultdict(dict)
    for sid, v in idx.items():
        if sid.startswith(prefixes): floors[floor_of(sid)][sid] = pymupdf.open(v['file'])[v['page']]
    result = collections.defaultdict(lambda: dict(count=0, where=[]))
    notes = []
    allinst = {}
    for fl, pages in floors.items():
        for s, p in pages.items():
            d = collections.defaultdict(list)
            for tag, w, m in T.find(p, known):
                if DEVICE.match(tag) and not s.startswith('M04'): continue
                d[tag].append(((w[0]+w[2])/2, (w[1]+w[3])/2, m))
            allinst[s] = d
    rel = {}
    for fl in sorted(floors, key=lambda f: -len(floors[f])):
        pages = floors[fl]
        o = align(pages, {s: allinst[s] for s in pages})
        if len(pages) > 2 and len({v[0] for v in o.values()}) == 1: rel = learn_rel(pages, o); break
    for fl, pages in floors.items():
        inst = {}
        for s, p in pages.items():
            d = collections.defaultdict(list)
            for tag, w, m in T.find(p, known):
                if DEVICE.match(tag) and not s.startswith('M04'): continue  # air devices: count on duct plans only
                d[tag].append(((w[0]+w[2])/2, (w[1]+w[3])/2, m))
            inst[s] = d
        off = align(pages, inst, rel)
        comps = collections.defaultdict(list)
        for s, o in off.items(): comps[o[0]].append(s)
        if len(comps) > 1: notes.append(f'{fl}: sheets in separate frames {list(comps.values())} - duplicates across frames not removed')
        # merge
        pts = collections.defaultdict(list)  # tag -> [(gx,gy,sheet,lx,ly)]
        for s, d in inst.items():
            c, dx, dy = off[s]
            for tag, ps in d.items():
                for (x, y, m) in ps:
                    g = (x+dx, y+dy, c)
                    if any(q[5] == c and q[2] != s and abs(g[0]-q[0]) < 40 and abs(g[1]-q[1]) < 40 for q in pts[tag]): continue
                    pts[tag].append((g[0], g[1], s, x, y, c, m))
        for tag, ps in pts.items():
            result[tag]['count'] += sum(p[6] for p in ps)
            result[tag]['where'] += [dict(sheet=p[2], x=round(p[3]), y=round(p[4]), typ=p[6]) for p in ps]
    return result, notes

if __name__ == '__main__':
    idx = json.load(open('out/worcester-sheets.json'))
    sched = json.load(open('out/worcester-schedules.json'))
    res, notes = run(idx, sched)
    for r in sched:
        c = res.get(r['tag'], {}).get('count', 0)
        sheets = collections.Counter(w['sheet'] for w in res.get(r['tag'], {}).get('where', []))
        flag = '' if DEVICE.match(r['tag']) else ('' if c == 1 else f'  <-- equipment tag seen {c}x')
        print(r['tag'].ljust(10), str(c).rjust(3), dict(sheets), flag)
    print(*notes, sep='\n')
    json.dump(res, open('out/worcester-counts.json', 'w'), indent=1)
