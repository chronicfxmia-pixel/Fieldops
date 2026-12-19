import sys, json, pymupdf
sys.path.insert(0, 'scripts'); import duct as D, network as N
idx = json.load(open('out/worcester-sheets.json'))
Q = {'M04.01B': [('H', 667, 400), ('H', 734, 700), ('H', 597, 800)], 'M04.02B': [('V', 1454, 890), ('V', 1156, 1500), ('V', 1236, 1400)]}
for sid, qs in Q.items():
    v = idx[sid]; p = pymupdf.open(v['file'])[v['page']]
    res, ppf, (H, V) = D.run_sheet(p); P, size, F, net = N.build(p, res, H, V, ppf)
    for o, c, t in qs:
        hit = [(i, [round(x) for x in P[i][1:]]) for i in range(len(P)) if P[i][0] == o and P[i][1] - 2 <= c + 2 and abs(P[i][1]-c) < 3 or (P[i][0] == o and abs(P[i][2]-c) < 3)]
        hit = [(i, h) for i, h in hit if h[2] - 5 <= t <= h[3] + 5]
        print(sid, o, c, t, [(i, h, 'net' if i in net else '-', size.get(i, (None,))[0]) for i, h in hit])
        for i, h in hit:
            print('    links', N.__dict__.get('_links', {}).get(i))
