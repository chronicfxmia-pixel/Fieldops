"""Read equipment / air-device schedules: tag (TYPE-NO or single TAG col), schedule title, row text."""
import re, json, pymupdf

TAGW = re.compile(r'^[A-Z]{1,5}-?(?=[A-Z]?\d)[A-Z]?\d{0,3}(?:-\d{1,3})?[A-Z]?\d?$')

def _rows(words, x0, x1, y0, y1):
    ws = [w for w in words if x0 <= (w[0]+w[2])/2 <= x1 and y0 < w[1] < y1]
    ws.sort(key=lambda w: (round(w[1]/4), w[0]))
    rows = []
    for w in ws:
        if rows and abs(rows[-1][0] - w[1]) < 3: rows[-1][1].append(w)
        else: rows.append([w[1], [w]])
    return rows

def read(page):
    words = page.get_text("words")
    titles = [w for w in page.get_text("blocks") if 'SCHEDULE' in w[4].upper() and len(w[4]) < 90]
    out = []
    for nw in [w for w in words if w[4] in ('NO.', 'NO', 'TAG', 'MARK')]:
        # TYPE word immediately left on same line (ITEM TYPE/NO layout) or the TAG column itself
        tw = [w for w in words if w[4] == 'TYPE' and abs(w[1]-nw[1]) < 3 and 0 < nw[0]-w[2] < 60]
        if nw[4] in ('NO.', 'NO') and not tw: continue
        colx0 = tw[0][0]-4 if tw else nw[0]-30
        colx1 = nw[2]+8
        # schedule title = nearest title block above
        above = [t for t in titles if t[3] <= nw[1]+1 and nw[1]-t[3] < 120 and t[2] > colx0 and t[0] < colx0+1600]
        title = min(above, key=lambda t: (nw[1]-t[3], abs(t[0]-colx0)))[4].replace('\n', ' ').strip() if above else '?'
        # table right extent: words on the header row band
        y = nw[3] - 3
        empty = 0
        for ry, rw in _rows(words, colx0, colx1, y, y+900):
            txt = [w[4] for w in sorted(rw, key=lambda w: w[0])]
            if txt and txt[0].startswith(('NOTES', 'NOTE')): break
            tag = '-'.join(txt) if tw else txt[0]
            if not TAGW.match(tag.replace('--', '-')):
                empty += 1
                if empty > 2: break
                continue
            row = ' '.join(w[4] for w in sorted([w for w in words if abs(w[1]-ry) < 3 and w[0] > colx0-5], key=lambda w: w[0]))
            out.append(dict(tag=tag, schedule=title, row=row[:200], y=round(ry), x=round(colx0)))
    seen, res = set(), []
    for r in out:
        if r['tag'] in seen: continue
        seen.add(r['tag']); res.append(r)
    return res

if __name__ == '__main__':
    idx = json.load(open('out/worcester-sheets.json'))
    allr = []
    for s in ('M00.01', 'M00.02', 'M00.03'):
        v = idx[s]; p = pymupdf.open(v['file'])[v['page']]
        for r in read(p): r['sheet'] = s; allr.append(r)
    for r in allr: print(r['sheet'], r['tag'].ljust(10), r['schedule'][:45], '|', r['row'][:70])
    print(len(allr), 'tags')
    json.dump(allr, open('out/worcester-schedules.json', 'w'), indent=1)
