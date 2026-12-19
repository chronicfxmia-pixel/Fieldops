"""Duct length by size from vector duct plans - label-driven tracing.

1. Duct sides are drawn in one line style (black 1.44 on this set). Collect horizontal and
   vertical segments of that style and merge collinear pieces.
2. Each size label ('26x12 SA', '10ø RA') finds the two parallel lines it sits between (or the
   nearest pair right beside it) whose spacing equals the label width at plan scale.
3. From there the run is followed both ways: along the same two lines across joint breaks, and
   round elbows (a perpendicular pair of the same width starting at the corner). It stops at a
   size change, a transition, a branch it can't resolve, or the end of the lines.
4. Each pair of lines belongs to one run only, so two labels on the same run don't double it.
Drawn duct no label reaches is reported by drawn width as 'not sized' - never guessed.
"""
import math, collections
import re, json, bisect, collections, pymupdf

SIZE = re.compile(r'^(\d{1,3})\s*[xX×]\s*(\d{1,3})$|^(\d{1,2})\s*[øØ⌀]$')
SYSTEMS = {'SA', 'RA', 'OA', 'EA', 'TA', 'SEA', 'GEA', 'KEA', 'DEA'}

PPF = None     # job override: pt per real foot (measured scale, when the title block is wrong)

def scale_pt_per_ft(page):
    if PPF: return PPF
    t = page.get_text()
    m = re.search(r'(\d+)/(\d+)"\s*=\s*1\'-0"', t)
    if m: return 72 * int(m.group(1)) / int(m.group(2))
    m = re.search(r'(?:SCALE|SKALA|MASSSTAB|ECHELLE|ESCALA)\s*:?\s*1\s*:\s*(\d+)', t, re.I) or re.search(r'\b1\s*:\s*(50|100|150|200|250)\b(?=[^\n]{0,12}(?:\n|$))', t)          # metric sheet, e.g. 'SCALE : 1:150 @ A1'
    if m: return 304.8 / int(m.group(1)) * 72 / 25.4      # pt per real foot
    return 18.0

def segments(page, width=1.44, color=(0.0, 0.0, 0.0)):
    H, V = [], []
    curves = []
    for d in page.get_drawings():
        if round(d.get('width') or 0, 2) != width: continue
        if tuple(round(x, 2) for x in (d.get('color') or ())) != color: continue
        for it in d['items']:
            if it[0] == 'c':
                xs = [q.x for q in it[1:5]]; ys = [q.y for q in it[1:5]]
                curves.append((min(xs), min(ys), max(xs), max(ys))); continue
            if it[0] in ('qu', 're'):     # duct pieces drawn as closed rectangles (e.g. Hopkinton): use the edges
                q = it[1].quad if it[0] == 're' else it[1]
                for a, b in ((q.ul, q.ur), (q.ur, q.lr), (q.lr, q.ll), (q.ll, q.ul)):
                    if abs(a.y - b.y) < 0.2 and abs(a.x - b.x) > 1: H.append((round((a.y+b.y)/2, 1), min(a.x, b.x), max(a.x, b.x)))
                    elif abs(a.x - b.x) < 0.2 and abs(a.y - b.y) > 1: V.append((round((a.x+b.x)/2, 1), min(a.y, b.y), max(a.y, b.y)))
                continue
            if it[0] != 'l': continue
            a, b = it[1], it[2]
            if abs(a.y - b.y) < 0.2 and abs(a.x - b.x) > 1: H.append((round((a.y+b.y)/2, 1), min(a.x, b.x), max(a.x, b.x)))
            elif abs(a.x - b.x) < 0.2 and abs(a.y - b.y) > 1: V.append((round((a.x+b.x)/2, 1), min(a.y, b.y), max(a.y, b.y)))
    Hl, Vl = Lines(merge(H)), Lines(merge(V))
    Hl.curves = Vl.curves = curves
    return Hl, Vl

def merge(segs, gap=1.0):
    # cluster by across-coord first, then merge along each cluster sorted by start
    # (sorting by (c, a) alone dropped the start of a line whose c differed by 0.1-0.2)
    segs.sort(); groups = []
    for s in segs:
        if groups and s[0] - groups[-1][-1][0] < 0.3: groups[-1].append(s)
        else: groups.append([s])
    out = []
    for g in groups:
        c = round(sum(s[0] for s in g) / len(g), 1); cur = None
        for _, a, b in sorted(g, key=lambda s: s[1]):
            if cur and a <= cur[2] + gap: cur[2] = max(cur[2], b)
            else:
                if cur: out.append(cur)
                cur = [c, a, b]
        out.append(cur)
    return [tuple(s) for s in sorted(out) if s[2] - s[1] > 2]

class Lines:
    """lines of one orientation: (c = across coord, a..b along)"""
    def __init__(self, ls):
        self.ls = sorted(ls); self.cs = [l[0] for l in self.ls]
    def near(self, c, tol):
        i = bisect.bisect_left(self.cs, c - tol); j = bisect.bisect_right(self.cs, c + tol)
        return self.ls[i:j]
    def covering(self, c, t, tol=0.6, slack=0.5):
        """line at across-coord c (+-tol) that covers along-coord t"""
        for l in self.near(c, tol):
            if l[1] - slack <= t <= l[2] + slack: return l
        return None
    def ls_between(self, a, b):
        i = bisect.bisect_left(self.cs, a); j = bisect.bisect_right(self.cs, b)
        return self.ls[i:j]
    def next_start(self, c, t, maxgap, tol=0.6):
        """line at c starting within (t, t+maxgap]"""
        best = None
        for l in self.near(c, tol):
            if t - 0.5 <= l[1] <= t + maxgap and l[2] > t + 0.5 and (best is None or l[1] < best[1]): best = l
        return best
    def prev_end(self, c, t, maxgap, tol=0.6):
        best = None
        for l in self.near(c, tol):
            if t - maxgap <= l[2] <= t + 0.5 and l[1] < t - 0.5 and (best is None or l[2] > best[2]): best = l
        return best

def leader_lines(page):
    out = []
    for d in page.get_drawings():
        wd = round(d.get('width') or 0, 2); col = tuple(round(x, 2) for x in (d.get('color') or ()))
        if METRIC:      # leaders drawn thin in the system colour
            if not (0 <= wd <= 0.5) or not col or col == (0.6, 0.6, 0.6): continue
        elif wd not in (0.36, 0.18, 0.72) or col != (0.0, 0.0, 0.0): continue
        for it in d['items']:
            if it[0] == 'l' and abs(it[1] - it[2]) > 4: out.append((it[1], it[2]))
    return out


def leader_tip(bbox, leaders):
    """follow a leader that starts at the label box; return its far end (the arrow tip)"""
    B = pymupdf.Rect(bbox) + (-5, -5, 5, 5)
    best = None
    for a, b in leaders:
        for p0, p1 in ((a, b), (b, a)):
            if not B.contains(p0) or B.contains(p1): continue
            pts = [p0, p1]; cur = p1
            for _ in range(4):   # dog-leg leaders
                nxt = [q1 for (x, y) in leaders for (q0, q1) in ((x, y), (y, x)) if abs(q0 - cur) < 1.0 and abs(q1 - pts[-2]) > 1.0 and abs(q1 - q0) > 10]
                if not nxt: break
                cur = max(nxt, key=lambda q: abs(q - p0)); pts.append(cur)
            cur = max(pts, key=lambda q: abs(q - p0)); L = abs(cur - p0)
            if best is None or L > best[0]: best = (L, cur)
    return (best[1].x, best[1].y) if best and best[0] > 8 else None

METRIC = False  # sizes written in mm ('300 x 200'), system shown by line colour (e.g. Kisii)
BARE = False   # set True for sets that write duct sizes with no system (e.g. Hopkinton)

def labels_metric(page):
    """'300 x 200' / '300x200' / 'Ø150' in mm, as separate or joined words; converted to inches internally"""
    ws = page.get_text('words'); out = []
    spans = [(pymupdf.Rect(sp['bbox']), sp['color']) for bl in page.get_text('dict')['blocks'] for ln in bl.get('lines', []) for sp in ln['spans']]
    def colour(box):
        c = pymupdf.Point((box[0]+box[2])/2, (box[1]+box[3])/2)
        for r, col in spans:
            if r.contains(c): return tuple(round(((col >> k) & 255) / 255, 2) for k in (16, 8, 0))
        return None
    def emit(txt, a, b, box, rnd=False):
        wi, di = a / 25.4, b / 25.4
        vert = (box[3]-box[1]) > (box[2]-box[0]) * 1.3
        out.append(dict(text=f"{txt} mm", w=round(wi, 2), d=round(di, 2), shape='round' if rnd else 'rect', riser=False, system='?', vert=vert,
                        x=(box[0]+box[2])/2, y=(box[1]+box[3])/2, bbox=list(box), mm=(a, b), colour=colour(box)))
    for i, w in enumerate(ws):
        t = w[4].rstrip(',')
        m = re.match(r'^(\d{2,4})[xX](\d{2,4})$', t)
        if m: emit(f"{m.group(1)}x{m.group(2)}", int(m.group(1)), int(m.group(2)), w[:4]); continue
        m = re.match(r'^[ØøΦ](\d{2,4})$', t)
        if m: emit(f"dia{m.group(1)}", int(m.group(1)), int(m.group(1)), w[:4], True); continue
        if t in ('x', 'X') and 0 < i < len(ws) - 1:
            a, b = ws[i-1], ws[i+1]
            if re.match(r'^\d{2,4}$', a[4]) and re.match(r'^\d{2,4},?$', b[4]) and abs(a[1]-w[1]) < 4 and abs(b[1]-w[1]) < 4:
                box = (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))
                emit(f"{a[4]}x{b[4].rstrip(',')}", int(a[4]), int(b[4].rstrip(',')), box)
    return out

def labels(page):
    ws = page.get_text('words'); out = []
    for w in ws:
        m = SIZE.match(w[4])
        if not m: continue
        vert = (w[3]-w[1]) > (w[2]-w[0]) * 1.3
        sysw = None
        for v in ws:
            if v[4] not in SYSTEMS: continue
            if vert and abs(v[0]-w[0]) < 4 and (0 <= w[1]-v[3] < 12 or 0 <= v[1]-w[3] < 12): sysw = v[4]; break
            if not vert and abs(v[1]-w[1]) < 3 and 0 <= v[0]-w[2] < 10: sysw = v[4]; break
        if not sysw and not vert:
            # short rotated words ("8ø" turned 90°) are nearly square: tell by the system word stacked above it
            for v in ws:
                if v[4] in SYSTEMS and abs(v[0]-w[0]) < 2 and abs(v[2]-w[2]) < 2 and 0 <= w[1]-v[3] < 6: sysw = v[4]; vert = True; break
        if not sysw and BARE and w[4] == m.group(0) and not re.match(r'^[A-Z]-', w[4]):
            sysw = '?'          # bare size ("18x14"), system not written (job setting: bare_sizes)
        if not sysw: continue
        if m.group(3): wid, dep, shape = int(m.group(3)), int(m.group(3)), 'round'
        else: wid, dep, shape = int(m.group(1)), int(m.group(2)), 'rect'
        riser = any(v[4] in ('UP', 'DN') and abs(v[1]-w[1]) < 3 and 0 < v[0]-w[2] < 40 for v in ws)
        out.append(dict(text=f"{w[4].replace('ø','dia').replace('Ø','dia')} {sysw}", w=wid, d=dep, shape=shape, riser=riser,
                        system=sysw, vert=vert, x=(w[0]+w[2])/2, y=(w[1]+w[3])/2, bbox=list(w[:4])))
    return out

def find_pair(L, along, across, e, reach, taken=(), O=None):
    """two parallel lines spaced e (+-15%) around/near point; returns (c1, c2, lo, hi)"""
    best = None
    for l1 in L.near(across, reach + e):
        if not (l1[1] - reach <= along <= l1[2] + reach): continue
        for l2 in L.near(l1[0] + e, max(1.5, 0.15*e)):
            if l2[0] <= l1[0]: continue
            lo, hi = max(l1[1], l2[1]), min(l1[2], l2[2])
            if hi - lo < 3: continue
            # a drawn line is the side of one duct only (widest labels claim first)
            if any(abs(tc - c) < 0.8 and min(hi, tb) - max(lo, ta) > 3 for (tc, ta, tb) in taken for c in (l1[0], l2[0])): continue
            d_across = 0 if l1[0] - 1 <= across <= l2[0] + 1 else min(abs(across-l1[0]), abs(across-l2[0]))
            d_along = 0 if lo <= along <= hi else min(abs(along-lo), abs(along-hi))
            if d_across + d_along > reach: continue
            # interior must be empty of same-direction lines over the span (else it's the gap between two ducts)
            if any(l1[0] + 0.8 < l[0] < l2[0] - 0.8 and min(hi, l[2]) - max(lo, l[1]) > 0.5*(hi-lo) for l in L.near((l1[0]+l2[0])/2, e/2)):
                continue
            # nothing may pass straight through the 'duct' (then it is the gap between two ducts)
            if O is not None:
                prot = max(4.0, 0.25*e)
                if any(l[1] < l1[0] - prot and l[2] > l2[0] + prot and lo + 1 < l[0] < hi - 1 for l in O.ls_between(lo, hi)):
                    continue
            score = d_across + d_along
            if best is None or score < best[0]: best = (score, (l1[0], l2[0], lo, hi))
    return best[1] if best else None

ONE_WALL = True   # off in piece-tag mode: there each piece between taps is tagged on its own

def one_wall(L, c1, c2, t, n1, n2, e, direction):
    """one wall runs straight on past an opening in the other (side-wall grille, a tap off a main):
    carry on when the broken wall picks up again within ~one duct width while the other still runs"""
    if not ONE_WALL: return None
    G = max(36.0, 1.2 * e)
    def run(c, n):
        if n: return n
        for l in L.near(c, 0.6):     # a wall that runs straight through t
            if l[1] <= t - 0.5 and l[2] >= t + 0.5: return l
        return None
    for na, cb in ((run(c1, n1), c2), (run(c2, n2), c1)):
        if not na: continue
        far = na[2] if direction > 0 else na[1]
        if (far - t) * direction <= G: continue                 # the running wall must clearly run past the opening
        nb = L.next_start(cb, t, G) if direction > 0 else L.prev_end(cb, t, G)
        if not nb: continue
        near_b = nb[1] if direction > 0 else nb[2]
        if (far - near_b) * direction <= 0: continue
        far_b = nb[2] if direction > 0 else nb[1]
        return min(far, far_b) if direction > 0 else max(far, far_b)
    return None

def extend(L, c1, c2, lo, hi, e, direction):
    """follow both side lines through joint breaks; returns new end"""
    gap = max(3.0, 0.6*e)
    t = hi if direction > 0 else lo
    while True:
        if direction > 0:
            n1, n2 = L.next_start(c1, t, gap), L.next_start(c2, t, gap)
            if n1 and n2 and abs(n1[1] - n2[1]) <= gap: t2 = min(n1[2], n2[2])
            else:
                t2 = one_wall(L, c1, c2, t, n1, n2, e, +1)
                if t2 is None: return t
        else:
            n1, n2 = L.prev_end(c1, t, gap), L.prev_end(c2, t, gap)
            if n1 and n2 and abs(n1[2] - n2[2]) <= gap: t2 = max(n1[1], n2[1])
            else:
                t2 = one_wall(L, c1, c2, t, n1, n2, e, -1)
                if t2 is None: return t
        if (t2 - t) * direction <= 0.5: return t
        t = t2

def trace(H, V, lab, ppi, claimed):
    """returns list of straight pieces [(orient, c1, c2, lo, hi)] and elbow count"""
    e = lab['w'] * ppi
    L, O = (V, H) if lab['vert'] else (H, V)
    along, across = (lab['y'], lab['x']) if lab['vert'] else (lab['x'], lab['y'])
    tip = lab.get('tip')
    if tip:   # leader arrow: the duct is where the arrow points, either direction
        for orient, LL in (('H', H), ('V', V)):
            al, ac = (tip[0], tip[1]) if orient == 'H' else (tip[1], tip[0])
            q = find_pair(LL, al, ac, e, reach=4, taken=claimed.get('_lines_' + orient, []), O=(V if orient == 'H' else H))
            if q:
                lo2 = extend(LL, *q, e, -1); hi2 = extend(LL, *q, e, +1)
                return [(orient, q[0], q[1], lo2, hi2)], 0
        for orient, LL in (('H', H), ('V', V)):
            al, ac = (tip[0], tip[1]) if orient == 'H' else (tip[1], tip[0])
            q = find_pair(LL, al, ac, e, reach=4)
            if q:
                for k, who in claimed.items():
                    if not isinstance(k, str) and k[0] == orient and abs(k[1]-q[0]) <= 1 and abs(k[2]-q[1]) <= 1 and min(k[4], q[3]) - max(k[3], q[2]) > 2:
                        return 'dup', who
        return None, 0
    rch = max(22, e) if METRIC else max(12, 0.5*e)   # metric sets write the label a text line away from the duct
    p = find_pair(L, along, across, e, reach=rch, taken=claimed.get('_lines_' + ('V' if lab['vert'] else 'H'), []), O=O)
    if not p:   # label written across a duct running the other way
        q = find_pair(O, across, along, e, reach=(max(18, e) if METRIC else max(8, 0.5*e)), taken=claimed.get('_lines_' + ('H' if lab['vert'] else 'V'), []), O=L)
        if q:
            L, O = O, L; lab = dict(lab, vert=not lab['vert']); p = q
    if not p:
        q = find_pair(L, along, across, e, reach=max(12, 1.2*e))
        if q:  # its lines already belong to another run
            for k, who in claimed.items():
                if not isinstance(k, str) and k[0] == ('V' if lab['vert'] else 'H') and abs(k[1]-q[0]) <= 1 and abs(k[2]-q[1]) <= 1 and min(k[4], q[3]) - max(k[3], q[2]) > 2:
                    return 'dup', who
        return None, 0
    c1, c2, lo, hi = p
    orient = 'V' if lab['vert'] else 'H'
    pieces, elbows = [], 0
    lo2 = extend(L, c1, c2, lo, hi, e, -1); hi2 = extend(L, c1, c2, lo, hi, e, +1)
    pieces.append((orient, c1, c2, lo2, hi2))
    # elbows: at each end look for a perpendicular pair of same width starting at the corner
    for end, sgn in ((hi2, +1), (lo2, -1)):
        cur = (orient, c1, c2, end, sgn)
        for _ in range(0):   # elbow following disabled: too many false turns (Dec 14); fittings counted separately later
            o, a1, a2, t, s = cur
            LL, OO = (H, V) if o == 'H' else (V, H)   # OO = perpendicular lines
            # the perpendicular duct's side lines are at along-coords near t (outer side up to e beyond)
            found = None
            for side in (-1, +1):  # elbow turns towards smaller or larger across
                start = a2 if side > 0 else a1
                for m1 in OO.near(t + s*e*0.5, e*1.6):
                    m2s = [m for m in OO.near(m1[0] + e, max(1.5, 0.15*e)) if m[0] > m1[0]]
                    for m2 in m2s:
                        lo_, hi_ = max(m1[1], m2[1]), min(m1[2], m2[2])
                        if hi_ - lo_ < 3: continue
                        # perpendicular pair must start near the duct edge on that side and lie beside our end
                        if side > 0 and not (abs(lo_ - start) < e*1.6 + 3): continue
                        if side < 0 and not (abs(hi_ - start) < e*1.6 + 3): continue
                        if not (min(abs(m1[0]-t), abs(m2[0]-t)) < e*1.6 + 3): continue
                        # an elbow is drawn with arcs: need curve geometry in the corner box
                        ca, cb = sorted((t, (m1[0] if abs(m1[0]-t) > abs(m2[0]-t) else m2[0])))
                        xa, xb = min(a1, lo_ if side > 0 else hi_) - 2, max(a2, lo_ if side > 0 else hi_) + 2
                        if side > 0: xa, xb = a1 - 2, lo_ + 2
                        else: xa, xb = hi_ - 2, a2 + 2
                        box = (ca - 2, xa, cb + 2, xb) if o == 'H' else (xa, ca - 2, xb, cb + 2)
                        if o == 'H': box = (min(ca, cb) - 2, min(xa, xb), max(ca, cb) + 2, max(xa, xb))
                        else: box = (min(xa, xb), min(ca, cb) - 2, max(xa, xb), max(ca, cb) + 2)
                        if not any(cv[0] < box[2] and cv[2] > box[0] and cv[1] < box[3] and cv[3] > box[1] for cv in L.curves): continue
                        key = ('V' if o == 'H' else 'H', round(m1[0]), round(m2[0]), round(lo_), round(hi_))
                        if key in claimed: continue
                        found = (side, m1[0], m2[0], lo_, hi_); break
                    if found: break
                if found: break
            if not found: break
            side, b1, b2, lo_, hi_ = found
            no = 'V' if o == 'H' else 'H'
            NL = V if no == 'V' else H
            if side > 0: hi3 = extend(NL, b1, b2, lo_, hi_, e, +1); lo3 = lo_
            else: lo3 = extend(NL, b1, b2, lo_, hi_, e, -1); hi3 = hi_
            pieces.append((no, b1, b2, lo3, hi3)); elbows += 1
            cur = (no, b1, b2, hi3 if side > 0 else lo3, side)
    return pieces, elbows

def run_sheet(page, style=(1.44, (0.0, 0.0, 0.0))):
    ppf = scale_pt_per_ft(page); ppi = ppf / 12
    H, V = segments(page, *style)
    labs = labels_metric(page) if METRIC else labels(page)
    if METRIC:   # label text is printed in its duct's colour: only trace it on that colour
        labs = [l for l in labs if l.get('colour') is None or max(abs(a - b) for a, b in zip(l['colour'], style[1])) < 0.12]
    leaders = leader_lines(page)
    for lab in labs: lab['tip'] = leader_tip(lab['bbox'], leaders)
    claimed = {}
    out = []
    # widest first: big trunks claim their lines before small branches
    for lab in sorted(labs, key=lambda l: -l['w']):
        big, small = max(lab['w'], lab['d']), min(lab['w'], lab['d'])
        if big > 120 or (lab['shape'] == 'rect' and big > 10*small):   # 264x6, 132x6: digit added on the drawing
            out.append(dict(lab, lf=None, elbows=0, pieces=[], typo=True, why=f'size {lab["text"].split()[0]} looks like a typo on the drawing - check with the engineer')); continue
        pcs, elb = trace(H, V, lab, ppi, claimed)
        if pcs == 'dup':
            same = elb.rsplit(' ', 1)[0] == lab['text'].rsplit(' ', 1)[0]
            out.append(dict(lab, lf=0.0 if same else None, elbows=0, pieces=[], why=f'same run as label {elb}' if same else f'drawn duct here is already labelled {elb} - sizes disagree')); continue
        if not pcs and lab.get('riser'):
            out.append(dict(lab, lf=None, elbows=0, pieces=[], why='riser (UP/DN) - vertical length is not on the plan')); continue
        if not pcs:
            out.append(dict(lab, lf=None, elbows=0, pieces=[], why='no drawn duct of that width at the label')); continue
        mine, dup = [], False
        for pc in pcs:
            key = (pc[0], round(pc[1]), round(pc[2]), round(pc[3]), round(pc[4]))
            prev = [k for k in claimed if not isinstance(k, str) and k[0] == pc[0] and abs(k[1]-key[1]) <= 1 and abs(k[2]-key[2]) <= 1 and min(k[4], key[4]) - max(k[3], key[3]) > 2]
            if prev:
                if pc is pcs[0]: dup = claimed[prev[0]]
                continue
            claimed[key] = lab['text']; mine.append(pc)
            claimed.setdefault('_lines_' + pc[0], []).extend([(pc[1], pc[3], pc[4]), (pc[2], pc[3], pc[4])])
        lf = sum(p[4]-p[3] for p in mine) / ppf
        why = f'same run as label {dup}' if dup and not mine else (('traced from leader arrow' if lab.get('tip') else 'traced from label') + (f', {elb} elbow(s)' if elb else ''))
        out.append(dict(lab, lf=round(lf, 1), elbows=elb, pieces=[[round(x, 1) if not isinstance(x, str) else x for x in p] for p in mine], why=why))
    # lined duct: the label gives the CLEAR inside size, the drawing shows the sheet-metal outside
    # (clear + liner both sides). Retry the misses at +2" and +4" drawn width, after all plain labels claimed.
    for k, r in enumerate(out):
        if r['why'] != 'no drawn duct of that width at the label' or METRIC: continue
        for add in (2, 4):
            pcs, elb = trace(H, V, dict(r, w=r['w'] + add), ppi, claimed)
            if not pcs or pcs == 'dup': continue
            mine = []
            for pc in pcs:
                key = (pc[0], round(pc[1]), round(pc[2]), round(pc[3]), round(pc[4]))
                if any(not isinstance(q, str) and q[0] == pc[0] and abs(q[1]-key[1]) <= 1 and abs(q[2]-key[2]) <= 1 and min(q[4], key[4]) - max(q[3], key[3]) > 2 for q in claimed): continue
                claimed[key] = r['text']; mine.append(pc)
                claimed.setdefault('_lines_' + pc[0], []).extend([(pc[1], pc[3], pc[4]), (pc[2], pc[3], pc[4])])
            if not mine: continue
            out[k] = dict(r, lined_in=add, lf=round(sum(p[4]-p[3] for p in mine) / ppf, 1), pieces=[[round(x, 1) if not isinstance(x, str) else x for x in p] for p in mine],
                          why=f'lined duct: drawn {add}" wider than the clear size on the label ({r["w"]+add}" outside)')
            break
    # what the rest of the misses are, so the estimator knows what to look at
    ang = zz = None
    for k, r in enumerate(out):
        if r['why'] != 'no drawn duct of that width at the label': continue
        # flexible duct: zig-zag drawn in thin (0.72) lines right at the label or its arrow
        if zz is None:
            zz = [((it[1].x+it[2].x)/2, (it[1].y+it[2].y)/2) for d in page.get_drawings() if round(d.get('width') or 0, 2) == 0.72
                  for it in d['items'] if it[0] == 'l' and abs(it[1].x-it[2].x) > 0.3 and abs(it[1].y-it[2].y) > 0.3 and 4 < abs(it[1]-it[2]) < 25]
        b = r['bbox']; pts = [r['tip']] if r.get('tip') else []
        hit = [z for z in zz if (b[0]-25 < z[0] < b[2]+25 and b[1]-25 < z[1] < b[3]+25) or any(math.dist(z, t) < 22 for t in pts)]
        if r['shape'] == 'round' and len(hit) >= 5:
            out[k] = dict(r, flex=True, why='flexible duct runout (zig-zag drawn) - counted, length not measured'); continue
        tip = r.get('tip')
        if tip and r['shape'] == 'round':
            e = r['w'] * ppi
            if ang is None:
                ang = [((it[1].x+it[2].x)/2, (it[1].y+it[2].y)/2) for d in page.get_drawings() if round(d.get('width') or 0, 2) in (1.44, 1.98)
                       for it in d['items'] if it[0] == 'l' and abs(it[1].x-it[2].x) > 0.3 and abs(it[1].y-it[2].y) > 0.3 and abs(it[1]-it[2]) < 6]
            cv = [a for a in ang if abs(a[0] - tip[0]) < e and abs(a[1] - tip[1]) < e]
            if len(cv) >= 8:
                bw = max(a[0] for a in cv) - min(a[0] for a in cv); bh = max(a[1] for a in cv) - min(a[1] for a in cv)
                if 0.5*e <= bw <= 1.4*e and 0.5*e <= bh <= 1.4*e and 0.75 < bw / max(bh, 0.1) < 1.33:
                    out[k] = dict(r, riser=True, why='riser/drop: arrow lands on a drawn circle (round duct turning vertical) - length not on the plan')
    return out, ppf, (H, V)

if __name__ == '__main__':
    import sys
    idx = json.load(open('out/worcester-sheets.json'))
    sid = sys.argv[1] if len(sys.argv) > 1 else 'M04.02B'
    v = idx[sid]; p = pymupdf.open(v['file'])[v['page']]
    res, ppf, _ = run_sheet(p)
    tot = collections.defaultdict(float)
    for r in res:
        print(f"{r['text']:14} {'V' if r['vert'] else 'H'} lf={r['lf']} {r['why']}")
        if r['lf']: tot[r['text'].rsplit(' ',1)[0] + ' ' + r['system']] += r['lf']
    print('found', sum(1 for r in res if r['lf']), 'of', len(res), 'labels; total LF', round(sum(tot.values()), 1))
    json.dump(res, open(f'out/duct-{sid}.json', 'w'), indent=1)


def calibrate(page, styles):
    """measured / labelled duct width ratio over every label sitting on a line pair; returns (ratio, n)"""
    import statistics
    labs = labels_metric(page) if METRIC else labels(page); ppi = scale_pt_per_ft(page) / 12; R = []
    for st in styles:
        H, V = segments(page, *st)
        for l in labs:
            e = l['w'] * ppi
            for L, (al, ac) in ((H, (l['x'], l['y'])), (V, (l['y'], l['x']))):
                for a in L.near(ac, e + 6):
                    if not (a[1] - 5 < al < a[2] + 5): continue
                    for b in L.near(a[0] + 1.5*e, 1.45*e + 1):   # title block can be off by 4x+ (Kisii: says 1:50, drawn ~1:219)
                        if b[0] > a[0] + 0.8 and min(a[2], b[2]) - max(a[1], b[1]) > 10 and abs((a[0]+b[0])/2 - ac) < max(e, 12):
                            R.append((b[0] - a[0]) / e)
    R = [r for r in R if 0.1 < r < 3]
    if len(R) < 10: return (None, len(R))
    # the true ratio is where most labels agree: densest 10% band, then its median
    R.sort(); best = max(range(len(R)), key=lambda i: sum(1 for r in R if R[i] <= r <= R[i] * 1.1))
    band = [r for r in R if R[best] <= r <= R[best] * 1.1]
    return (round(statistics.median(band), 3), len(band))
