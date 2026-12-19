"""Find schedule tags on plan sheets. Handles 'SL-4', 'VAV 201' / hexagon 'FC' over '2-15'."""
import re, json, collections, pymupdf

def norm(t): return t.replace(' ', '-').upper()

def find(page, known):
    ws = page.get_text("words")
    hits = []
    used = set()
    for i, w in enumerate(ws):
        t = w[4].strip('(),')
        if norm(t) in known:
            hits.append((norm(t), w)); used.add(i); continue
    # stacked: TYPE word with NO word directly below (hex tags), or same line 'VAV' '201'
    for i, w in enumerate(ws):
        if i in used or not re.fullmatch(r'[A-Z]{1,5}', w[4]): continue
        cx = (w[0]+w[2])/2; h = w[3]-w[1]
        for j, v in enumerate(ws):
            if j in used or j == i or not re.fullmatch(r'[A-Z]?\d{1,3}(?:-\d{1,3})?[A-Z]?', v[4]): continue
            below = -h*0.5 < v[1]-w[3] < h*1.3 and abs((v[0]+v[2])/2 - cx) < h*1.5
            beside = abs(v[1]-w[1]) < h*0.3 and 0 < v[0]-w[2] < h*0.8
            if below or beside:
                tag = f'{w[4]}-{v[4]}'
                if tag in known:
                    hits.append((tag, w)); used.add(j); break
    # '(TYP.7)' / 'TYP 7' printed just under a tag = that many identical items
    typ = [w for w in ws if re.fullmatch(r'\(?TYP\.?\s*\d+\)?', w[4])]
    out = []
    for tag, w in hits:
        m = 1
        for t in typ:
            if 0 < t[1]-w[1] < 50 and -30 < t[0]-w[0] < 80:
                m = int(re.search(r'\d+', t[4]).group()); break
        out.append((tag, w, m))
    return out

if __name__ == '__main__':
    idx = json.load(open('out/worcester-sheets.json'))
    sched = json.load(open('out/worcester-schedules.json'))
    known = {r['tag'] for r in sched}
    per = collections.defaultdict(dict)
    for sid, v in idx.items():
        if not sid.startswith(('M04', 'M05', 'M01', 'M06')): continue
        p = pymupdf.open(v['file'])[v['page']]
        c = collections.Counter(t for t, _ in find(p, known))
        for t, n in c.items(): per[t][sid] = n
    for r in sched:
        print(r['tag'].ljust(10), r['schedule'][:30].ljust(30), per.get(r['tag'], {}))
    missing = [r['tag'] for r in sched if r['tag'] not in per]
    print('not found on plans:', len(missing), missing)
