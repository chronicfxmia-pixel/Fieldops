"""Excel takeoff + one-file clickable viewer from the out/worcester-*.json results.

Confidence on every line
  HIGH   - a count of scheduled tags, or a quantity read straight off the drawing text
  MEDIUM - measured from the vector linework with the size taken from its own label
  LOW    - size carried along a run, estimated depth, assumed gauge band, or a scope rule the
           drawings can't settle (e.g. exhaust insulation only from the damper outwards)
Nothing measured is ever HIGH: a length off the linework is a measurement, not a printed number.
"""
import json, collections, base64, html, os, sys
import pymupdf
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter

FILL = {'HIGH': 'C6EFCE', 'MEDIUM': 'FFEB9C', 'LOW': 'F8CBAD'}
O = 'out/'

def load(n): return json.load(open(O + n, encoding='utf-8'))

def sheet(wb, title, head, rows, widths=None, conf_col=None):
    ws = wb.create_sheet(title)
    ws.append(head)
    for c in ws[1]: c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor='1E40AF')
    for r in rows:
        ws.append(r)
        if conf_col is not None and r[conf_col] in FILL:
            ws.cell(ws.max_row, conf_col + 1).fill = PatternFill('solid', fgColor=FILL[r[conf_col]])
    for i, w in enumerate(widths or [], 1): ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = 'A2'
    return ws

def build():
    idx = load('worcester-sheets.json'); sched = load('worcester-schedules.json'); counts = load('worcester-counts.json')
    duct = load('worcester-duct.json'); W = load('worcester-weights.json'); E = load('worcester-weights-estimated.json')
    ins = load('worcester-insulation.json'); rules = json.load(open('config/worcester-duct-rules.json'))
    wb = Workbook(); wb.remove(wb.active)

    # equipment + air devices
    DEV = ('CD', 'EG', 'EL', 'RG', 'RL', 'SL')
    eq, dv = [], []
    for r in sched:
        c = counts.get(r['tag'], {}); where = sorted({w['sheet'] for w in c.get('where', [])})
        if r['tag'].split('-')[0] in DEV:
            n = c.get('count', 0); typ = any(w.get('typ', 1) > 1 for w in c.get('where', []))
            conf = 'MEDIUM' if typ else ('HIGH' if n else 'LOW')
            note = 'includes a "(TYP.N)" multiplier - check the grilles drawn' if typ else ('' if n else 'type scheduled but no tag found on the duct plans')
            dv.append([r['tag'], r['row'][:90], n, 'EA', ', '.join(where), conf, note])
        else:
            conf = 'HIGH' if where else 'LOW'
            eq.append([r['tag'], r['schedule'], r['row'][:90], 1, 'EA', ', '.join(where), conf,
                       '' if where else 'in the schedule, tag not found on the plans'])
    # duct by size
    by = collections.defaultdict(lambda: dict(lf=0, sf=0, lb=0, ga=None, src=collections.Counter()))
    for r in W:
        k = (r['shape'], r['w'], r['d'], r['system']); b = by[k]
        b['lf'] += r['lf']; b['sf'] += r['sf']; b['lb'] += r['lb']; b['ga'] = r['gauge']; b['src'][r.get('how', 'label')] += r['lf']
    drows = []
    for (shape, w, d, sysw), b in sorted(by.items(), key=lambda kv: -kv[1]['lb']):
        carried = (b['src']['carried'] + b['src']['label-near']) / max(b['lf'], 1e-9)
        conf = 'MEDIUM' if carried < 0.5 else 'LOW'
        drows.append([f'{w}" dia' if shape == 'round' else f'{w}x{d}', shape, sysw, f"{b['ga']} ga", round(b['lf'], 1), round(b['sf'], 1), round(b['lb'], 1),
                      conf, f"{round(100*(1-carried))}% traced from its own label, rest carried along the run; gauge band ASSUMED (see Rules)"])
    est_lb = sum(x.get('lb') or 0 for x in E); est_lf = sum(x['lf'] for x in E)
    drows.append(['unsized duct (width drawn, depth not)', '', '', '', round(est_lf, 1), round(sum(x.get('sf') or 0 for x in E), 1), round(est_lb, 1), 'LOW',
                  'depth/shape assumed from the most common labelled duct of the same width - an estimate, kept apart'
                  + (f"; includes {round(sum(e['lf'] for e in duct['network'] if 'VISUAL' in e.get('via', '')))} LF of branch duct confirmed by VISUAL review only (no label, no line rule) - check these" if any('VISUAL' in e.get('via', '') for e in duct['network']) else '')])
    # fittings
    fc = collections.Counter((f['kind'], f['width_in']) for f in duct['fittings'])
    frows = [[k[0], f'{k[1]}" wide', n, 'EA', 'LOW' if k[0] == 'transition' else 'MEDIUM',
              'detected from the linework; transitions over-detect - review' if k[0] == 'transition' else 'detected from the linework']
             for k, n in sorted(fc.items(), key=lambda kv: (kv[0][0], -kv[0][1]))]
    # labels detail
    lrows = []
    for r in duct['labels']:
        st = 'measured' if r['lf'] else ('same run' if r['lf'] == 0 else 'recovered' if r.get('recovered') else 'flex runout' if r.get('flex') else 'riser' if r.get('riser') else 'NOT FOUND')
        lrows.append([r['sheet'], r['text'], st, r['lf'], r['why']])
    meas_lb = sum(r['lb'] for r in W)
    found = sum(1 for r in duct['labels'] if r['lf'] or r.get('recovered'))
    summ = [
        ['Project', 'Worcester South Division Fire Station (public bid 8612-F6), current sheets incl. Addendum 9'],
        ['Equipment (scheduled tags)', f"{len(eq)} items, {sum(1 for e in eq if e[6]=='HIGH')} found on plans"],
        ['Air devices', f"{sum(d[2] for d in dv)} EA across {len(dv)} types"],
        ['Duct - measured, sized', f"{round(sum(r['lf'] for r in W))} LF / {round(meas_lb):,} lb galvanized"],
        ['Duct - unsized (estimate)', f"{round(est_lf)} LF / {round(est_lb):,} lb  (LOW - depth assumed)"],
        ['Duct total (measured + estimate)', f"{round(meas_lb + est_lb):,} lb"],
        ['Fittings', ', '.join(f'{n} {k}s' for k, n in collections.Counter(f['kind'] for f in duct['fittings']).items())],
        ['Duct size labels', f"{len(duct['labels'])} on the plans; {found} measured or recovered; {sum(1 for r in duct['labels'] if r.get('riser'))} risers; {sum(1 for r in duct['labels'] if r['lf'] is None and not r.get('riser') and not r.get('recovered') and not r.get('flex'))} not found"],
        ['Not included', 'labour, rates, hangers, dampers/accessories, kitchen exhaust (listed duct), piping, controls'],
        ['Rule', 'Nothing measured is HIGH. HIGH = counted tags; MEDIUM = measured with its own label; LOW = carried, estimated or assumed'],
    ]
    ws = sheet(wb, 'Summary', ['Item', 'Value'], summ, [36, 110])
    sheet(wb, 'Equipment', ['Tag', 'Schedule', 'Schedule row', 'Qty', 'Unit', 'Plan sheets', 'Confidence', 'Notes'], eq, [11, 34, 60, 5, 5, 26, 11, 40], 6)
    sheet(wb, 'Air devices', ['Type', 'Schedule row', 'Qty', 'Unit', 'Plan sheets', 'Confidence', 'Notes'], dv, [8, 70, 6, 5, 40, 11, 50], 5)
    sheet(wb, 'Ductwork', ['Size', 'Shape', 'System', 'Gauge', 'LF', 'SF', 'LB', 'Confidence', 'Notes'], drows, [30, 7, 7, 7, 8, 8, 9, 11, 80], 7)
    sheet(wb, 'Fittings', ['Kind', 'Width', 'Qty', 'Unit', 'Confidence', 'Notes'], frows, [12, 10, 6, 5, 11, 60], 4)
    sheet(wb, 'Insulation', ['System', 'Duct LF', 'Duct SF (measured)', 'SF (estimated)', 'Treatment', 'What', 'Confidence', 'Spec'],
          [[r['system'], r['lf'], r['duct_sf'], r['duct_sf_estimated'], r['treatment'], r['what'], r['confidence'], r['cite']] for r in ins],
          [8, 8, 14, 12, 20, 70, 11, 60], 6)
    sheet(wb, 'Duct labels', ['Sheet', 'Label', 'Status', 'LF', 'Why'], lrows, [9, 14, 12, 7, 90])
    rr = [['material', rules['material']['default'], rules['material']['cite']], ['min gauge', rules['min_gauge']['value'], rules['min_gauge']['cite']]]
    rr += [[f"pressure {p['in_wg']} in wg", ', '.join(p['systems']), p['cite']] for p in rules['pressure_class']]
    rr += [['gauge bands (ASSUMED)', json.dumps(rules['gauge_by_width']), rules['_gauge_note']]]
    rr += [['special', s['rule'], s['cite']] for s in rules['special']]
    sheet(wb, 'Rules & sources', ['Rule', 'Value', 'Source'], rr, [24, 60, 100])
    wb.save(O + 'worcester-mech-takeoff.xlsx')
    return idx, counts, duct, drows

def viewer(idx, counts, duct):
    sheets = sorted({r['sheet'] for r in duct['labels']} | {w['sheet'] for c in counts.values() for w in c['where'] if w['sheet'].startswith('M04')})
    imgs, items = {}, []
    Z = 0.5
    for s in sheets:
        v = idx[s]; p = pymupdf.open(v['file'])[v['page']]
        pix = p.get_pixmap(matrix=pymupdf.Matrix(Z, Z))
        imgs[s] = dict(src='data:image/jpeg;base64,' + base64.b64encode(pix.tobytes('jpeg', jpg_quality=60)).decode(), w=pix.width, h=pix.height)
    def rect(pc):
        o, c1, c2, lo, hi = pc
        return [lo, c1, hi, c2] if o == 'H' else [c1, lo, c2, hi]
    for r in duct['labels']:
        st = 'MEDIUM' if r['lf'] else ('LOW' if r.get('recovered') or r.get('flex') or r.get('riser') or r['lf'] == 0 else 'MISS')
        items.append(dict(kind='duct label', sheet=r['sheet'], name=r['text'], qty=f"{r['lf']} LF" if r['lf'] else '', conf=st, why=r['why'],
                          boxes=[r['bbox']], fills=[rect(pc) for pc in r['pieces']]))
    for e in duct['network']:
        items.append(dict(kind='duct (no own label)', sheet=e['sheet'], name=e['text'] or f"unsized {e['w']}\" wide", qty=f"{e['lf']} LF",
                          conf='LOW', why=e['how'] + (' - ' + e['via'] if e.get('via') else '') + (' (' + e['visual'] + ')' if e.get('visual') else ''), boxes=[], fills=[rect(e['piece'])]))
    for tag, c in counts.items():
        for w in c['where']:
            if not w['sheet'].startswith('M04'): continue
            items.append(dict(kind='tag', sheet=w['sheet'], name=tag, qty=str(w.get('typ', 1)), conf='HIGH', why='scheduled tag on plan',
                              boxes=[[w['x']-14, w['y']-9, w['x']+14, w['y']+9]], fills=[]))
    for f in duct['fittings']:
        items.append(dict(kind=f['kind'], sheet=f['sheet'], name=f"{f['kind']} {f['width_in']}\"", qty='1', conf='LOW' if f['kind'] == 'transition' else 'MEDIUM',
                          why='from linework', boxes=[[f['at'][0]-8, f['at'][1]-8, f['at'][0]+8, f['at'][1]+8]], fills=[]))
    data = json.dumps(dict(imgs=imgs, items=items, z=Z))
    page = """<!doctype html><html><head><meta charset="utf-8"><title>Mechanical takeoff viewer</title>
<style>
:root{--blue:#1E40AF;--hi:#16a34a;--me:#d97706;--lo:#dc2626}
body{margin:0;font:13px system-ui,Segoe UI,sans-serif;display:grid;grid-template-columns:380px 1fr;height:100vh}
#side{border-right:1px solid #ddd;display:flex;flex-direction:column;min-height:0}
#side header{background:var(--blue);color:#fff;padding:10px 12px}#side header b{font-size:15px}
#f{display:flex;gap:6px;padding:8px;flex-wrap:wrap;border-bottom:1px solid #eee}
#f select,#f input{font:inherit;padding:3px}
#list{overflow:auto;flex:1}
.it{padding:6px 10px;border-bottom:1px solid #f0f0f0;cursor:pointer;display:grid;grid-template-columns:1fr auto;gap:2px}
.it:hover,.it.on{background:#eef2ff}.it small{color:#666;grid-column:1/3}
.c{font-size:11px;padding:1px 6px;border-radius:9px;color:#fff}.HIGH{background:var(--hi)}.MEDIUM{background:var(--me)}.LOW,.MISS{background:var(--lo)}
#view{position:relative;overflow:auto;background:#555}#wrap{position:relative;transform-origin:0 0}
#wrap img{display:block}svg{position:absolute;left:0;top:0}
#bar{position:sticky;top:0;left:0;z-index:2;background:#fff;padding:6px 10px;border-bottom:1px solid #ddd}
</style></head><body>
<div id="side"><header><b>Mechanical takeoff viewer</b><br><span id="cnt"></span></header>
<div id="f"><select id="sh"></select><select id="kd"><option value="">all kinds</option></select>
<select id="cf"><option value="">all confidence</option><option>HIGH</option><option>MEDIUM</option><option>LOW</option><option>MISS</option></select>
<input id="q" placeholder="search 12x10, SL-4..." size="14"></div><div id="list"></div></div>
<div id="view"><div id="bar">Click a line on the left to see it on the sheet. Green = counted tag, amber = measured with its own label, red = carried / estimated / not found.</div>
<div id="wrap"><img id="im"><svg id="ov"></svg></div></div>
<script>
const D=__DATA__;const Z=D.z;const col={HIGH:'#16a34a',MEDIUM:'#d97706',LOW:'#dc2626',MISS:'#dc2626'};
const sh=document.getElementById('sh'),kd=document.getElementById('kd'),cf=document.getElementById('cf'),q=document.getElementById('q');
Object.keys(D.imgs).forEach(s=>sh.add(new Option(s,s)));[...new Set(D.items.map(i=>i.kind))].forEach(k=>kd.add(new Option(k,k)));
let sel=null;
function draw(){const s=sh.value,im=document.getElementById('im'),ov=document.getElementById('ov'),I=D.imgs[s];im.src=I.src;ov.setAttribute('width',I.w);ov.setAttribute('height',I.h);
 let h='';D.items.filter(i=>i.sheet==s&&(!kd.value||i.kind==kd.value)).forEach(i=>{const c=col[i.conf],on=i===sel;
 i.fills.forEach(r=>h+=`<rect x="${r[0]*Z}" y="${r[1]*Z}" width="${(r[2]-r[0])*Z}" height="${(r[3]-r[1])*Z}" fill="${c}" fill-opacity="${on?.6:.25}" stroke="${on?'#000':'none'}"/>`);
 i.boxes.forEach(r=>h+=`<rect x="${r[0]*Z}" y="${r[1]*Z}" width="${(r[2]-r[0])*Z}" height="${(r[3]-r[1])*Z}" fill="none" stroke="${on?'#000':c}" stroke-width="${on?3:1.5}"/>`)});ov.innerHTML=h}
function list(){const L=document.getElementById('list');const its=D.items.filter(i=>(!sh.value||i.sheet==sh.value)&&(!kd.value||i.kind==kd.value)&&(!cf.value||i.conf==cf.value)&&(!q.value||i.name.toLowerCase().includes(q.value.toLowerCase())));
 document.getElementById('cnt').textContent=its.length+' items on '+sh.value;L.innerHTML='';
 its.forEach(i=>{const d=document.createElement('div');d.className='it'+(i===sel?' on':'');d.innerHTML=`<span><b>${i.name}</b> ${i.qty}</span><span class="c ${i.conf}">${i.conf}</span><small>${i.kind} - ${i.why}</small>`;
 d.onclick=()=>{sel=i;draw();list();const r=(i.fills[0]||i.boxes[0]);const V=document.getElementById('view');V.scrollTo({left:r[0]*Z-V.clientWidth/2,top:r[1]*Z-V.clientHeight/2,behavior:'smooth'})};L.appendChild(d)})}
[sh,kd,cf].forEach(e=>e.onchange=()=>{draw();list()});q.oninput=list;draw();list();
</script></body></html>"""
    open(O + 'worcester-mech-viewer.html', 'w', encoding='utf-8').write(page.replace('__DATA__', data))
    return len(items)

if __name__ == '__main__':
    idx, counts, duct, drows = build()
    n = viewer(idx, counts, duct)
    print('excel: out/worcester-mech-takeoff.xlsx | viewer: out/worcester-mech-viewer.html,', n, 'items')
