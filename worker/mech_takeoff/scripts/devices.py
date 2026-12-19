"""Air devices (diffusers, grilles, registers, disc valves) on plan pages.

Two ways a drawing tells you a device is there:
  1. an airflow callout next to it: '(250 CFM)', '20l/s', '430 m3/h', 'Q:45l/s'
  2. a device type tag from a schedule: 'CD-1', 'A-12x12', 'SL-4' (often with '(TYP.6)')
Which flow callouts mean ONE DEVICE differs per set (Kisii writes duct flow as 'Q:..' and grille flow bare),
so setup counts each callout style and asks; the runner counts only the chosen styles.
"""
import re, collections

UNIT = r'(?:CFM|cfm|l/s|L/s|m3/h|m³/h|m3/s)'
CLASSES = {   # class -> (example for the question, matcher on 'word + next word')
    'cfm': '"(250 CFM)" / "250 CFM"',
    'q_flow': '"Q:45l/s" / "Q=430 m3/h" (Q: prefix)',
    'flow': '"20l/s" / "430 m3/h" (no prefix)',
}
EXIST = re.compile(r'^\(?(ETR|E|EX|EXIST|EXISTING|RELOCATED|ER)\)?[.,]?$', re.I)
DEVICE_TAG = re.compile(r'^(?![A-Z]\d+-\d+$)[A-Z]{1,4}\d{0,2}(?:-[A-Z]{1,3})?(?:-?\d+)?(?:-?\d+[xX]\d+)?$')
NOT_TAG = {'VD', 'DN', 'UP', 'TO', 'BE', 'AT', 'OF', 'OR', 'IN', 'ON', 'BY', 'NEW', 'ETR', 'CFM', 'SA', 'RA', 'EA', 'OA', 'TYP', 'AND', 'THE', 'FOR', 'X', 'E', 'ER', 'M', 'W'}
DEVICE_SCHED = re.compile(r'DIFFUSER|GRILLE|REGISTER|AIR (DEVICE|DISTRIBUTION|INLET|OUTLET|TERMINAL)|DISC VALVE', re.I)

ABBR = r'(DV|SDV|EDV|CD|SD|RD|ED|SG|RG|EG|TG|LD|FD)'   # device abbreviations written on the symbol (disc valve, diffuser, grille)

def span_colours(page):
    out = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            for sp in l['spans']: out.append((sp['bbox'], sp['color']))
    return out

def colour_at(spans, box):
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    for bb, c in spans:
        if bb[0] - 1 <= cx <= bb[2] + 1 and bb[1] - 1 <= cy <= bb[3] + 1: return f'#{c:06x}'
    return None

def callouts(page):
    """every airflow callout on the page: (class, value_text, bbox)"""
    ws = page.get_text('words'); out = []; skip = set()
    for i, w in enumerate(ws):
        if i in skip: continue
        t = w[4]; nxt = ws[i + 1] if i + 1 < len(ws) else None
        same = nxt is not None and abs(nxt[1] - w[1]) < 3 and 0 <= nxt[0] - w[2] < 12
        txt, box = t, w[:4]
        if same and re.fullmatch(r'\(?' + UNIT + r'\)?[.,]?', nxt[4]) and re.search(r'\d$', t):
            txt = t + ' ' + nxt[4]; box = (w[0], min(w[1], nxt[1]), nxt[2], max(w[3], nxt[3])); skip.add(i + 1)
        m = re.fullmatch(r'\(?(Q\s*[:=])?\s*(\d[\d,.]*)\s*' + UNIT + r'\)?[.,]?', txt.replace(' ', '') if 'Q' in txt else txt)
        if not m: continue
        cls = 'q_flow' if m.group(1) else ('cfm' if re.search('cfm', txt, re.I) else 'flow')
        out.append((cls, txt, tuple(box)))
    return out

def census(pages):
    """callout counts per class over the plan pages, for the setup question"""
    c = collections.Counter()
    for p in pages:
        for cls, _, _ in callouts(p): c[cls] += 1
    return c

def _near(words, box, rx, ry):
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    return [w for w in words if abs((w[0] + w[2]) / 2 - cx) < rx and abs((w[1] + w[3]) / 2 - cy) < ry]

SIZETAG = re.compile(r'^[A-Z]{1,3}-\d{1,3}[xX]\d{1,3}$')   # 'A-12x12' = device type A, 12x12 neck

def dashed_boxes(page):
    """small dashed outlines (existing devices are drawn dashed)"""
    out = []
    for d in page.get_drawings():
        da = d.get('dashes') or ''
        if da and not da.startswith('[] ') and d['rect'].width < 60 and d['rect'].height < 60 and d['rect'].width > 6:
            out.append(d['rect'])
    return out

DEVWORDS = re.compile(r'diffuser|grille|register|louver|louvre|anemostat|kratk|czerpn|wyrzutn|zaw[oó]r|nawiewn|wywiewn|disc valve|valve|grill|air (?:inlet|outlet|terminal)|terminal', re.I)

def legend_types(ws):
    """'AN - anemostat nawiewny' / 'CD-1  CEILING DIFFUSER' lines -> device type prefixes, and the legend word boxes"""
    types, legend = set(), set()
    for i, w in enumerate(ws):
        t = w[4]
        if not re.fullmatch(r'[A-Z]{1,4}\d{0,2}(?:-[A-Z\d]+)*', t) or t in NOT_TAG: continue
        line = sorted([v for v in ws if abs(v[1] - w[1]) < 3 and 0 < v[0] - w[2] < 260], key=lambda v: v[0])
        txt = ' '.join(v[4] for v in line[:6])
        left = ' '.join(v[4] for v in sorted([v for v in ws if abs(v[1] - w[1]) < 3 and 0 < w[0] - v[2] < 200], key=lambda v: v[0]))
        sep = bool(line) and line[0][4] in ('-', '–', '=')
        if not (sep or re.search(r'\d', t)): continue          # 'AN - anemostat' or 'CD-1 CEILING DIFFUSER'; never a plain word
        if (line and DEVWORDS.search(txt)) or (DEVWORDS.search(left) and not re.search(r'wentylat|fan\b', left, re.I)):
            types.add(re.sub(r'-\d+$', '', t)); legend.add(i)
    return types, legend

def count(page, classes, sched_tags=(), tag_hits=(), equip_tags=()):
    """devices on one page. classes = callout styles that mean one device.
    Witnesses: an airflow callout, and a device type tag (from the schedule, the legend, or a type that sits on
    callouts elsewhere on the sheet). Both = HIGH, one = MEDIUM, a callout with no type = LOW."""
    ws = page.get_text('words')
    ltypes, legend = legend_types(ws)
    dboxes = dashed_boxes(page)
    allco = callouts(page)
    co = [c for c in allco if c[0] in classes]
    # a callout of another style (e.g. Kisii 'Q:60l/s') still marks a device when a device abbreviation sits on it ('DV' disc valve)
    used_ab = set()
    for c in allco:
        if c[0] in classes: continue
        ab = [w for w in _near(ws, c[2], 45, 16) if re.fullmatch(ABBR, w[4]) and tuple(w[:2]) not in used_ab]
        if ab:
            w = min(ab, key=lambda w: abs(w[0] - c[2][0]) + abs(w[1] - c[2][1])); used_ab.add(tuple(w[:2])); co.append(c)
    spans = span_colours(page)
    cols = {c[2]: colour_at(spans, c[2]) for c in co}
    coloured = len({v for v in cols.values() if v and v != '#000000'}) >= 2   # sheet shows systems by colour
    etr = {c[2]: any(EXIST.match(w[4]) for w in _near(ws, c[2], 70, 22)) for c in co}
    conv = {cls for cls in classes if sum(1 for c in co if c[0] == cls) >= 5 and
            sum(etr[c[2]] for c in co if c[0] == cls) >= 0.7 * sum(1 for c in co if c[0] == cls)}
    ctr = lambda b: ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
    def cand_type(box):
        cx, cy = ctr(box)
        c = [w for w in _near(ws, box, 80, 45) if w[4].strip('(),') not in NOT_TAG and DEVICE_TAG.match(w[4].strip('(),'))
             and not re.fullmatch(r'\d.*', w[4]) and re.search(r'\d|-', w[4]) and w[4] not in equip_tags]
        return min(c, key=lambda w: abs(ctr(w)[0] - cx) + abs(ctr(w)[1] - cy))[4].strip('(),') if c else ''
    # device type vocabulary for this sheet
    vocab = set(sched_tags) | {cand_type(c[2]) for c in co if not etr[c[2]]} - {''}
    is_type = lambda t: t not in equip_tags and t not in NOT_TAG and (t in vocab or SIZETAG.match(t) or
                        any(t == L or t.startswith(L + '-') for L in ltypes))
    inst = []   # (type, word, mult)
    seen = set()
    for tag, w, m in tag_hits: inst.append((tag, w, m)); seen.add((round(w[0]), round(w[1])))
    for i, w in enumerate(ws):
        t = w[4].strip('(),')
        if i in legend or (round(w[0]), round(w[1])) in seen or not is_type(t): continue
        inst.append((t, w, 1)); seen.add((round(w[0]), round(w[1])))
    devs, claimed = [], set()
    for cls, txt, box in co:
        cx, cy = ctr(box)
        dashed = any(abs((r.x0 + r.x1) / 2 - cx) < 70 and abs((r.y0 + r.y1) / 2 - cy) < 50 for r in dboxes)
        existing = etr[box] or cls in conv or dashed
        why = 'marked existing' if etr[box] else ('sheet marks this callout style existing' if cls in conv else ('dashed symbol' if dashed else ''))
        typ, kk = '', None
        if not existing:
            best = 1e9
            for k, (tag, w, m) in enumerate(inst):
                d = abs(ctr(w)[0] - cx) + abs(ctr(w)[1] - cy)
                if d < 100 and d < best and k not in claimed: typ, best, kk = tag, d, k
            if kk is not None: claimed.add(kk)
        if not typ and cls not in classes:
            ab = next((w[4] for w in _near(ws, box, 45, 16) if re.fullmatch(ABBR, w[4])), '')
            typ, kk = ab, None
        size = next((w[4] for w in _near(ws, box, 70, 22) if re.fullmatch(r'[Øø⌀]\d{2,4}|\d{2,4}[xX]\d{2,4}', w[4])), '')
        flow = re.search(r'\d[\d,.]*', txt).group()
        known = typ and (re.fullmatch(ABBR, typ) or typ in sched_tags or SIZETAG.match(typ) or any(typ == L or typ.startswith(L + '-') for L in ltypes))
        devs.append(dict(type=typ or ('(untagged, colour ' + cols[box] + ')' if coloured and cols[box] else '(untagged)'), system=('colour ' + cols[box]) if coloured and cols[box] else '', flow=flow + ' ' + re.search(UNIT, txt).group(), size=size, existing=existing,
                         mult=1, bbox=list(box), conf='HIGH' if known else 'LOW',
                         via=(f'airflow callout "{txt}" + type tag' if known else f'airflow callout "{txt}" + tag "{typ}" not in any device legend (may be a fan)' if typ else f'airflow callout "{txt}", no type tag') + (f' - existing: {why}' if existing else '')))
    for k, (tag, w, m) in enumerate(inst):
        if k in claimed: continue
        ex = any(EXIST.match(v[4]) for v in _near(ws, w[:4], 70, 22))
        below = [v for v in ws if 0 < v[1] - w[3] < 14 and abs(ctr(v)[0] - ctr(w)[0]) < 20 and re.fullmatch(r'\d{2,5}', v[4])]
        devs.append(dict(type=tag, flow=(below[0][4] + ' (unit per schedule)') if below else '', size=tag.split('-')[-1] if SIZETAG.match(tag) else '',
                         existing=ex, mult=m, bbox=list(w[:4]), conf='MEDIUM' if (tag in sched_tags or SIZETAG.match(tag) or any(tag == L or tag.startswith(L + '-') for L in ltypes)) else 'LOW',
                         via='type tag only' + (f' with (TYP.{m})' if m > 1 else '') + (' - marked existing' if ex else '')))
    return devs

def is_device_tag(tag, schedule_title=''):
    return bool(DEVICE_SCHED.search(schedule_title or '')) or bool(re.match(r'^(CD|EG|EL|RG|RL|SL|SG|RR|TG|SR|SD|RD|ED|LD|LG)-?\d', tag))
