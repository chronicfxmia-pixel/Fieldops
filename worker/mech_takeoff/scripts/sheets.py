"""Build the current mechanical sheet set: base drawings + later addenda that reissue sheets."""
import re, sys, json, pymupdf

SID = re.compile(r'Job Number\s+(M[\d.]+[A-Z]?)\s+(.+?)\s+\d{6}\.\d{3}', re.S)

def sheet_id(page):
    r = page.rect
    if r.width < 1500: return None
    tb = page.get_text(clip=pymupdf.Rect(r.x1*0.85, r.y1*0.75, r.x1, r.y1))
    m = SID.search(re.sub(r'\s+', ' ', tb))
    return (m.group(1), m.group(2).strip()) if m else None

def index(files):
    """files in issue order; later issues replace earlier sheets. returns {id: (file, page, title, issue)}"""
    cur = {}
    for issue, f in files:
        d = pymupdf.open(f)
        for i, p in enumerate(d):
            s = sheet_id(p)
            if s: cur[s[0]] = dict(file=f, page=i, title=s[1], issue=issue)
    return dict(sorted(cur.items()))

if __name__ == '__main__':
    base = 'test-drawings/worcester-south-division/'
    files = [('CD', base+'drawings.pdf')] + [(f'ADD{n}', base+f'addenda/8612-1-F6-Addendum-{n}.pdf') for n in (5, 7, 9)]
    idx = index(files)
    for k, v in idx.items(): print(k, v['issue'], v['page']+1, v['title'])
    json.dump(idx, open('out/worcester-sheets.json', 'w'), indent=1)
