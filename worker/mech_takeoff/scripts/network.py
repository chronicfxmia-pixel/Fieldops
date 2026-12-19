"""Whole duct network on a sheet: every straight piece (labelled or not), the fittings that join them,
and sizes carried from labels along runs of the same drawn width.

Pieces   - every pair of parallel duct-style lines with nothing passing through it (min 1 ft).
Fittings - elbow     : two perpendicular pieces of equal width meeting at a corner drawn with arcs
           transition: two in-line pieces of different width joined by angled lines
           tap       : a piece whose end sits on the side of a bigger piece (branch takeoff / tee)
Sizes    - a labelled piece gives its size to pieces joined straight-on or through an elbow with the
           same drawn width. Never through a transition or tap. Anything still unsized keeps its drawn
           width only (depth unknown) and is reported as such.
"""
import math, collections
import duct as D

def all_pieces(H, V, ppi, ppf):
    out = []
    for o, L, O in (('H', H, V), ('V', V, H)):
        ls = L.ls
        for l1 in ls:
            best = None
            for l2 in L.near(l1[0] + 30*ppi, 27*ppi):   # widths 3..57 in
                sp = l2[0] - l1[0]
                if sp < 3*ppi or sp > 60*ppi: continue
                lo, hi = max(l1[1], l2[1]), min(l1[2], l2[2])
                if hi - lo < ppf: continue
                # interior empty of same-direction lines
                if any(l1[0] + 0.8 < l[0] < l2[0] - 0.8 and min(hi, l[2]) - max(lo, l[1]) > 0.3*(hi-lo) for l in L.near((l1[0]+l2[0])/2, sp/2)):
                    continue
                prot = max(4.0, 0.25*sp)
                if any(l[1] < l1[0] - prot and l[2] > l2[0] + prot and lo + 1 < l[0] < hi - 1 for l in O.ls_between(lo, hi)):
                    continue
                if best is None or sp < best[0]: best = (sp, l2, lo, hi)
            if best:
                sp, l2, lo, hi = best
                out.append([o, l1[0], l2[0], lo, hi])
    # merge collinear pieces split by joints
    out.sort(key=lambda p: (p[0], round(p[1]), round(p[2]), p[3]))
    merged = []
    for p in out:
        q = merged[-1] if merged else None
        if q and q[0] == p[0] and abs(q[1]-p[1]) < 1 and abs(q[2]-p[2]) < 1 and p[3] <= q[4] + max(3, 0.6*(p[2]-p[1])):
            q[4] = max(q[4], p[4])
        else: merged.append(list(p))
    # drop pieces that are mostly inside another (double pairing of same duct)
    keep = []
    for p in merged:
        if any(q is not p and q[0] == p[0] and q[1] <= p[1] + 0.5 and q[2] >= p[2] - 0.5 and (q[2]-q[1]) > (p[2]-p[1]) + 1
               and min(q[4], p[4]) - max(q[3], p[3]) > 0.8*(p[4]-p[3]) for q in merged): continue
        keep.append(p)
    return keep

def width(p): return p[2] - p[1]

def ends(p):
    """end points: (x, y) of each end centre, with outward direction"""
    o, c1, c2, lo, hi = p; cm = (c1+c2)/2
    if o == 'H': return [((lo, cm), (-1, 0)), ((hi, cm), (1, 0))]
    return [((cm, lo), (0, -1)), ((cm, hi), (0, 1))]

def angled_lines(page, style=(1.44, (0.0, 0.0, 0.0))):
    """non-axis duct-style lines: short ones draw elbow arcs, long ones draw transitions"""
    out = []
    for d in page.get_drawings():
        if round(d.get('width') or 0, 2) != style[0]: continue
        if tuple(round(x, 2) for x in (d.get('color') or ())) != style[1]: continue
        for it in d['items']:
            if it[0] == 'l':
                a, b = it[1], it[2]
                if abs(a.x-b.x) > 0.3 and abs(a.y-b.y) > 0.3: out.append(((a.x+b.x)/2, (a.y+b.y)/2, abs(a-b)))
    return out

def angled_segments(page, style=(1.44, (0.0, 0.0, 0.0))):
    """endpoints of non-axis duct-style lines (joined into straight runs where chained)"""
    out = []
    for d in page.get_drawings():
        if round(d.get('width') or 0, 2) != style[0]: continue
        if tuple(round(x, 2) for x in (d.get('color') or ())) != style[1]: continue
        for it in d['items']:
            if it[0] == 'l':
                a, b = it[1], it[2]
                if abs(a.x-b.x) > 0.3 and abs(a.y-b.y) > 0.3: out.append(((a.x, a.y), (b.x, b.y)))
    return out

def facing(e, d, other):
    """end e with outward dir d points towards piece 'other' (its centre is ahead, not behind)"""
    o, c1, c2, lo, hi = other
    cx, cy = ((lo+hi)/2, (c1+c2)/2) if o == 'H' else ((c1+c2)/2, (lo+hi)/2)
    return (cx - e[0])*d[0] + (cy - e[1])*d[1] > 0

def build(page, label_rows, H, V, ppf, equip=()):
    ppi = ppf / 12
    P = [p for p in all_pieces(H, V, ppi, ppf) if p[4]-p[3] >= max(ppf, 0.8*width(p))]
    ang = angled_lines(page)
    near = lambda pt, r, lmin, lmax: [a for a in ang if abs(a[0]-pt[0]) < r and abs(a[1]-pt[1]) < r and lmin <= a[2] <= lmax]
    seeds = {}
    for r in label_rows:
        for pc in r.get('pieces', []):
            for i, p in enumerate(P):
                if p[0] == pc[0] and abs(p[1]-pc[1]) < 1.2 and abs(p[2]-pc[2]) < 1.2 and min(p[4], pc[4]) - max(p[3], pc[3]) > 2:
                    seeds.setdefault(i, (r['text'], r['w'], r['d'], r['shape'], r['system'], 'label'))
    # transition = the taper itself: angled side lines running corner-to-corner between the two ends
    segs = angled_segments(page)
    def cornerpts(pc, e):
        o, c1, c2 = pc[:3]
        return [(e[0], c1), (e[0], c2)] if o == 'H' else [(c1, e[1]), (c2, e[1])]
    def unit(pc):   # unit casing: short boxed piece with an equipment tag at it
        if not is_box(pc, H, V, ppf): return False
        o, c1, c2, lo, hi = pc; cx, cy = ((lo+hi)/2, (c1+c2)/2) if o == 'H' else ((c1+c2)/2, (lo+hi)/2)
        return any(math.dist((cx, cy), e) < 3*ppf for e in equip)
    def taper(p, ep, q, eq):
        A, B = cornerpts(p, ep), cornerpts(q, eq)
        sides = 0
        for k in (0, 1):
            a, b = A[k], B[k]
            if abs((a[1] - b[1]) if p[0] == 'H' else (a[0] - b[0])) < 1.2: sides += 0.5; continue   # flat side
            if any((math.dist(s0, a) < 3 and math.dist(s1, b) < 3) or (math.dist(s1, a) < 3 and math.dist(s0, b) < 3) for s0, s1 in segs): sides += 1
        return sides >= 1.5
    links = collections.defaultdict(list)
    fittings = []
    E = [ends(p) for p in P]
    for i, p in enumerate(P):
        wp = width(p)
        for j in range(i+1, len(P)):
            q = P[j]; wq = width(q)
            for (ep, dp) in E[i]:
                for (eq, dq) in E[j]:
                    dist = math.dist(ep, eq)
                    if dist > 2.2*max(wp, wq) + 8: continue
                    mid = ((ep[0]+eq[0])/2, (ep[1]+eq[1])/2)
                    if p[0] == q[0]:
                        if dp[0]*dq[0] + dp[1]*dq[1] != -1 or not facing(ep, dp, q): continue
                        across = abs((p[1]+p[2])/2 - (q[1]+q[2])/2)
                        if abs(wp-wq) < 1.2 and across < 1.2 and dist < max(4, 0.8*wp):
                            links[i].append((j, 'straight')); links[j].append((i, 'straight'))
                        elif abs(wp-wq) >= 1.2 and across < max(wp, wq)/2 + 2 and dist < 2*max(wp, wq) + 6:
                            # a duct butting into a unit casing / plenum box is a connection, not a transition fitting
                            if taper(p, ep, q, eq) and not unit(p if wp > wq else q) \
                                    and not (abs(wp-wq) < 3*ppi and (is_box(p, H, V, ppf) or is_box(q, H, V, ppf))):   # 1-2" step at a box = butt joint
                                fittings.append(dict(kind='transition', at=mid, a=i, b=j))
                                links[i].append((j, 'transition')); links[j].append((i, 'transition'))
                    else:
                        if abs(wp-wq) < 1.5 and dist < 1.8*wp + 8 and facing(ep, dp, q) and facing(eq, dq, p):
                            if len(near(mid, wp, 0.3, 0.7*wp + 2)) >= 3:
                                fittings.append(dict(kind='elbow', at=mid, a=i, b=j))
                                links[i].append((j, 'elbow')); links[j].append((i, 'elbow'))
        o, c1, c2, lo, hi = p
        for j, q in enumerate(P):
            if j == i or q[0] == o or width(q) > wp + 1: continue
            for (eq, dq) in E[j]:
                al, ac = (eq[0], eq[1]) if o == 'H' else (eq[1], eq[0])
                if lo + 1 < al < hi - 1 and ((abs(ac - c1) < 3 and (dq[1] if o == 'H' else dq[0]) > 0) or (abs(ac - c2) < 3 and (dq[1] if o == 'H' else dq[0]) < 0)):
                    # same duct carrying on past the other side = a crossing (one passes over), not a tap
                    far = c2 if abs(ac - c1) < 3 else c1
                    cross = [k for k, r in enumerate(P) if k != j and r[0] == q[0] and abs(r[1]-q[1]) < 1.2 and abs(r[2]-q[2]) < 1.2
                             and any(abs(((x[0][1] if o == 'H' else x[0][0])) - far) < 3 for x in E[k])]
                    if cross:
                        for k in cross: links[j].append((k, 'straight')); links[k].append((j, 'straight'))
                        continue
                    fittings.append(dict(kind='tap', at=eq, a=i, b=j))
                    links[j].append((i, 'tap')); links[i].append((j, 'tap'))
    global _links; _links = links
    # grow the network from labelled pieces; size carries only through straight joints and elbows
    net = set(seeds); size = dict(seeds); stack = list(seeds)
    while stack:
        i = stack.pop()
        for j, kind in links[i]:
            if i in size and j not in size and kind in ('straight', 'elbow') and abs(width(P[i]) - width(P[j])) < 1.5:
                size[j] = size[i][:5] + ('carried',)
                if j not in net: net.add(j); stack.append(j)
                else: stack.append(j)
            elif j not in net:
                net.add(j); stack.append(j)
    # second pass: labels that found no duct on their own (e.g. leader to a short branch) can size an
    # UNSIZED network piece of the same drawn width right where the label / its arrow is
    def dist_to(p, pt):
        o, c1, c2, lo, hi = p
        x0, y0, x1, y1 = (lo, c1, hi, c2) if o == 'H' else (c1, lo, c2, hi)
        return math.hypot(max(x0 - pt[0], 0, pt[0] - x1), max(y0 - pt[1], 0, pt[1] - y1))
    newly = []
    for r in label_rows:
        if r.get('lf') is not None or r.get('riser') or 'typo' in r['why']: continue
        e = r['w'] * ppi
        pts = [r['tip']] if r.get('tip') else [((r['bbox'][0]+r['bbox'][2])/2, (r['bbox'][1]+r['bbox'][3])/2)]
        best = None
        for i in range(len(P)):
            if i in size or abs(width(P[i]) - e) > max(1.5, 0.12*e): continue
            d = min(dist_to(P[i], pt) for pt in pts)
            reach = (1.5*e + 4) if r.get('tip') else 1.2*ppf
            if r.get('tip') and len(near(r['tip'], e, 0.3, 0.7*e + 2)) >= 3: reach = 2.5*e + 8   # arrow on an elbow arc: the straight is one bend away
            if d <= reach and (best is None or d < best[0]): best = (d, i)
        if best:
            size[best[1]] = (r['text'], r['w'], r['d'], r['shape'], r['system'], 'label-near')
            r['recovered'] = True; newly.append(best[1])
        elif r.get('tip') and len(near(r['tip'], 22, 0.3, 6)) >= 5:
            r['flex'] = True     # arrow lands on a zig-zag band: flexible duct runout
    # typo label: its duct is still duct - take the piece at its arrow / beside it, keep it unsized
    for r in label_rows:
        if not r.get('typo'): continue
        pts = [r['tip']] if r.get('tip') else [((r['bbox'][0]+r['bbox'][2])/2, (r['bbox'][1]+r['bbox'][3])/2)]
        c = [(min(dist_to(P[i], pt) for pt in pts), i) for i in range(len(P)) if i not in net]
        c = [x for x in c if x[0] < 0.6*ppf]
        if c:
            i = min(c)[1]; newly.append(i); r['typo_piece'] = [round(x, 1) if not isinstance(x, str) else x for x in P[i]]
    stack = list(newly); net.update(newly)
    while stack:
        i = stack.pop()
        for j, kind in links[i]:
            if i in size and j not in size and kind in ('straight', 'elbow') and abs(width(P[i]) - width(P[j])) < 1.5:
                size[j] = size[i][:5] + ('carried',); net.add(j); stack.append(j)
            elif j not in net:
                net.add(j); stack.append(j)
    F = []
    for f in fittings:
        if f['a'] not in net or f['b'] not in net: continue
        if any(g['kind'] == f['kind'] and math.dist(g['at'], f['at']) < 6 for g in F): continue
        F.append(f)
    return P, size, F, net

def is_box(pc, H, V, ppf):
    """short piece closed by a full-width line at both ends (a unit casing / plenum box drawn like duct)"""
    o, c1, c2, lo, hi = pc
    O = V if o == 'H' else H
    cap = lambda t: any(l[1] <= c1 + 1.5 and l[2] >= c2 - 1.5 for l in O.near(t, 1.5))
    return (hi - lo) < 4*ppf and cap(lo) and cap(hi)

def arcs(page, style=(1.44, (0.0, 0.0, 0.0))):
    """elbow arcs are drawn as chains of short angled lines; return arc bounding boxes"""
    segs = []
    for d in page.get_drawings():
        if round(d.get('width') or 0, 2) != style[0]: continue
        if tuple(round(x, 2) for x in (d.get('color') or ())) != style[1]: continue
        for it in d['items']:
            if it[0] == 'l':
                a, b = it[1], it[2]
                if abs(a.x-b.x) > 0.3 and abs(a.y-b.y) > 0.3 and abs(a-b) < 20: segs.append((a.x, a.y, b.x, b.y))
            elif it[0] == 'c':     # true curve (some sets draw elbows as Beziers): split into 4 chords
                p0, p1, p2, p3 = it[1], it[2], it[3], it[4]
                if abs(p0 - p3) > 120 or abs(p0 - p3) < 2: continue
                pts = []
                for k in range(5):
                    t = k / 4; u = 1 - t
                    pts.append((u**3*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t**3*p3.x, u**3*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t**3*p3.y))
                for a, b in zip(pts, pts[1:]): segs.append((a[0], a[1], b[0], b[1]))
    par = list(range(len(segs)))
    def f(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    buckets = collections.defaultdict(list)
    for i, s in enumerate(segs):
        for pt in ((s[0], s[1]), (s[2], s[3])): buckets[(round(pt[0]), round(pt[1]))].append(i)
    for k, ids in buckets.items():
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in buckets.get((k[0]+dx, k[1]+dy), []):
                    for i in ids:
                        si, sj = segs[i], segs[j]
                        if any(math.dist(p, q) < 0.6 for p in ((si[0], si[1]), (si[2], si[3])) for q in ((sj[0], sj[1]), (sj[2], sj[3]))):
                            par[f(i)] = f(j)
    groups = collections.defaultdict(list)
    for i in range(len(segs)): groups[f(i)].append(segs[i])
    out = []
    for g in groups.values():
        if len(g) < 3: continue
        angs = [math.atan2(s[3]-s[1], s[2]-s[0]) % math.pi for s in g]
        spread = max(angs) - min(angs)
        if spread < math.radians(40): continue
        xs = [v for s in g for v in (s[0], s[2])]; ys = [v for s in g for v in (s[1], s[3])]
        ends = collections.Counter((round(s[k], 1), round(s[k + 1], 1)) for s in g for k in (0, 2))
        if all(n >= 2 for n in ends.values()): continue          # closed loop = a circle symbol (round diffuser, damper), not an elbow
        out.append((min(xs), min(ys), max(xs), max(ys)))
    return out

def elbows(page, P, net, style=(1.44, (0.0, 0.0, 0.0))):
    """group concentric arcs into elbows; keep those touching an end of a network duct piece"""
    A = arcs(page, style); E = []
    for a in A:
        c = ((a[0]+a[2])/2, (a[1]+a[3])/2); r = max(a[2]-a[0], a[3]-a[1])
        for e in E:
            if math.dist(c, e['at']) < max(r, e['r']) * 0.9: e['r'] = max(r, e['r']); break
        else: E.append(dict(kind='elbow', at=c, r=r))
    out = []
    for e in E:
        for i in net:
            for (pt, d) in ends(P[i]):
                if math.dist(pt, e['at']) < width(P[i]) * 1.2 + e['r']:
                    out.append(dict(e, a=i, b=i)); break
            else: continue
            break
    return out
