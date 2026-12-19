"""Grid bubbles -> per-sheet offset into a shared floor coordinate system (same scale across parts)."""
import re, json, pymupdf, statistics

def bubbles(page):
    """words that sit centred inside a drawn circle of ~20-40pt diameter"""
    circles = []
    for d in page.get_drawings():
        r = d['rect']
        if 18 < r.width < 45 and abs(r.width - r.height) < 2 and any(it[0] == 'c' for it in d['items']):
            circles.append(r)
    out = {}
    for w in page.get_text('words'):
        if not re.fullmatch(r'[A-Z]|\d{1,2}|[A-Z]\.\d|\d\.\d', w[4]): continue
        cx, cy = (w[0]+w[2])/2, (w[1]+w[3])/2
        for c in circles:
            if abs((c.x0+c.x1)/2-cx) < 3 and abs((c.y0+c.y1)/2-cy) < 3:
                out.setdefault(w[4], []).append((cx, cy)); break
    return out

def axes(page):
    """letters -> x position (column), numbers -> y position (row). median over repeats"""
    b = bubbles(page); xs, ys = {}, {}
    for k, pts in b.items():
        if re.fullmatch(r'[A-Z](\.\d)?', k): xs[k] = statistics.median(p[0] for p in pts)
        else: ys[k] = statistics.median(p[1] for p in pts)
    return xs, ys

def offsets(pages):
    """pages: {sid: page}. returns {sid: (dx, dy)} so that global = local + (dx,dy); first sheet = reference.
    Chains via shared grid letters / numbers."""
    ax = {s: axes(p) for s, p in pages.items()}
    off = {}; order = list(pages)
    off[order[0]] = [0.0, 0.0]
    changed = True
    while changed:
        changed = False
        for s in order:
            for t in order:
                if s not in off or t in off: continue
                xs = [ax[s][0][k] - ax[t][0][k] for k in ax[s][0] if k in ax[t][0]]
                ys = [ax[s][1][k] - ax[t][1][k] for k in ax[s][1] if k in ax[t][1]]
                if xs and ys:
                    off[t] = [off[s][0] + statistics.median(xs), off[s][1] + statistics.median(ys)]
                    changed = True
    return off, ax

if __name__ == '__main__':
    idx = json.load(open('out/worcester-sheets.json'))
    for fl in ('M04.01', 'M04.02', 'M04.03'):
        pages = {s: pymupdf.open(v['file'])[v['page']] for s, v in idx.items() if s.startswith(fl)}
        off, ax = offsets(pages)
        for s in pages: print(s, 'cols', sorted(ax[s][0]), 'rows', sorted(ax[s][1]), 'offset', off.get(s))
