"""Duct insulation / liner area by system from the measured duct (outside surface = perimeter x LF)."""
import json, collections

def run(weights, est, rules):
    ins = rules['insulation']['systems']
    out = collections.defaultdict(lambda: dict(sf=0.0, sf_est=0.0, lf=0.0))
    for r in weights:
        o = out[r['system']]; o['sf'] += r['sf']; o['lf'] += r['lf']
    for r in est:
        if r.get('sf'): out[r['system']]['sf_est'] += r['sf']
    rows = []
    for sysw, o in sorted(out.items()):
        rule = ins.get(sysw, dict(treat='unknown', what='system not in the insulation schedule', conf='LOW', cite='-'))
        rows.append(dict(system=sysw, lf=round(o['lf']), duct_sf=round(o['sf']), duct_sf_estimated=round(o['sf_est']),
                         treatment=rule['treat'], what=rule['what'], confidence=rule['conf'], cite=rule['cite']))
    return rows

if __name__ == '__main__':
    rules = json.load(open('config/worcester-duct-rules.json'))
    rows = run(json.load(open('out/worcester-weights.json')), json.load(open('out/worcester-weights-estimated.json')), rules)
    for r in rows: print(r['system'], r['lf'], 'LF', r['duct_sf'], 'SF (+', r['duct_sf_estimated'], 'est)', r['treatment'], r['confidence'])
    json.dump(rows, open('out/worcester-insulation.json', 'w'), indent=1)
