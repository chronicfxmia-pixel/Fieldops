"""Duct takeoff for any set, from the profile setup.py wrote:   py scripts/job.py OUT/JOB [--rules config/X.json]

Per plan page, in its mode:
  labels - every size label (imperial or metric) is traced to its drawn duct on each candidate line style;
           a metric label only traces duct of its own text colour. Sizes carry along same-width runs.
  tags   - piece tags (N1-11) are looked up in the drawing's own schedule (ZESTAWIENIE) for size; the tag's
           leader is followed to the duct; tags on one drawn run share it, cut halfway between them.
Outputs in OUT/JOB:  takeoff.xlsx (Summary, Duct by size, Every label, Rules), viewer.html (click a row ->
drawing with the measured duct marked), duct.json.
Confidence: MEDIUM = measured from its own label/tag; LOW = size carried along the run, scale measured
from the duct, or gauge assumed. Measured quantities are never HIGH."""
import sys, os, re, json, base64, collections, math, pymupdf
sys.path.insert(0, os.path.dirname(__file__)); import duct as D, network as N, schedules as SC, tags as TG, devices as V
LB_SF = {26: 0.906, 24: 1.156, 22: 1.406, 20: 1.656, 18: 2.156}
def default_gauge(w_in): return 26 if w_in <= 12 else 24 if w_in <= 30 else 22 if w_in <= 54 else 20 if w_in <= 84 else 18
def perim_m(shape, w_in, d_in): return (3.1416*w_in if shape == 'round' else 2*(w_in + d_in)) * 0.0254
TAG = re.compile(r'^([A-Z]{1,2}\d{1,2})-\s?(\d{1,3})$')

def schedule(doc):
    """tag -> (shape, w_mm, d_mm, length_mm) from ZESTAWIENIE-style rows: TAG | description | qty | m2"""
    out = {}
    for p in doc:
        ls = [l.strip() for l in p.get_text().splitlines()]
        for k, l in enumerate(ls):
            m = TAG.match(l)
            if not (m and k + 2 < len(ls) and re.match(r'^\d+$', ls[k+2])): continue
            desc, qty = ls[k+1], int(ls[k+2])
            r = re.search(r'SPR-C-(\d{2,4})-(\d{2,5})', desc)
            q = re.search(r'(\d{2,4})\s?[xX]\s?(\d{2,4})\s?-\s?(\d{2,5})', desc)
            if r and re.match(r'Kana', desc): out[f'{m.group(1)}-{m.group(2)}'] = ('round', int(r.group(1)), int(r.group(1)), int(r.group(2)) * qty, desc)
            elif q and re.match(r'Kana', desc): out[f'{m.group(1)}-{m.group(2)}'] = ('rect', int(q.group(1)), int(q.group(2)), int(q.group(3)) * qty, desc)
    return out

def run_labels(p, plan, prof):
    D.METRIC = plan['units'] == 'metric'; D.BARE = prof['bare_sizes']
    best = {}; nets = []; fits = []
    for st in plan['styles']:
        st = (st[0], tuple(st[1]))
        res, ppf, (H, V) = D.run_sheet(p, st)
        P, size, F, net = N.build(p, res, H, V, ppf)
        if 'sym' not in locals(): sym = device_symbols(p)
        try: F = [f for f in F if f['kind'] != 'elbow'] + N.elbows(p, P, net, st)
        except TypeError: F = [f for f in F if f['kind'] != 'elbow'] + N.elbows(p, P, net)
        def real(f):
            wa = N.width(P[f['a']]); x, y = f['at']
            if any(r.x0 - 2 <= x <= r.x1 + 2 and r.y0 - 2 <= y <= r.y1 + 2 for r in sym): return False   # inside a diffuser / grille symbol
            if f['kind'] == 'elbow' and f.get('r', 0) < 0.6 * wa: return False                        # small fillet where a branch leaves a main
            return True
        for f in F:
            if not real(f): continue
            if any(g['kind'] == f['kind'] and math.dist(g['at'], f['at']) < 8 for g in fits): continue
            sz = size.get(f['a']); wa = N.width(P[f['a']]) / (ppf / 12)
            wb = N.width(P[f['b']]) / (ppf / 12) if f.get('b') is not None else wa
            fits.append(dict(kind=f['kind'], at=[round(f['at'][0], 1), round(f['at'][1], 1)], size=sz[0] if sz else '',
                             w=sz[1] if sz else round(wa), d=sz[2] if sz else None, shape=sz[3] if sz else 'rect', system=sz[4] if sz else '?',
                             w_other=round(wb, 1), sized=bool(sz)))
        for x in res:
            k = tuple(round(v) for v in x['bbox'])
            if x['lf'] and (k not in best or not best[k]['lf']): best[k] = x
            best.setdefault(k, x)
        for i in net:
            if i in size and size[i][5] != 'label':
                o, c1, c2, lo, hi = P[i]
                nets.append(dict(text=size[i][0], w=size[i][1], d=size[i][2], shape=size[i][3], lf=(hi - lo) / ppf, how='carried', pieces=[[o, c1, c2, lo, hi]], system=size[i][4]))
    D.BARE = False
    sysname = lambda x: x.get('system') if x.get('system') not in (None, '?') else ('colour ' + '#%02x%02x%02x' % tuple(int(v*255) for v in x['colour']) if x.get('colour') else '?')
    rows = [dict(text=x['text'], w=x['w'], d=x['d'], shape=x['shape'], lf=x['lf'], why=x['why'], bbox=x['bbox'], pieces=x['pieces'],
                 lined_in=x.get('lined_in'), how='label', system=sysname(x)) for x in best.values()]
    FITS.extend(dict(f, pdf=plan['pdf'], page=plan['page'], scope=plan['scope']) for f in fits)
    return rows + nets

FITS = []

def device_symbols(p):
    """small square outlines with a cross or curves inside = diffuser / grille symbols"""
    out = []
    for d in p.get_drawings():
        r = d['rect']
        if 8 < r.width < 60 and 8 < r.height < 60 and 0.75 < r.width / r.height < 1.33 and any(it[0] in ('re', 'qu') for it in d['items']):
            out.append(r)
    return out

def fitting_qty(f):
    """sheet-metal area of one fitting from standard proportions (ASSUMED geometry, SMACNA-style):
    rect elbow centreline radius = 1.0 W, round elbow 1.5 D; transition length 2.5 x the width change (about 15 deg each side), min 12";
    tap = a 6" collar of the branch. Depth unknown -> assumed equal to width."""
    w = f['w']; d = f['d'] or w; rnd = f['shape'] == 'round'
    per_in = 3.1416 * w if rnd else 2 * (w + d)
    if f['kind'] == 'elbow': L = 3.1416 / 2 * (1.5 * w if rnd else w)
    elif f['kind'] == 'transition': L = max(12, 2.5 * abs(w - f['w_other'])); per_in = (per_in + (3.1416 * f['w_other'] if rnd else 2 * (f['w_other'] + d))) / 2
    else: L = 6
    m2 = per_in * L * 0.0254 * 0.0254
    g = default_gauge(max(w, d)); return m2, m2 * 10.7639 * LB_SF[g], g, L

def run_tags(p, plan, sched):
    D.METRIC = True; leaders = D.leader_lines(p); D.METRIC = False
    ppi = D.scale_pt_per_ft(p) / 12; ppf = ppi * 12
    labs = []
    for w in p.get_text('words'):
        if not TAG.match(w[4]) or w[4] not in sched: continue
        sh, a, b, L, desc = sched[w[4]]
        labs.append(dict(text=w[4], w=a/25.4, d=b/25.4, shape=sh, riser=False, system='?', vert=(w[3]-w[1]) > (w[2]-w[0]) * 1.3,
                         x=(w[0]+w[2])/2, y=(w[1]+w[3])/2, bbox=list(w[:4]), key_m=L/1000, desc=desc))
    for l in labs: l['tip'] = D.leader_tip(l['bbox'], leaders)
    seen = set(); hits = []
    for st in plan['styles']:
        H, V = D.segments(p, st[0], tuple(st[1]))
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
    rows = []
    for g in groups:
        lo, hi = min(h['lo'] for h in g), max(h['hi'] for h in g); g.sort(key=lambda h: h['pos'])
        cuts = [lo] + [(g[k]['pos'] + g[k+1]['pos']) / 2 for k in range(len(g) - 1)] + [hi]
        for k, h in enumerate(g):
            l = h['l']; piece = [h['o'], h['c1'], h['c2'], cuts[k], cuts[k+1]]
            rows.append(dict(text=f"{l['text']} {l['shape']} {round(l['w']*25.4)}", w=l['w'], d=l['d'], shape=l['shape'], lf=(cuts[k+1] - cuts[k]) / ppf,
                             why=f"tag {l['text']} -> schedule '{l['desc'][:40]}', leader followed" + (f'; run shared by {len(g)} tags, cut between them' if len(g) > 1 else ''),
                             bbox=l['bbox'], pieces=[piece], how='tag', key_m=l['key_m'], system=l['text'].split('-')[0]))
    for l in labs:
        if l['text'] not in seen:
            rows.append(dict(text=f"{l['text']} {l['shape']} {round(l['w']*25.4)}", w=l['w'], d=l['d'], shape=l['shape'], lf=None,
                             why='tag found, but no drawn duct at its leader', bbox=l['bbox'], pieces=[], how='tag', key_m=l['key_m'], system=l['text'].split('-')[0]))
    return rows

EQUIP = re.compile(r'^(AHU|RTU|FCU?|VAV|EVAV|EF|SF|RF|HP|CU|ACCU|ERV|HRV|DOAS|VRF|UH|CUH|MAU|KEF|BC|EG|EL|RG|RL|SL|SG|CD|ER|TG|NW|CW|PTC)-?\d')

def equipment(prof, docs):
    """schedule tags (TYPE/NO, TAG, MARK tables on any page) counted on the plan pages. If no schedule table
    is found, equipment-looking tags on the plans are counted on their own, LOW."""
    known = {}
    for f in prof['pdfs']:
        doc = docs.setdefault(f, pymupdf.open(f))
        for i, p in enumerate(doc):
            try: rows = SC.read(p)
            except Exception: rows = []
            for r in rows: known.setdefault(r['tag'], dict(schedule=r['schedule'], row=r['row'], where=f"{os.path.basename(f)} p{i+1}"))
            # schedules with other headers (UNIT, DESIGNATION...): equipment-style tags on a page with a SCHEDULE title
            t = p.get_text()
            if re.search(r'\bSCHEDULE\b', t):
                titles = [l.strip() for l in t.splitlines() if re.search(r'\bSCHEDULE\b', l) and len(l) < 90]
                for w in p.get_text('words'):
                    tg = w[4].strip('(),')
                    if EQUIP.match(tg) and SC.TAGW.match(tg) and not TAG.match(tg) and re.search(r'\d$', tg):
                        known.setdefault(tg, dict(schedule=titles[0] if titles else 'schedule page', row='', where=f"{os.path.basename(f)} p{i+1} (tag on a schedule page)"))
    counts = collections.defaultdict(lambda: dict(n=0, where=[]))
    for plan in prof['plans']:
        if plan['scope'] != 'new': continue
        p = docs[plan['pdf']][plan['page'] - 1]; allw = p.get_text('words')
        def in_note(w):   # a tag inside a sentence of note text is a mention, not an item on the plan
            return sum(1 for v in allw if abs(v[1] - w[1]) < 2 and abs(v[0] - w[0]) < 300 and v is not w and re.fullmatch(r'[A-Za-z]{3,}[.,]?', v[4])) >= 2
        if known:
            for tag, w, m in TG.find(p, set(known)):
                if '-' in w[4] and in_note(w): continue      # stacked hex tags ('RTU' over '3') are symbols, never note text
                c = counts[tag]; c['n'] += m; c['where'].append(dict(page=plan['page'], pdf=plan['pdf'], bbox=list(w[:4]), mult=m))
        else:
            for w in p.get_text('words'):
                t = w[4].strip('(),')
                if EQUIP.match(t) and not TAG.match(t) and not in_note(w):
                    c = counts[t]; c['n'] += 1; c['where'].append(dict(page=plan['page'], pdf=plan['pdf'], bbox=list(w[:4]), mult=1))
    out = []
    for tag in sorted(set(counts) | set(known)):
        c = counts.get(tag, dict(n=0, where=[])); k = known.get(tag)
        conf = ('HIGH' if all(x['mult'] == 1 for x in c['where']) else 'MEDIUM') if k and c['n'] else 'LOW'
        note = (f"scheduled ({k['where']}), found {c['n']}x on the plans" if k else 'on the plans, no schedule table found - check it is equipment') + \
               ('; includes (TYP.N) multipliers' if any(x['mult'] > 1 for x in c['where']) else '') + ('' if c['n'] or not k else '; NOT FOUND on any plan page')
        out.append(dict(tag=tag, count=c['n'], schedule=k['schedule'] if k else '', row=k['row'] if k else '', conf=conf, note=note, where=c['where']))
    print(f"equipment: {len(known)} scheduled tag(s), {sum(1 for e in out if e['count'])} found on the plans, {sum(e['count'] for e in out)} items")
    return out

def air_devices(prof, docs, eq):
    """diffusers / grilles / registers: one per airflow callout of the chosen style, plus scheduled device type
    tags with no callout beside them. Existing (ETR, dashed, or the sheet's existing convention) listed apart."""
    classes = prof.get('device_classes')
    plans = [pl for pl in prof['plans'] if pl['scope'] == 'new']
    if classes is None:   # profile made before setup asked about devices
        import setup as S
        classes = S.default_device_classes(V.census([docs[pl['pdf']][pl['page'] - 1] for pl in plans]))
    dtags = {e['tag'] for e in eq if V.is_device_tag(e['tag'], e['schedule'])}
    rows = []
    for pl in plans:
        p = docs[pl['pdf']][pl['page'] - 1]
        hits = list(TG.find(p, dtags)) if dtags else []
        for d in V.count(p, set(classes), dtags, hits, {e['tag'] for e in eq} - dtags):
            d.update(pdf=pl['pdf'], page=pl['page']); rows.append(d)
    new = [d for d in rows if not d['existing']]
    print(f"air devices ({'+'.join(classes) or 'type tags only'}): {sum(d['mult'] for d in new)} new, "
          f"{sum(d['mult'] for d in rows if d['existing'])} existing")
    return rows, classes, dtags

def rkey(pdf, page, text, bbox):
    return f"{os.path.basename(pdf)}|{page}|{text}|{int(bbox[0]) if bbox else 0}|{int(bbox[1]) if bbox else 0}"

def per_m(r):
    li = r.get('lined_in') or 0; w, d = r['w'] + li, r['d'] + li
    g = default_gauge(max(w, d) if r['shape'] == 'rect' else w)
    pm = perim_m(r['shape'], w, d); return pm, pm * 10.7639 * LB_SF[g], g

def apply_review(out, dv, path):
    """estimator decisions exported from the viewer: ok / no / edit with a value (m for duct, EA for devices)"""
    R = json.load(open(path, encoding='utf-8')); n = 0
    for r in out:
        x = R.get(rkey(r['pdf'], r['page'], r['text'], r.get('bbox')))
        if not x: continue
        n += 1
        if x['s'] == 'no': r.update(m=0, m2=0, lb=0, conf='CHECKED', why=r.get('why', '') + ' | estimator: not duct / not counted')
        elif x['s'] == 'edit':
            pm, lbm, g = per_m(r); m = float(x['v'])
            r.update(m=m, lf=m / 0.3048, m2=pm * m, lb=lbm * m, gauge=g, conf='CHECKED', why=r.get('why', '') + f' | estimator set {m:.2f} m' + (' (measured on the viewer)' if x.get('how') == 'measure' else ''))
        elif x['s'] == 'ok' and r.get('m'): r.update(conf='CHECKED', why=r.get('why', '') + ' | estimator accepted')
    for d in dv:
        x = R.get(rkey(d['pdf'], d['page'], d['type'], d['bbox']))
        if not x: continue
        n += 1
        if x['s'] == 'no': d.update(mult=0, conf='CHECKED', via=d['via'] + ' | estimator: not a device')
        elif x['s'] == 'edit': d.update(mult=int(float(x['v'])), conf='CHECKED', via=d['via'] + f" | estimator set {int(float(x['v']))}")
        elif x['s'] == 'ok': d.update(conf='CHECKED', via=d['via'] + ' | estimator accepted')
    print(f'review: {n} estimator decision(s) applied from {path}')
    return n

def insulation(out, rules):
    """duct outside surface by system; treatment from the rules file (project spec) or 'check the spec'."""
    sysrules = (rules or {}).get('insulation', {}).get('systems', {})
    agg = collections.defaultdict(lambda: dict(m=0, m2=0, n=0))
    for r in out:
        if r.get('m') and r['scope'] == 'new':
            a = agg[r.get('system') or '?']; a['m'] += r['m']; a['m2'] += r['m2']; a['n'] += 1
    rows = []
    for sysw, a in sorted(agg.items(), key=lambda kv: -kv[1]['m2']):
        ru = sysrules.get(sysw)
        rows.append(dict(system=sysw, m=round(a['m'], 1), duct_m2=round(a['m2'], 1), treatment=ru['treat'] if ru else 'check the spec (no insulation rule for this system)',
                         what=ru['what'] if ru else '', conf=ru['conf'] if ru else 'LOW', cite=ru['cite'] if ru else ''))
    return rows

def run(jobdir, rules_path=None, review_path=None):
    prof = json.load(open(os.path.join(jobdir, 'profile.json')))
    rules = json.load(open(rules_path)) if rules_path else None
    D.PPF = prof.get('scale_ppf'); docs = {}; out = []
    for plan in prof['plans']:
        doc = docs.setdefault(plan['pdf'], pymupdf.open(plan['pdf'])); p = doc[plan['page'] - 1]
        D.ONE_WALL = plan['mode'] != 'tags'
        rows = run_tags(p, plan, schedule(doc)) if plan['mode'] == 'tags' else run_labels(p, plan, prof)
        D.ONE_WALL = True
        for r in rows: r.update(pdf=plan['pdf'], page=plan['page'], scope=plan['scope'])
        out += rows
        tr = [r for r in rows if r['lf'] and r['how'] != 'carried']
        print(f"{os.path.basename(plan['pdf'])[:30]} p{plan['page']} [{plan['mode']}/{plan['units']}]: {len(tr)} of {sum(1 for r in rows if r['how'] != 'carried')} traced,"
              f" {sum(r['lf'] for r in rows if r['lf'])*0.3048:.1f} m")
    # quantities
    for r in out:
        if not r['lf']: continue
        li = r.get('lined_in') or 0; w, d = r['w'] + li, r['d'] + li
        r['m'] = r['lf'] * 0.3048; r['m2'] = perim_m(r['shape'], w, d) * r['m']
        g = default_gauge(max(w, d) if r['shape'] == 'rect' else w); r['gauge'] = g
        r['lb'] = r['m2'] * 10.7639 * LB_SF[g]
        r['conf'] = 'MEDIUM' if r['how'] in ('label', 'tag') and not prof.get('scale_ppf') else 'LOW'
    fits = [f for f in FITS if f['scope'] == 'new']
    for f in fits: f['m2'], f['lb'], f['gauge'], f['len_in'] = fitting_qty(f)
    eq = equipment(prof, docs); ins = insulation(out, rules)
    dv, dcls, dtags = air_devices(prof, docs, eq)
    eq = [e for e in eq if e['tag'] not in dtags]          # device types are counted on the Air devices sheet
    nrev = apply_review(out, dv, review_path) if review_path else 0
    if nrev: ins = insulation(out, rules)
    json.dump(dict(profile=prof, rows=out, equipment=eq, insulation=ins, devices=dv, device_classes=dcls, fittings=fits), open(os.path.join(jobdir, 'duct.json'), 'w', encoding='utf-8'), indent=1, default=float)
    write_excel(jobdir, prof, out, eq, ins, dv, dcls, fits); write_viewer(jobdir, prof, out, docs, eq, dv, fits)
    if fits: print(f"fittings: {dict(collections.Counter(f['kind'] for f in fits))} | {sum(f['m2'] for f in fits):,.1f} m2, {sum(f['lb'] for f in fits):,.0f} lb (geometry ASSUMED)")
    for scope in ('new', 'removal'):
        s = [r for r in out if r.get('m') and r['scope'] == scope]
        if s: print(f"{scope.upper()}: {sum(r['m'] for r in s):,.1f} m | {sum(r['m2'] for r in s):,.1f} m2 | {sum(r['lb'] for r in s):,.0f} lb (gauge assumed)")
    print('->', os.path.join(jobdir, 'takeoff.xlsx'), '|', os.path.join(jobdir, 'viewer.html'))

def write_excel(jobdir, prof, out, eq=(), ins=(), dv=(), dcls=(), fits=()):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill
    fill = {'CHECKED': 'BDD7EE', 'HIGH': 'C6EFCE', 'MEDIUM': 'FFF2CC', 'LOW': 'F8CBAD', 'MISS': 'D9D9D9'}
    wb = Workbook(); ws = wb.active; ws.title = 'Summary'
    tot = [r for r in out if r.get('m') and r['scope'] == 'new']
    for row in [['Mechanical duct takeoff'], [], ['Plan pages', len(prof['plans'])],
                ['Labels / tags read', sum(1 for r in out if r['how'] != 'carried')],
                ['Traced to a drawn duct', sum(1 for r in out if r['how'] != 'carried' and r['lf'])],
                ['Duct length (m)', round(sum(r['m'] for r in tot), 1)], ['Duct surface (m2)', round(sum(r['m2'] for r in tot), 1)],
                ['Sheet metal (lb, gauge ASSUMED)', round(sum(r['lb'] for r in tot))],
                ['Scale', f"measured from drawn duct: {prof['scale_ppf']} pt/ft (title block disagreed)" if prof.get('scale_ppf') else 'from each title block'],
                ['Checked by the estimator (viewer review)', sum(1 for r in out if r.get('conf') == 'CHECKED') + sum(1 for d in dv if d.get('conf') == 'CHECKED')],
                [], ['Confidence', 'MEDIUM = measured from its own label/tag; LOW = carried along the run, measured scale, or assumed. Nothing measured is HIGH. Counts (air devices) can be HIGH when two sources agree. CHECKED = the estimator accepted, rejected or set it in the viewer.']]:
        ws.append(row)
    ws['A1'].font = Font(bold=True, size=14)
    s2 = wb.create_sheet('Duct by size'); s2.append(['Scope', 'Size', 'Shape', 'Length m', 'Surface m2', 'Gauge (ASSUMED)', 'lb', 'Pieces', 'Confidence'])
    agg = collections.defaultdict(lambda: dict(m=0, m2=0, lb=0, n=0, low=0))
    for r in out:
        if not r.get('m'): continue
        k = (r['scope'], re.sub(r'^[A-Z]{1,2}\d{1,2}-\d{1,3} ', '', r['text']), r['shape'], r['gauge'])
        a = agg[k]; a['m'] += r['m']; a['m2'] += r['m2']; a['lb'] += r['lb']; a['n'] += 1; a['low'] += r['conf'] == 'LOW'; a['chk'] = a.get('chk', 0) + (r['conf'] == 'CHECKED')
    for k, a in sorted(agg.items(), key=lambda kv: -kv[1]['m2']):
        c = 'LOW' if a['low'] > a['n'] / 2 else 'CHECKED' if a.get('chk') == a['n'] else 'MEDIUM'
        s2.append([k[0], k[1], k[2], round(a['m'], 2), round(a['m2'], 2), k[3], round(a['lb'], 1), a['n'], c])
        s2.cell(s2.max_row, 9).fill = PatternFill('solid', fgColor=fill[c])
    s3 = wb.create_sheet('Every label'); s3.append(['File', 'Page', 'Label / tag', 'How', 'Length m', 'Schedule m', 'Surface m2', 'Confidence', 'Why'])
    for r in out:
        c = r.get('conf') or 'MISS'
        s3.append([os.path.basename(r['pdf']), r['page'], r['text'], r['how'], round(r['m'], 2) if r.get('m') else None,
                   round(r['key_m'], 2) if r.get('key_m') else None, round(r['m2'], 2) if r.get('m2') else None, c, r.get('why', '')])
        s3.cell(s3.max_row, 8).fill = PatternFill('solid', fgColor=fill[c])
    def colour(sh, col, c):
        if c in fill: sh.cell(sh.max_row, col).fill = PatternFill('solid', fgColor=fill[c])
    se = wb.create_sheet('Equipment', 1); se.append(['Tag', 'Count', 'Schedule', 'Schedule row', 'Confidence', 'Notes'])
    for e in eq:
        se.append([e['tag'], e['count'], e['schedule'], e['row'], e['conf'], e['note']]); colour(se, 5, e['conf'])
    sd = wb.create_sheet('Air devices', 2)
    sd.append(['Status', 'Type', 'Qty', 'Unit', 'Airflows seen', 'Neck size', 'Confidence', 'Pages', 'How found'])
    agg = collections.OrderedDict()
    for d in sorted(dv, key=lambda d: (d['existing'], d['type'].startswith('(untagged'), d['type'])):
        k = ('EXISTING (not priced)' if d['existing'] else 'NEW', d['type'])
        a = agg.setdefault(k, dict(n=0, pages=set(), via=collections.Counter(), conf=set(), flows=[], size=d['size'] if V.SIZETAG.match(d['type']) else ''))
        a['n'] += d['mult']; a['conf'].add(d['conf']); a['flows'].append(d['flow'].split(' (')[0]) if d['flow'] else None
        a['pages'].add(f"{os.path.basename(d['pdf'])[:24]} p{d['page']}"); a['via'][re.sub(r'"[^"]*"', '', d['via']).replace('  ', ' ')] += d['mult']
    for k, a in agg.items():
        c = 'LOW' if 'LOW' in a['conf'] else 'MEDIUM' if 'MEDIUM' in a['conf'] else 'HIGH' if 'HIGH' in a['conf'] else 'CHECKED'
        fl = sorted(set(a['flows']), key=lambda f: float(re.match(r'[\d.]+', f.replace(',', '')).group()) if re.match(r'[\d.]', f) else 0)
        sd.append([k[0], k[1], a['n'], 'EA', ', '.join(fl[:12]) + (' ...' if len(fl) > 12 else ''), a['size'], c, ', '.join(sorted(a['pages'])),
                   '; '.join(f'{n}x {v}' for v, n in a['via'].most_common())]); colour(sd, 7, c)
    sd.append([])
    sd.append(['Rule', f"one device per airflow callout of style: {', '.join(V.CLASSES[c] for c in dcls) or 'none'}; plus scheduled device type tags with no callout beside them. "
               "HIGH = callout and a type tag from the legend/schedule agree; MEDIUM = one of them; LOW = untagged, or a tag not in any device legend (may be a fan). Devices with neither a callout nor a tag are NOT counted."])
    sf = wb.create_sheet('Fittings', 3)
    sf.append(['Fitting', 'Size', 'Shape', 'Qty', 'Unit', 'Sheet metal m2 (ASSUMED shape)', 'lb (gauge ASSUMED)', 'Confidence', 'Notes'])
    fa = collections.OrderedDict()
    for f in sorted(fits, key=lambda f: (f['kind'], -f['w'])):
        size = f['size'] or (f'{f["w"]}" wide, size not labelled')
        a = fa.setdefault((f['kind'], size, f['shape']), dict(n=0, m2=0, lb=0, sized=True)); a['n'] += 1; a['m2'] += f['m2']; a['lb'] += f['lb']; a['sized'] &= f['sized']
    for k, a in fa.items():
        c = 'LOW' if k[0] == 'transition' or not a['sized'] else 'MEDIUM'
        note = {'elbow': '90 deg, centreline radius 1.0 W (round 1.5 D)', 'transition': 'length 2.5 x width change, min 12" - transitions over-detect, review',
                'tap': 'branch take-off, 6" collar'}.get(k[0], '') + ('' if a['sized'] else '; depth assumed = width')
        sf.append([k[0], k[1], k[2], a['n'], 'EA', round(a['m2'], 2), round(a['lb'], 1), c, note]); colour(sf, 8, c)
    sf.append([]); sf.append(['Total', '', '', len(fits), 'EA', round(sum(f['m2'] for f in fits), 1), round(sum(f['lb'] for f in fits))])
    sf.append(['Rule', 'Fittings found from the drawn linework where duct pieces meet. Their sheet metal is NOT in the duct totals: add it, or price fittings per piece. '
               'Missed: fittings at sheet edges, 45s and offsets drawn as two straights, fittings on untraced duct.'])
    ws.append(['Fittings found (EA)', len(fits)]); ws.append(['Fittings sheet metal (lb, shape + gauge ASSUMED, not in duct total)', round(sum(f['lb'] for f in fits))])
    si = wb.create_sheet('Insulation', 4); si.append(['System', 'Duct m', 'Duct surface m2', 'Treatment', 'What', 'Confidence', 'Spec'])
    for i in ins:
        si.append([i['system'], i['m'], i['duct_m2'], i['treatment'], i['what'], i['conf'], i['cite']]); colour(si, 6, i['conf'])
    ws.append([]); ws.append(['Air devices NEW (EA)', sum(d['mult'] for d in dv if not d['existing'])])
    ws.append(['Air devices existing to remain (EA)', sum(d['mult'] for d in dv if d['existing'])])
    ws.append(['Equipment items on the plans', sum(e['count'] for e in eq)])
    s4 = wb.create_sheet('Rules');
    for row in [['Gauge', 'Not from a spec: width bands 26 ga <=12", 24 <=30", 22 <=54", 20 <=84", 18 above (ASSUMED). Use --rules for the project spec.'],
                ['Weight', 'lb = surface sf x lb/sf for the gauge (26: 0.906, 24: 1.156, 22: 1.406, 20: 1.656, 18: 2.156)'],
                ['Not measured', 'risers (vertical, no length on a plan), flex runouts, fittings as separate items; air devices with no airflow callout and no type tag']]:
        s4.append(row)
    for sh in wb.worksheets:
        for col in sh.columns: sh.column_dimensions[col[0].column_letter].width = min(60, max(10, max(len(str(c.value or '')) for c in col) + 2))
    wb.save(os.path.join(jobdir, 'takeoff.xlsx'))

def write_viewer(jobdir, prof, out, docs, eq=(), dv=(), fits=()):
    """drawing viewer + review loop: the list opens on what needs the estimator (untraced labels, LOW lines, LOW devices);
    accept / reject / set a value / measure on the drawing; totals update live; decisions export as review.json
    (python scripts/job.py JOB --review review.json writes them into the Excel)."""
    pages = {}; items = []
    for plan in prof['plans']:
        p = docs[plan['pdf']][plan['page'] - 1]; z = min(1.0, 2400 / p.rect.width)
        key = f"{os.path.basename(plan['pdf'])} p{plan['page']}"
        pix = p.get_pixmap(matrix=pymupdf.Matrix(z, z))
        D.METRIC = plan['units'] == 'metric'; ppf = prof.get('scale_ppf') or D.scale_pt_per_ft(p); D.METRIC = False
        pages[key] = dict(img='data:image/jpeg;base64,' + base64.b64encode(pix.tobytes('jpeg', jpg_quality=70)).decode(), w=pix.width, h=pix.height, z=z,
                          ppf=ppf, scope=plan['scope'])
    def box(b, z): return [b[0]*z, b[1]*z, (b[2]-b[0])*z, (b[3]-b[1])*z] if b else None
    for r in out:
        key = f"{os.path.basename(r['pdf'])} p{r['page']}"; z = pages[key]['z']
        fills = [[pc[3]*z, pc[1]*z, (pc[4]-pc[3])*z, (pc[2]-pc[1])*z] if pc[0] == 'H' else [pc[1]*z, pc[3]*z, (pc[2]-pc[1])*z, (pc[4]-pc[3])*z] for pc in r['pieces']]
        pm, lbm, _ = per_m(r); conf = r.get('conf') or 'MISS'
        items.append(dict(id=len(items), key=rkey(r['pdf'], r['page'], r['text'], r.get('bbox')), kind='duct', page=key, name=r['text'], how=r['how'],
                          m=round(r.get('m') or 0, 3), per=round(pm, 4), lbm=round(lbm, 4), new=r['scope'] == 'new', conf=conf,
                          review=conf in ('LOW', 'MISS') and r['how'] != 'carried', why=r.get('why', ''), fills=fills, box=box(r.get('bbox'), z)))
    for e in eq:
        for x in e['where']:
            key = f"{os.path.basename(x['pdf'])} p{x['page']}"; z = pages[key]['z']
            items.append(dict(id=len(items), key='', kind='equipment', page=key, name=e['tag'] + (f" x{x['mult']}" if x['mult'] > 1 else ''), how='equipment',
                              n=x['mult'], new=True, conf=e['conf'], review=False, why=e['note'], fills=[], box=box(x['bbox'], z)))
    for d in dv:
        key = f"{os.path.basename(d['pdf'])} p{d['page']}"; z = pages[key]['z']
        items.append(dict(id=len(items), key=rkey(d['pdf'], d['page'], d['type'], d['bbox']), kind='device', page=key,
                          name=d['type'] + (' (existing)' if d['existing'] else ''), how='air device', n=d['mult'], new=not d['existing'],
                          conf='MISS' if d['existing'] else d['conf'], review=not d['existing'] and d['conf'] == 'LOW',
                          why=f"{d['flow']} {d['size']} - {d['via']}".strip(), fills=[], box=box(d['bbox'], z)))
    for f in fits:
        key = f"{os.path.basename(f['pdf'])} p{f['page']}"; z = pages[key]['z']; x, y = f['at']
        items.append(dict(id=len(items), key='', kind='fitting', page=key, name=f"{f['kind']} {f['size'] or str(f['w']) + '\" wide'}", how='fitting', n=1, new=False,
                          conf='LOW' if f['kind'] == 'transition' else 'MEDIUM', review=False, why=f"{f['lb']:.1f} lb (shape and gauge assumed)", fills=[], box=[(x-8)*z, (y-8)*z, 16*z, 16*z]))
    html = """<!doctype html><meta charset=utf-8><title>Takeoff review</title><style>
:root{--bg:#f7f7f5;--card:#fff;--line:#e6e4df;--ink:#1f1e1c;--mut:#6b6a66;--acc:#2563eb;--accbg:#eef3fe;
--red:#b42318;--redbg:#fdecea;--amb:#93590a;--ambbg:#fdf3e1;--grn:#1f7a3d;--grnbg:#e8f5ec;--blu:#1d4ed8;--blubg:#e6eefc}
*{box-sizing:border-box}body{margin:0;font:13px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;color:var(--ink);background:var(--bg);height:100vh;display:flex;flex-direction:column}
#top{display:flex;align-items:center;flex-wrap:wrap;row-gap:6px;gap:22px;padding:10px 18px;background:var(--card);border-bottom:1px solid var(--line)}
#top .job{font-weight:600;font-size:14px}#top .k{color:var(--mut);margin-right:5px}#top .v{font-weight:600}
#prog{margin-left:auto;display:flex;align-items:center;gap:10px;color:var(--mut)}#pbar{width:120px;height:6px;background:var(--line);border-radius:3px}#pbar div{height:6px;background:var(--acc);border-radius:3px;width:0}
#exp{border:1px solid var(--line);background:var(--card);border-radius:7px;padding:6px 12px;cursor:pointer;font:inherit}#exp:hover{border-color:#c9c6bf}
#main{flex:1;display:grid;grid-template-columns:clamp(230px,28%,340px) minmax(0,1fr);min-height:0}
#l{background:var(--card);border-right:1px solid var(--line);display:flex;flex-direction:column;min-height:0}
#f{display:flex;gap:6px;padding:10px;border-bottom:1px solid var(--line)}#f select,#f input{font:inherit;border:1px solid var(--line);border-radius:7px;padding:5px 7px;background:var(--card);min-width:0}#q{flex:1}
#lst{flex:1;overflow:auto}table{border-collapse:collapse;width:100%}td{padding:9px 12px;border-bottom:1px solid var(--line);cursor:pointer;vertical-align:middle}
tr:hover td{background:#fafaf8}tr.sel td{background:var(--accbg)}td.n{font-weight:500}td.p{color:var(--mut);font-size:12px}td.s{text-align:right;white-space:nowrap}
.chip{font-size:11px;font-weight:500;padding:2px 8px;border-radius:6px;display:inline-block}
.c-LOW,.c-MISS{background:var(--redbg);color:var(--red)}.c-MEDIUM{background:var(--ambbg);color:var(--amb)}.c-HIGH{background:var(--grnbg);color:var(--grn)}
.c-ok,.c-edit{background:var(--blubg);color:var(--blu)}.c-no{background:#efeeeb;color:var(--mut)}tr.no td.n{text-decoration:line-through;color:var(--mut)}
#r{position:relative;min-height:0;display:flex;flex-direction:column}#cv{flex:1;overflow:auto;position:relative;background:#efeeea}
svg{position:absolute;left:0;top:0}
#det{position:absolute;left:16px;right:16px;bottom:16px;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px;
display:flex;align-items:center;gap:12px;flex-wrap:wrap;box-shadow:0 4px 16px rgba(0,0,0,.08)}
#det .t{font-weight:600}#det .w{color:var(--mut);flex:1;min-width:200px}#det .acts{display:flex;gap:6px;align-items:center}
#det button{font:inherit;border:1px solid var(--line);background:var(--card);border-radius:7px;padding:6px 12px;cursor:pointer}#det button:hover{border-color:#c9c6bf}
#det button.pri{background:var(--ink);color:#fff;border-color:var(--ink)}#det input{width:64px;font:inherit;border:1px solid var(--line);border-radius:7px;padding:5px 7px}
.hint{width:100%;color:var(--blu);font-size:12px}</style>
<div id=top><span class=job>__TITLE__</span><span><span class=k>Duct</span><span class=v id=tm></span></span><span><span class=k>Surface</span><span class=v id=ta></span></span>
<span><span class=k>Sheet metal</span><span class=v id=tl></span></span><span><span class=k>Air devices</span><span class=v id=td></span></span>
<span id=prog><span id=ptx></span><span id=pbar><div id=pb></div></span><button id=exp title="download your decisions; then run: python scripts/job.py JOB --review review.json">Export review</button></span></div>
<div id=main><div id=l><div id=f><select id=mode><option value=review>Needs review</option><option value=all>Everything</option><option value=done>Reviewed</option></select>
<select id=pg><option value=''>All pages</option></select><input id=q placeholder=Search></div><div id=lst><table id=t></table></div></div>
<div id=r><div id=cv><img id=im><svg id=sv></svg></div><div id=det><span class=w>Pick an item on the left. Keys: A accept, R reject, N next.</span></div></div></div>
<script>
const P=__PAGES__,I=__ITEMS__,JOB=__JOB__;const K='review:'+JOB;let S=JSON.parse(localStorage.getItem(K)||'{}'),cur=null,meas=null;
Object.keys(P).forEach(k=>pg.add(new Option(k,k)));
const save=()=>localStorage.setItem(K,JSON.stringify(S));
function st(i){return i.key?S[i.key]:null}
function qty(i){const s=st(i);if(s&&s.s=='no')return 0;if(s&&s.s=='edit')return +s.v;return i.kind=='duct'?i.m:i.n}
function totals(){let m=0,a=0,lb=0,dvn=0,eqn=0;I.forEach(i=>{if(!i.new)return;const q=qty(i);
 if(i.kind=='duct'){m+=q;a+=q*i.per;lb+=q*i.lbm}else if(i.kind=='device')dvn+=q;else eqn+=q});
 tm.textContent=m.toFixed(1)+' m';ta.textContent=a.toFixed(1)+' m\u00b2';tl.textContent=Math.round(lb).toLocaleString()+' lb';td.textContent=dvn;
 const need=I.filter(i=>i.review),done=need.filter(i=>st(i));ptx.textContent=need.length?`Reviewed ${done.length} of ${need.length}`:'Nothing needs review';
 pb.style.width=(need.length?100*done.length/need.length:100)+'%'}
function cls(i){const s=st(i);return s?s.s:''}
function label(i){const s=st(i);const q=qty(i);return i.kind=='duct'?(q?q.toFixed(2)+' m':(s&&s.s=='no'?'0':'no length')):q+' EA'}
function rows(){const q=document.getElementById('q').value.toLowerCase();return I.filter(i=>(!pg.value||i.page==pg.value)&&(!q||(i.name+i.why).toLowerCase().includes(q))&&
 (mode.value=='all'||(mode.value=='review'?i.review&&!st(i):!!st(i))))}
function list(){t.innerHTML='';rows().forEach(i=>{const r=t.insertRow();r.className=cls(i)+(cur&&cur.id==i.id?' sel':'');
 const s=st(i),tag=s?{ok:'Accepted',no:'Rejected',edit:'Set'}[s.s]:({MISS:'No length',LOW:'Needs you',MEDIUM:'Check',HIGH:'Confirmed'}[i.conf]||i.conf);
 r.innerHTML=`<td class=n>${i.name}<div class=p style="color:#8a8985;font-size:12px;font-weight:400">${label(i)} &middot; ${i.page}</div></td><td class=s><span class="chip c-${s?s.s:i.conf}">${tag}</span></td>`;r.title=i.why;r.onclick=()=>pick(i)})}
function draw(k){const p=P[k];if(im.dataset.k!=k){im.src=p.img;im.dataset.k=k}sv.setAttribute('width',p.w);sv.setAttribute('height',p.h);let s='';
 I.filter(i=>i.page==k).forEach(i=>{const x=st(i);const c=cur&&i.id==cur.id?'#e00':x?(x.s=='no'?'#aaa':'#2f6fd0'):(i.conf=='HIGH'?'#2a2':i.conf=='MEDIUM'?'#e8a000':i.conf=='LOW'?'#d0602a':'#888');
  i.fills.forEach(f=>s+=`<rect x="${f[0]}" y="${f[1]}" width="${Math.max(f[2],1)}" height="${Math.max(f[3],1)}" fill="${c}" fill-opacity=".45" stroke="${c}"></rect>`);
  if(i.box)s+=`<rect x="${i.box[0]-2}" y="${i.box[1]-2}" width="${i.box[2]+4}" height="${i.box[3]+4}" fill="none" stroke="${c}" stroke-width="${cur&&i.id==cur.id?2.5:.7}"></rect>`});
 if(cur&&cur.page==k){const b=bbox(cur);if(b){const cx=b[0]+b[2]/2,cy=b[1]+b[3]/2,r=Math.max(38,Math.hypot(b[2],b[3])/2+18);
  s=`<path fill-rule=evenodd fill="rgba(20,20,20,.38)" d="M0 0H${p.w}V${p.h}H0Z M${cx-r} ${cy}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0Z"/>`+s+
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e00" stroke-width="5"></circle><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e00" stroke-width="3">
  <animate attributeName="r" values="${r};${r+24};${r}" dur="1.4s" repeatCount="indefinite"></animate><animate attributeName="opacity" values="1;0;1" dur="1.4s" repeatCount="indefinite"></animate></circle>
  <rect x="${cx-r}" y="${cy-r-32}" width="${Math.max(90,cur.name.length*8+20)}" height="24" rx="5" fill="#e00"></rect><text x="${cx-r+10}" y="${cy-r-15}" fill="#fff" font-size="13" font-family="system-ui" font-weight="600">${cur.name}</text>`}}
 if(meas&&meas.page==k&&meas.pts.length){s+=`<polyline points="${meas.pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#06f" stroke-width="2"></polyline>`;meas.pts.forEach(p=>s+=`<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="#06f"></circle>`)}
 sv.innerHTML=s}
function bbox(i){const rs=(i.fills||[]).concat(i.box?[i.box]:[]);if(!rs.length)return null;const x0=Math.min(...rs.map(r=>r[0])),y0=Math.min(...rs.map(r=>r[1])),
 x1=Math.max(...rs.map(r=>r[0]+r[2])),y1=Math.max(...rs.map(r=>r[1]+r[3]));return [x0,y0,x1-x0,y1-y0]}
function pick(i){cur=i;meas=null;if(pg.value&&pg.value!=i.page)pg.value=i.page;draw(i.page);const b=bbox(i)||[0,0,0,0];
 const go=()=>cv.scrollTo({left:b[0]+b[2]/2-cv.clientWidth/2,top:b[1]+b[3]/2-(cv.clientHeight-90)/2,behavior:'smooth'});if(im.complete)go();else im.onload=go;detail();list()}
function detail(){const i=cur;if(!i)return;const s=st(i);const unit=i.kind=='duct'?'m':'EA';
 det.innerHTML=`<span class=t>${i.name}</span><span class=w>${i.why||i.how} &middot; now <b>${label(i)}</b>${s?' (you: '+s.s+(s.how=='measure'?', measured':'')+')':''}</span>`+
 (i.key?`<span class=acts><button class=pri onclick="dec('ok')">Accept</button>`+(i.kind=='duct'?`<button onclick="startMeasure()">Measure</button>`:'')+
 `<input id=val placeholder="${unit}"><button onclick="dec('edit',+val.value)">Set</button><button onclick="dec('no')">Reject</button>`+(s?`<button onclick="dec(null)">Undo</button>`:'')+`</span>`:'<span class=w>listed for reference</span>')+
 (meas?`<div class=hint>Measuring: click along the duct, double-click to finish. ${measLen().toFixed(2)} m so far.</div>`:'')}
function dec(v,val,how){if(!cur||!cur.key)return;if(v==null)delete S[cur.key];else{if(v=='edit'&&!(val>=0))return;S[cur.key]={s:v,v:val,how:how||'typed'}}
 save();totals();const nx=next();list();draw(cur.page);if(nx&&mode.value=='review')pick(nx);else detail()}
function next(){const r=rows().filter(i=>i.id!=cur.id&&i.review&&!st(i));return r[0]}
function startMeasure(){meas={page:cur.page,pts:[]};detail()}
function measLen(){if(!meas)return 0;const p=P[meas.page];let L=0;for(let k=1;k<meas.pts.length;k++){L+=Math.hypot(meas.pts[k][0]-meas.pts[k-1][0],meas.pts[k][1]-meas.pts[k-1][1])}
 return L/p.z/p.ppf*0.3048}
sv.style.pointerEvents='none';cv.addEventListener('click',e=>{if(!meas)return;const r=im.getBoundingClientRect();meas.pts.push([e.clientX-r.left,e.clientY-r.top]);draw(meas.page);detail()});
cv.addEventListener('dblclick',e=>{if(!meas)return;meas.pts.pop();const L=measLen();meas=null;if(L>0)dec('edit',+L.toFixed(2),'measure')});
document.addEventListener('keydown',e=>{if(e.target.tagName=='INPUT')return;if(e.key=='a')dec('ok');if(e.key=='r')dec('no');if(e.key=='n'){const n=cur?next():rows()[0];if(n)pick(n)}});
exp.onclick=()=>{const b=new Blob([JSON.stringify(S,null,1)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='review.json';a.click()};
pg.onchange=()=>{if(pg.value)draw(pg.value);list()};mode.onchange=list;document.getElementById('q').oninput=list;
draw(Object.keys(P)[0]);totals();list();{const f=rows()[0];if(f)pick(f)}</script>"""
    title = prof.get('title') or os.path.splitext(os.path.basename(prof['plans'][0]['pdf']))[0] if prof['plans'] else 'Takeoff'
    html = html.replace('__TITLE__', title.replace('<', ''))
    html = html.replace('__PAGES__', json.dumps(pages)).replace('__ITEMS__', json.dumps(items)).replace('__JOB__', json.dumps(os.path.basename(os.path.abspath(jobdir))))
    open(os.path.join(jobdir, 'viewer.html'), 'w', encoding='utf-8').write(html)

if __name__ == '__main__':
    a = sys.argv[1:]; rp = a[a.index('--rules') + 1] if '--rules' in a else None
    rv = a[a.index('--review') + 1] if '--review' in a else None
    run(a[0], rp, rv)
