"""Duct weight: LF by size x perimeter x lb/sf for the gauge the project rules give."""
import json, math, collections

def gauge(rules, system, w):
    pc = next((p for p in rules['pressure_class'] if system in p['systems']), None)
    cls = str(pc['in_wg']) if pc else '2'
    g = next(g for lim, g in rules['gauge_by_width'][cls] if w <= lim)
    g = min(g, rules['min_gauge']['value'])          # heavier = smaller number
    return g, cls, pc['cite'] if pc else 'no pressure class for this system in the spec - assumed 2 in wg'

def perimeter_ft(shape, w, d):
    return math.pi * w / 12 if shape == 'round' else 2 * (w + d) / 12

def weigh(lines, rules):
    """lines: dicts with shape,w,d,system,lf -> adds gauge, sf, lb"""
    out = []
    for r in lines:
        if not r.get('lf') or r.get('d') is None: continue
        g, cls, cite = gauge(rules, r['system'], max(r['w'], r['d']) if r['shape'] == 'rect' else r['w'])
        li = r.get('lined_in') or 0   # lined duct: sheet metal is the outside size (clear + liner)
        sf = perimeter_ft(r['shape'], r['w'] + li, r['d'] + li) * r['lf']
        lb = sf * rules['lb_per_sf'][str(g)]
        out.append(dict(r, gauge=g, pressure_in_wg=cls, sf=round(sf, 1), lb=round(lb, 1), gauge_cite=cite))
    return out

if __name__ == '__main__':
    rules = json.load(open('config/worcester-duct-rules.json'))
    D = json.load(open('out/worcester-duct.json'))
    lines = [dict(r, how='label') for r in D['labels'] if r['lf']] + [r for r in D['network'] if r['how'] in ('carried', 'label-near')]
    W = weigh(lines, rules)
    # unsized duct: width is drawn, depth/shape are not. Use the most common labelled size with that
    # width on this job - an ESTIMATE, kept apart from the measured total and marked LOW.
    common = collections.defaultdict(collections.Counter)
    for r in lines: common[r['w']][(r['shape'], r['d'], r['system'])] += r['lf']
    est = []
    for r in D['network']:
        if r['how'] != 'unsized': continue
        c = common.get(r['w']) or common.get(r['w'] - 1) or common.get(r['w'] + 1)
        if not c: est.append(dict(r, lb=None, note='no labelled duct of this width on the job')); continue
        (shape, d, sysw), _ = c.most_common(1)[0]
        est += [dict(x, how='unsized-estimated', note=f'depth/shape assumed from the most common {r["w"]}" wide labelled duct') for x in weigh([dict(r, shape=shape, d=d, system=sysw)], rules)]
    json.dump(est, open('out/worcester-weights-estimated.json', 'w'), indent=1)
    by = collections.defaultdict(lambda: [0.0, 0.0, 0.0, None])
    for r in W:
        k = (r['shape'], r['w'], r['d'], r['system']); b = by[k]
        b[0] += r['lf']; b[1] += r['sf']; b[2] += r['lb']; b[3] = r['gauge']
    print(f"{'size':16}{'sys':5}{'ga':>4}{'LF':>8}{'SF':>8}{'LB':>8}")
    for k, b in sorted(by.items(), key=lambda kv: -kv[1][2]):
        sz = f"{k[1]}dia" if k[0] == 'round' else f"{k[1]}x{k[2]}"
        print(f"{sz:16}{k[3]:5}{b[3]:>4}{b[0]:>8.0f}{b[1]:>8.0f}{b[2]:>8.0f}")
    tl = sum(b[0] for b in by.values()); ts = sum(b[1] for b in by.values()); tw = sum(b[2] for b in by.values())
    un = sum(r['lf'] for r in D['network'] if r['how'] == 'unsized')
    print(f"TOTAL sized: {tl:.0f} LF, {ts:.0f} SF, {tw:.0f} lb  | unsized (no weight): {un:.0f} LF")
    el = sum(x['lb'] or 0 for x in est); nl = sum(x['lf'] for x in est if x.get('lb') is None)
    print(f"unsized ESTIMATE (LOW): {el:.0f} lb more; {nl:.0f} LF has no labelled width to borrow from")
    json.dump(W, open('out/worcester-weights.json', 'w'), indent=1)
