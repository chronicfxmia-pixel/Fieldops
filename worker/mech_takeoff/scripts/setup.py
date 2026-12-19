"""First-run setup for a new mechanical set: work out the drafting style from the PDFs themselves and ask
only what they cannot settle. Writes the job profile that job.py runs from.

  py scripts/setup.py scan  OUT/JOB  DRAWINGS.pdf [MORE.pdf ...]   -> OUT/JOB/setup.json (findings + questions)
  py scripts/setup.py answer OUT/JOB [ANSWERS.json]                 -> OUT/JOB/profile.json

Per drawing page it works out:
  units   - imperial labels (24x12 SA, 10ø) or metric (300 x 200, Ø150, mm)
  mode    - 'labels' (size written at the duct) or 'tags' (piece tags like N1-11 at the duct + a schedule
            that gives each tag's size: Polish ZESTAWIENIE style)
  styles  - which line weight / colour is duct: every heavy black or coloured style is tried, the ones that
            trace labels win (pieces drawn as lines or as closed rectangles are both read)
  scale   - title-block scale, CHECKED against drawn duct widths; if they disagree the measured one is used
            and the user is told (Kisii: title block 1:150, duct drawn at 1:219)
Questions (max 4): demolition sheets, sheets not titled HVAC, bare sizes with no system, scale disagreement."""
import sys, os, re, json, collections, pymupdf
sys.path.insert(0, os.path.dirname(__file__)); import duct as D

TAG = re.compile(r'^([A-Z]{1,2}\d{1,2})-\s?(\d{1,3})$')

def page_facts(p):
    t = p.get_text(); ws = p.get_text('words')
    D.METRIC = False; D.BARE = False; imp_sys = len(D.labels(p))
    D.BARE = True; imp_all = len(D.labels(p)); D.BARE = False
    D.METRIC = True; met = len(D.labels_metric(p)); D.METRIC = False
    tags = sum(1 for w in ws if TAG.match(w[4]))
    sched = len(re.findall(r'ZESTAWIENIE|SCHEDULE OF DUCT|DUCT SCHEDULE', t))
    mech = bool(re.search(r'DUCTWORK|HVAC|MECHANICAL|WENTYLAC|KLIMATYZ', t, re.I)) and not re.search(r'STRUCTURAL|ELECTRICAL|PLUMBING|FIRE ALARM', t[-1500:])
    demo = bool(re.search(r'DEMOLITION|DEMONTA', t[-1500:])) or len(re.findall(r'\(DEMO\)', t)) >= 3
    return dict(imperial_with_system=imp_sys, imperial_bare=imp_all - imp_sys, metric=met, tags=tags, schedule=sched,
                mech_title=mech, demo=demo, drawing=p.rect.width > 900)

def candidate_styles(p):
    c = collections.Counter()
    for d in p.get_drawings():
        w = round(d.get('width') or 0, 2); col = tuple(round(x, 2) for x in (d.get('color') or ()))
        if not col or w < 0.5: continue
        grey = len(set(col)) == 1 and col[0] > 0.05
        if not grey: c[(w, col)] += len(d['items'])
    return [st for st, n in c.most_common(8) if n > 40]

def try_styles(p, units, bare):
    out = []
    for st in candidate_styles(p):
        D.METRIC = units == 'metric'; D.BARE = bare
        try: res, ppf, _ = D.run_sheet(p, st)
        except Exception: continue
        finally: D.BARE = False
        tr = [r for r in res if r['lf']]
        if tr: out.append(dict(style=[st[0], list(st[1])], traced=len(tr), lf=round(sum(r['lf'] for r in tr), 1)))
    D.METRIC = False
    return sorted(out, key=lambda x: (-x['traced'], -x['lf']))

def scan(outdir, pdfs):
    os.makedirs(outdir, exist_ok=True)
    pages = []
    for f in pdfs:
        doc = pymupdf.open(f)
        for i, p in enumerate(doc):
            if p.rect.width < 900 and p.rect.height < 900: continue          # text / schedule pages (A4)
            fa = page_facts(p)
            if fa['imperial_with_system'] + fa['imperial_bare'] + fa['metric'] + fa['tags'] < 3: continue
            pages.append(dict(pdf=f, page=i + 1, **fa))
    if not pages:
        print('NOT SUPPORTED: no duct size labels or piece tags with selectable text (scanned set, or text drawn as outlines)')
        json.dump(dict(supported=False), open(os.path.join(outdir, 'setup.json'), 'w')); return
    for x in pages:
        imp = x['imperial_with_system'] + x['imperial_bare']
        x['units'] = 'metric' if x['metric'] > imp else 'imperial'
        x['mode'] = 'tags' if x['tags'] > max(10, x['metric'] + imp) and x['schedule'] else 'labels'
    bare = sum(x['imperial_bare'] for x in pages) > 0.3 * max(1, sum(x['imperial_with_system'] + x['imperial_bare'] for x in pages)) \
        and all(x['units'] == 'imperial' for x in pages)
    qs = []
    for x in pages:
        p = pymupdf.open(x['pdf'])[x['page'] - 1]
        D.METRIC = x['units'] == 'metric'; D.PPF = None
        x['title_ppf'] = round(D.scale_pt_per_ft(p), 3)
        x['styles'] = [] if x['mode'] == 'tags' else try_styles(p, x['units'], bare)
        if x['mode'] == 'tags': x['styles'] = [dict(style=[st[0], list(st[1])], traced=0, lf=0) for st in candidate_styles(p)[:6]]
        st = [tuple([s['style'][0], tuple(s['style'][1])]) for s in x['styles'][:6]]
        D.METRIC = x['units'] == 'metric'   # try_styles switches it off when done
        ratio, n = D.calibrate(p, st) if (st and x['mode'] == 'labels') else (None, 0)
        x['measured_ratio'], x['calibration_labels'] = ratio, n
        D.METRIC = False
    # one building scale when floors disagree: take the best-calibrated page's measured scale
    cal = [x for x in pages if x['measured_ratio'] and x['calibration_labels'] >= 20 and abs(x['measured_ratio'] - 1) > 0.12]
    scale_ppf = None
    if cal:
        b = max(cal, key=lambda x: x['calibration_labels']); scale_ppf = round(b['title_ppf'] * b['measured_ratio'], 3)
        qs.append(dict(id='scale', text=f"The drawn duct is {b['measured_ratio']:.2f}x the size its labels say on page {b['page']} "
                       f"({b['calibration_labels']} labels checked), so the title-block scale looks wrong. Use the scale measured from the duct for every plan?",
                       options=['Yes, use the measured scale (recommended)', 'No, keep each title-block scale']))
    if scale_ppf:   # a sheet that traced nothing at its own (wrong) title scale still has duct styles to try
        for x in pages:
            if not x['styles'] and x['units'] == 'metric' and x['metric'] >= 10:
                x['styles'] = [dict(style=[st[0], list(st[1])], traced=0, lf=0) for st in candidate_styles(pymupdf.open(x['pdf'])[x['page'] - 1])[:6]]
    for x in pages:
        x['duct'] = (bool(x['styles']) and (x['styles'][0]['traced'] > 0 or x['mode'] == 'tags' or scale_ppf)) and not x['demo'] \
            and (x['imperial_with_system'] or x['metric'] or x['tags'] or x['mech_title'])
    demo = [x for x in pages if x['demo']]
    other = [x for x in pages if not x['duct'] and not x['demo'] and x['styles']]
    if demo:
        qs.append(dict(id='demo', text=f"Pages {', '.join(str(x['page']) for x in demo)} are demolition plans (duct to be removed). What should happen to their duct?",
                       options=['Skip it (new work only)', 'List it separately as removal']))
    if other:
        qs.append(dict(id='pages', text=f"Pages {', '.join(str(x['page']) for x in other)} have duct sizes and lines that look like duct, but no duct traced or the sheet is not titled HVAC. Count them as duct plans?",
                       options=['No, skip them', 'Yes, they are duct plans']))
    if bare:
        qs.append(dict(id='bare', text='This set writes many duct sizes with no system (e.g. "18x14" with no SA/RA). How should those be read?',
                       options=['Duct sizes, system unknown', 'Ignore them (equipment or opening sizes)']))
    import devices as V
    cen = V.census([pymupdf.open(x['pdf'])[x['page'] - 1] for x in pages if x['duct']])
    dq = device_question(cen)
    if dq: qs.insert(0, dq)
    res = dict(supported=True, pdfs=pdfs, pages=pages, bare=bare, scale_ppf=scale_ppf, device_census=dict(cen),
               device_classes=default_device_classes(cen), questions=qs[:4])
    json.dump(res, open(os.path.join(outdir, 'setup.json'), 'w'), indent=1)
    for x in pages:
        print(f"p{x['page']:>3} {os.path.basename(x['pdf'])[:28]:28} {x['units']:8} {x['mode']:6} duct={'Y' if x['duct'] else '-'} demo={'Y' if x['demo'] else '-'}"
              f" styles={[s['style'][0] for s in x['styles'][:3]]} traced={x['styles'][0]['traced'] if x['styles'] else 0}"
              f" scale x{x['measured_ratio']}")
    print(f"{sum(1 for x in pages if x['duct'])} duct plan page(s) | bare sizes: {bare} | measured scale: {scale_ppf} pt/ft | {len(qs)} question(s)")
    for q in qs: print('  Q', q['id'], '-', q['text'])

def default_device_classes(cen):
    """one callout style -> it marks devices; 'Q:' style is duct flow unless it is the only style"""
    have = [c for c in ('cfm', 'flow', 'q_flow') if cen.get(c, 0) >= 3]
    return have if len(have) <= 1 else [c for c in have if c != 'q_flow']

def device_question(cen):
    import devices as V
    have = [c for c in ('cfm', 'flow', 'q_flow') if cen.get(c, 0) >= 3]
    if len(have) < 2: return None
    found = ', '.join(f"{cen[c]} like {V.CLASSES[c]}" for c in have)
    opts = [f"Only {V.CLASSES[c]}" for c in have] + ['All of them', 'None (count device type tags only)']
    rec = default_device_classes(cen)
    if len(rec) == 1: opts.insert(0, opts.pop(have.index(rec[0]))); opts[0] += ' (recommended)'
    return dict(id='devices', text=f"Airflow callouts on the plans: {found}. Which ones sit on one air device each (diffuser/grille)? The others are read as duct flow.",
                options=opts, map={o: ([c for c in have if V.CLASSES[c] in o] if o.startswith('Only') else have if o.startswith('All') else []) for o in opts})

def answer(outdir, ans_path=None):
    S = json.load(open(os.path.join(outdir, 'setup.json')))
    A = json.load(open(ans_path)) if ans_path and os.path.exists(ans_path) else {}
    use = lambda x: x['duct'] or (A.get('pages', '').startswith('Yes') and not x['demo'] and x['styles'])
    plans = []
    for x in S['pages']:
        kind = 'new' if use(x) else ('removal' if x['demo'] and A.get('demo', '').startswith('List') else None)
        if not kind: continue
        plans.append(dict(pdf=x['pdf'], page=x['page'], scope=kind, units=x['units'], mode=x['mode'],
                          styles=[s['style'] for s in x['styles'][:6]]))
    scale = S['scale_ppf'] if S['scale_ppf'] and not A.get('scale', '').startswith('No') else None
    folder = os.path.basename(os.path.dirname(os.path.abspath(S['pdfs'][0])))
    prof = dict(title=A.get('title') or folder.replace('-', ' ').replace('_', ' ').strip().capitalize(), pdfs=S['pdfs'], plans=plans, bare_sizes=S['bare'] and not A.get('bare', '').startswith('Ignore'),
                scale_ppf=scale, answered=A, device_classes=dev_classes(S, A))
    out = os.path.join(outdir, 'profile.json'); json.dump(prof, open(out, 'w'), indent=1)
    print('profile ->', out, f"| {len(plans)} plan page(s) | scale override {scale}")

def dev_classes(S, A):
    q = next((q for q in S.get('questions', []) if q['id'] == 'devices'), None)
    if q and A.get('devices'):
        for o, cl in q['map'].items():
            if o.startswith(A['devices'].replace(' (recommended)', '')) or A['devices'].startswith(o.replace(' (recommended)', '')): return cl
    return S.get('device_classes', [])

if __name__ == '__main__':
    a = sys.argv[1:]
    if a[0] == 'scan': scan(a[1], a[2:])
    elif a[0] == 'answer': answer(a[1], a[2] if len(a) > 2 else None)
