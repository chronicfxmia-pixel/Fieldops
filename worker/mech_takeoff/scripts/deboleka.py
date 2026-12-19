"""Answer-key test: Deboleka milking hall (PL). Per-piece schedule on the sheets gives each element's
sheet-metal m2. Tool traces duct from its size labels (metric mode) and the totals are compared."""
import sys, re, json, collections, pymupdf
sys.path.insert(0, 'scripts'); import duct as D, network as N
D.METRIC = True; D.PPF = 304.8 / 100 * 72 / 25.4          # 'Skala 1:100'
SRC = sys.argv[1] if len(sys.argv) > 1 else 'test-drawings/deboleka/02 - Ventilation Drawings and Detailed Takeoff Schedules.pdf'
doc = pymupdf.open(SRC)
# --- answer key: schedule rows  TAG | description | qty | m2
key = []
for i, p in enumerate(doc):
    ls = [l.strip() for l in p.get_text().splitlines()]
    for k, l in enumerate(ls):
        m = re.match(r'^([A-Z]{1,2}\d)-\s?(\d{1,3})$', l)
        if m and k + 3 < len(ls) and re.match(r'^\d+$', ls[k+2]) and re.match(r'^\d+[.,]\d+$', ls[k+3]):
            desc = ls[k+1]; kind = ('duct' if re.match(r'Kana', desc) else 'fitting' if re.search(r'Kolano|Tr.jnik|Redukcja|Odsadzka|Czw.rnik|Z..czka|Nypel|Mufa|Za.lepka', desc)
                                     else 'other')
            key.append(dict(sheet=i+1, tag=f'{m.group(1)}-{m.group(2)}', desc=desc, qty=int(ls[k+2]), m2=float(ls[k+3].replace(',', '.')), kind=kind))
by = collections.defaultdict(float)
for r in key: by[(r['sheet'], r['kind'])] += r['m2']
print('ANSWER KEY rows', len(key), {f'p{k[0]} {k[1]}': round(v, 2) for k, v in sorted(by.items())})
# --- tool
res_all = {}
for i, p in enumerate(doc):
    cols = collections.Counter()
    for d in p.get_drawings():
        c = tuple(round(x, 2) for x in (d.get('color') or ()))
        if c and len(set(c)) > 1: cols[(round(d.get('width') or 0, 2), c)] += len(d['items'])
    styles = [st for st, n in cols.most_common(6) if n > 100]
    best = {}
    for st in styles:
        res, ppf, (H, V) = D.run_sheet(p, st)
        for x in res:
            k = tuple(round(v) for v in x['bbox'])
            if x['lf'] and (k not in best or not best[k]['lf']): best[k] = dict(x, style=st)
            best.setdefault(k, dict(x, style=st))
    tr = [x for x in best.values() if x['lf']]
    m2 = sum(((3.1416*x['mm'][0] if x['shape'] == 'round' else 2*sum(x['mm'])) / 1000) * x['lf'] * 0.3048 for x in tr)
    res_all[i+1] = dict(styles=styles, labels=len(best), traced=len(tr), m=round(sum(x['lf'] for x in tr)*0.3048, 1), m2=round(m2, 2),
                        misses=[x['text'] + ' | ' + x['why'][:40] for x in best.values() if not x['lf']])
    print(f"sheet {i+1}: styles {styles} | labels {len(best)} traced {len(tr)} | {res_all[i+1]['m']} m, {res_all[i+1]['m2']} m2"
          f" vs schedule duct {by[(i+1,'duct')]:.2f} m2 (+fittings {by[(i+1,'fitting')]:.2f})")
json.dump(dict(key=key, tool=res_all), open('out/deboleka-result.json', 'w', encoding='utf-8'), indent=1, ensure_ascii=False)

# --- tag mode: the plan shows piece tags (N1-11) next to each duct; the schedule gives the tag's size
print('\nTAG MODE')
sizes = {}
for r in key:
    m = re.search(r'SPR-C-(\d{2,4})-(\d{2,5})', r['desc']) or re.search(r'(\d{2,4})\s?[xX]\s?(\d{2,4})\s?-\s?(\d{2,5})', r['desc'])
    if r['kind'] == 'duct' and m:
        if 'SPR' in r['desc']: sizes[(r['sheet'], r['tag'])] = ('round', int(m.group(1)), int(m.group(1)), int(m.group(2)) * r['qty'])
        else: sizes[(r['sheet'], r['tag'])] = ('rect', int(m.group(1)), int(m.group(2)), int(m.group(3)) * r['qty'])
D.METRIC = False   # tag labels are built here, not read as sizes
tot_tool = tot_key = 0; rows = []
for i, p in enumerate(doc):
    ws = p.get_text('words'); labs = []
    for w in ws:
        m = re.match(r'^([A-Z]{1,2}\d)-(\d{1,3})$', w[4])
        if not m or (i+1, w[4]) not in sizes: continue
        sh, a, b, L = sizes[(i+1, w[4])]
        vert = (w[3]-w[1]) > (w[2]-w[0]) * 1.3
        labs.append(dict(text=w[4], w=a/25.4, d=b/25.4, shape=sh, riser=False, system='?', vert=vert, x=(w[0]+w[2])/2, y=(w[1]+w[3])/2, bbox=list(w[:4]), key_mm=L))
    D.METRIC = True; leaders = D.leader_lines(p); D.METRIC = False   # tags hang off coloured leaders
    for l in labs: l['tip'] = D.leader_tip(l['bbox'], leaders)
    styles = [(0.71, (0.0, 1.0, 0.75)), (0.71, (1.0, 0.62, 0.5)), (0.71, (0.0, 0.0, 1.0)), (0.71, (1.0, 0.0, 1.0)), (0.71, (1.0, 0.0, 0.0)), (0.71, (0.87, 0.87, 0.0))]
    # trace every tag on its own (no claiming), then tags that land on the SAME drawn run share it:
    # the run is cut halfway between neighbouring tags (tag position = arrow tip, else label centre)
    seen = set(); ppi = D.PPF / 12; hits = []
    for st in styles:
        H, V = D.segments(p, *st)
        for l in labs:
            if l['text'] in seen: continue
            pcs, _ = D.trace(H, V, l, ppi, {})
            if pcs and pcs != 'dup':
                seen.add(l['text']); o, c1, c2, lo, hi = pcs[0]
                pt = l['tip'] or (l['x'], l['y']); pos = pt[0] if o == 'H' else pt[1]
                hits.append(dict(l=l, o=o, c1=c1, c2=c2, lo=lo, hi=hi, pos=min(max(pos, lo), hi)))
    groups = []
    for h in hits:
        g = next((g for g in groups if g[0]['o'] == h['o'] and abs(g[0]['c1'] - h['c1']) < 1 and abs(g[0]['c2'] - h['c2']) < 1
                  and min(g[0]['hi'], h['hi']) - max(g[0]['lo'], h['lo']) > 0.5 * min(g[0]['hi'] - g[0]['lo'], h['hi'] - h['lo'])), None)
        (g.append(h) if g else groups.append([h]))
    for g in groups:
        lo, hi = min(h['lo'] for h in g), max(h['hi'] for h in g); g.sort(key=lambda h: h['pos'])
        cuts = [lo] + [(g[k]['pos'] + g[k+1]['pos']) / 2 for k in range(len(g) - 1)] + [hi]
        for k, h in enumerate(g):
            l = h['l']
            rows.append(dict(sheet=i+1, tag=l['text'], key_m=l['key_mm']/1000, tool_m=(cuts[k+1] - cuts[k])/D.PPF*0.3048,
                             size=f"{l['shape']} {round(l['w']*25.4)}", shared=len(g)))
    print(f"sheet {i+1}: {len(labs)} duct tags on the plan, {len(seen)} traced")
ok = [r for r in rows if abs(r['tool_m'] - r['key_m']) <= max(0.15, 0.15*r['key_m'])]
print(f"{len(rows)} pieces traced; {len(ok)} within 15% / 0.15 m of the schedule length")
print('sum schedule length of traced pieces', round(sum(r['key_m'] for r in rows), 1), 'm | tool', round(sum(r['tool_m'] for r in rows), 1), 'm')
for r in rows[:15]: print('  ', r['tag'], r['size'], 'key', round(r['key_m'], 2), 'tool', round(r['tool_m'], 2))
json.dump(rows, open('out/deboleka-tags.json', 'w', encoding='utf-8'), indent=1)
