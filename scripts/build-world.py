#!/usr/bin/env python3
"""
Turns raw OpenStreetMap extracts and an elevation raster into the game world.

    python3 -I scripts/build-world.py <osm-dir> <dem.npy> src/world/realData.js

The game is a 1:1 model of Keciören: every street, neighbourhood boundary and
building footprint below comes from OpenStreetMap, and the hills come from the
Terrarium elevation tiles. Nothing is fetched when the game runs — this script
packs it all into one generated module, quantised to ten centimetres.

What it does, in order:

  1. projects everything to metres around (LAT0, LON0), north = -Z, east = +X
  2. joins street segments that carry on into each other
  3. breaks every building footprint into oriented rectangles
  4. works out how wide each street can really be between its buildings, and
     trims the few footprints that still stand in the carriageway
  5. estimates storeys where the map does not record them
  6. writes a columnar byte stream, deflated and base64-coded

Map data (c) OpenStreetMap contributors, ODbL.
"""
import base64
import glob
import json
import math
import os
import struct
import sys
import zlib
from collections import Counter, defaultdict

import numpy as np

LAT0, LON0 = 40.002, 32.852
HALF = 5200.0
KX = 111320.0 * math.cos(math.radians(LAT0))
KZ = 110990.0
Q = 10.0                       # quantisation: units per metre
FAR_TILE = 400.0
NEAR_TILE = 200.0
DEM_STEP = 40.0
DEM_HALF = 7000.0

OSM, DEM, OUT = sys.argv[1:4]


def proj(lat, lon):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)


def load(*patterns):
    seen = {}
    for pat in patterns:
        for f in sorted(glob.glob(os.path.join(OSM, pat + '.json'))):
            for e in json.load(open(f, encoding='utf-8'))['elements']:
                seen[(e['type'], e['id'])] = e
    return list(seen.values())


def geom(e):
    return [proj(p['lat'], p['lon']) for p in e.get('geometry', []) if p]


def frac(n):
    """A stable pseudo-random number in [0, 1) for an id."""
    n = (n ^ (n >> 15)) * 2246822507 & 0xFFFFFFFF
    n = (n ^ (n >> 13)) * 3266489909 & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFFFFFF) / 4294967296.0


def area2(p):
    return sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p)))


def inside(p, x, z):
    c = False
    j = len(p) - 1
    for i in range(len(p)):
        xi, zi = p[i]
        xj, zj = p[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            c = not c
        j = i
    return c


def simplify(p, tol):
    """Douglas-Peucker."""
    if len(p) < 3:
        return p
    keep = [False] * len(p)
    keep[0] = keep[-1] = True
    st = [(0, len(p) - 1)]
    while st:
        a, b = st.pop()
        if b <= a + 1:
            continue
        ax, az = p[a]
        dx, dz = p[b][0] - ax, p[b][1] - az
        L = math.hypot(dx, dz)
        best, bi = -1.0, -1
        for i in range(a + 1, b):
            px, pz = p[i][0] - ax, p[i][1] - az
            d = abs(px * dz - pz * dx) / L if L > 1e-6 else math.hypot(px, pz)
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            st += [(a, bi), (bi, b)]
    return [q for q, k in zip(p, keep) if k]


# ------------------------------------------------------------------ roads
TYPES = ['trunk', 'link', 'primary', 'secondary', 'tertiary', 'street', 'lane']
# full carriageway width when the map gives no lane count: (one-way, two-way)
WIDTH = {
    'trunk': (11.4, 15.0), 'link': (6.4, 7.5), 'primary': (10.0, 14.0),
    'secondary': (8.0, 11.5), 'tertiary': (7.0, 9.5), 'street': (6.2, 7.4), 'lane': (4.6, 5.2),
}


#: never drawn narrower than this, half-width, whatever the footprints say
FLOOR_HW = {'trunk': 4.2, 'link': 2.8, 'primary': 3.8, 'secondary': 3.3, 'tertiary': 3.0, 'street': 2.5, 'lane': 2.3}


def road_type(t):
    h = t.get('highway', '')
    if h in ('motorway', 'trunk'):
        return 'trunk'
    if h.endswith('_link'):
        return 'link'
    if h in ('primary', 'secondary', 'tertiary'):
        return h
    if h in ('residential', 'unclassified'):
        return 'street'
    if h in ('living_street', 'pedestrian', 'service'):
        return 'lane'
    return None


print('yollar')
ways = []
for e in load('roads', 'x_roads_*', 'w_service'):
    t = e['tags']
    kind = road_type(t)
    if not kind or t.get('area') == 'yes':
        continue
    if t['highway'] in ('pedestrian', 'service') and 'name' not in t:
        continue
    ids, pts = e['nodes'], geom(e)
    if len(ids) != len(pts) or len(pts) < 2:
        continue
    if t.get('oneway') == '-1':
        ids, pts = ids[::-1], pts[::-1]
    one = t.get('oneway') in ('yes', '1', 'true', '-1') or t.get('junction') == 'roundabout' \
        or t['highway'] in ('motorway',)
    try:
        lanes = int(t.get('lanes', '0'))
    except ValueError:
        lanes = 0
    try:
        layer = max(-3, min(3, int(t.get('layer', '0'))))
    except ValueError:
        layer = 0
    bridge = t.get('bridge', 'no') != 'no'
    tunnel = t.get('tunnel', 'no') not in ('no', 'building_passage')
    rec = dict(kind=kind, name=t.get('name', '').strip(), one=one, bridge=bridge, tunnel=tunnel,
               layer=layer, lanes=lanes, ring=t.get('junction') == 'roundabout')
    # keep the runs that are inside the map, one vertex over the edge
    run_i, run_p = [], []

    def flush():
        if len(run_i) > 1:
            ways.append(dict(rec, ids=run_i[:], pts=run_p[:]))
    prev_in = False
    for k, (i, p) in enumerate(zip(ids, pts)):
        ins = abs(p[0]) <= HALF and abs(p[1]) <= HALF
        if ins:
            if not prev_in and k:
                run_i[:], run_p[:] = [ids[k - 1]], [pts[k - 1]]
            run_i.append(i)
            run_p.append(p)
        elif prev_in:
            run_i.append(i)
            run_p.append(p)
            flush()
            run_i, run_p = [], []
        prev_in = ins
    if prev_in:
        flush()

# join ways that simply continue into one another
use = Counter()
ends = defaultdict(set)
for w in ways:
    use.update(w['ids'])
KEY = ('kind', 'name', 'one', 'bridge', 'tunnel', 'layer', 'lanes', 'ring')
alive = dict(enumerate(ways))
for k, w in alive.items():
    ends[w['ids'][0]].add(k)
    ends[w['ids'][-1]].add(k)
joined = 0
for n in list(ends):
    while use[n] == 2 and len(ends[n]) == 2:
        a, b = sorted(ends[n])
        A, B = alive[a], alive[b]
        if any(A[x] != B[x] for x in KEY) or A['ids'][0] == A['ids'][-1] or B['ids'][0] == B['ids'][-1]:
            break
        if A['ids'][-1] != n:
            if A['one']:
                if B['ids'][-1] != n:
                    break
                A, B, a, b = B, A, b, a
            else:
                A['ids'].reverse()
                A['pts'].reverse()
        if B['ids'][0] != n:
            if B['one']:
                break
            B['ids'].reverse()
            B['pts'].reverse()
        if A['ids'][-1] != n or B['ids'][0] != n:
            break
        A['ids'] += B['ids'][1:]
        A['pts'] += B['pts'][1:]
        use[n] = 1
        ends[n].clear()
        far = B['ids'][-1]
        ends[far].discard(b)
        ends[far].add(a)
        del alive[b]
        joined += 1
ways = [alive[k] for k in sorted(alive)]
print('  ', len(ways), 'yol,', joined, 'birlestirme')

# simplify between junctions, then snap to the grid without letting two
# different junctions fall on the same cell
use = Counter()
for w in ways:
    use.update(w['ids'])
    use[w['ids'][0]] += 1
    use[w['ids'][-1]] += 1
cell_of, taken = {}, {}


def snap(i, p):
    if i in cell_of:
        return cell_of[i]
    x, z = round(p[0] * Q), round(p[1] * Q)
    while (x, z) in taken:
        x += 1
    taken[(x, z)] = i
    cell_of[i] = (x, z)
    return x, z


for w in ways:
    out_i, out_p = [], []
    cuts = [k for k, i in enumerate(w['ids']) if use[i] > 1 or k in (0, len(w['ids']) - 1)]
    for a, b in zip(cuts, cuts[1:]):
        seg = w['pts'][a:b + 1]
        kept = simplify(seg, 0.35)
        at = {id(q): k for k, q in enumerate(seg)}
        for q in kept[(1 if out_i else 0):]:
            out_i.append(w['ids'][a + at[id(q)]])
            out_p.append(q)
    w['ids'], w['pts'] = out_i, out_p
    w['q'] = [snap(i, p) for i, p in zip(out_i, out_p)]


# -------------------------------------------------------------- buildings
KINDS = ['apartman', 'ev', 'ticari', 'okul', 'hastane', 'cami', 'sanayi', 'kamu', 'kulube']
BK = {
    'apartments': 'apartman', 'residential': 'apartman', 'dormitory': 'apartman', 'hotel': 'apartman',
    'house': 'ev', 'detached': 'ev', 'semidetached_house': 'ev', 'terrace': 'ev', 'farm': 'ev', 'bungalow': 'ev',
    'retail': 'ticari', 'commercial': 'ticari', 'office': 'ticari', 'supermarket': 'ticari', 'mall': 'ticari',
    'school': 'okul', 'kindergarten': 'okul', 'university': 'okul', 'college': 'okul',
    'hospital': 'hastane', 'clinic': 'hastane',
    'mosque': 'cami', 'religious': 'cami',
    'industrial': 'sanayi', 'warehouse': 'sanayi', 'hangar': 'sanayi', 'manufacture': 'sanayi', 'factory': 'sanayi',
    'public': 'kamu', 'civic': 'kamu', 'government': 'kamu', 'fire_station': 'kamu', 'train_station': 'kamu',
    'garage': 'kulube', 'garages': 'kulube', 'shed': 'kulube', 'hut': 'kulube', 'roof': 'kulube', 'kiosk': 'kulube',
    'service': 'kulube', 'cabin': 'kulube', 'greenhouse': 'kulube', 'farm_auxiliary': 'kulube', 'ruins': 'kulube',
}
#: modelled by hand in landmarks.js, so the plain footprint is left out
MODELLED = {414061005}


def dominant_angle(p):
    """Direction the walls run in: edge headings folded into a quarter turn."""
    sx = sz = 0.0
    for i in range(len(p)):
        dx, dz = p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]
        L = math.hypot(dx, dz)
        a = math.atan2(dz, dx) * 4
        sx += math.cos(a) * L
        sz += math.sin(a) * L
    return math.atan2(sz, sx) / 4


def to_rects(p):
    """A polygon as a few oriented rectangles: [(cx, cz, hu, hv, angle)]."""
    ang = dominant_angle(p)
    c, s = math.cos(ang), math.sin(ang)
    loc = [(x * c + z * s, -x * s + z * c) for x, z in p]
    u0, u1 = min(q[0] for q in loc), max(q[0] for q in loc)
    v0, v1 = min(q[1] for q in loc), max(q[1] for q in loc)
    A = abs(area2(loc)) / 2
    box = max(1e-6, (u1 - u0) * (v1 - v0))

    def back(a0, a1, b0, b1):
        u, v = (a0 + a1) / 2, (b0 + b1) / 2
        return (u * c - v * s, u * s + v * c, (a1 - a0) / 2, (b1 - b0) / 2, ang)
    if A / box > 0.84 or min(u1 - u0, v1 - v0) < 6:
        # a slightly skewed quad: keep its real area rather than its bounding box
        k = math.sqrt(max(0.6, min(1.0, A / box)))
        cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
        hu, hv = (u1 - u0) / 2 * k, (v1 - v0) / 2 * k
        return [back(cu - hu, cu + hu, cv - hv, cv + hv)]
    # cover the shape greedily with the largest rectangles that fit in it
    step = max(1.0, max(u1 - u0, v1 - v0) / 70)
    nu, nv = max(1, int((u1 - u0) / step)), max(1, int((v1 - v0) / step))
    su, sv = (u1 - u0) / nu, (v1 - v0) / nv
    g = np.zeros((nv, nu), bool)
    for j in range(nv):
        z = v0 + (j + .5) * sv
        xs = []
        for i in range(len(loc)):
            (xa, za), (xb, zb) = loc[i - 1], loc[i]
            if (za > z) != (zb > z):
                xs.append(xa + (z - za) * (xb - xa) / (zb - za))
        xs.sort()
        for a, b in zip(xs[::2], xs[1::2]):
            i0, i1 = math.ceil((a - u0) / su - .5), math.floor((b - u0) / su - .5)
            g[j, max(0, i0):i1 + 1] = True
    total = g.sum()
    if not total:
        return []
    out, covered = [], 0
    while covered < total * 0.93 and len(out) < 6:
        best = (0, 0, 0, 0, 0)
        h = [0] * nu
        for j in range(nv):
            st = []
            for i in range(nu + 1):
                if i < nu:
                    h[i] = h[i] + 1 if g[j, i] else 0
                cur = h[i] if i < nu else 0
                start = i
                while st and st[-1][1] >= cur:
                    k, hh = st.pop()
                    a = hh * (i - k)
                    if a > best[0]:
                        best = (a, k, i, j - hh + 1, j + 1)
                    start = k
                st.append((start, cur))
        a, i0, i1, j0, j1 = best
        w, d = (i1 - i0) * su, (j1 - j0) * sv
        if a <= 0 or (out and (min(w, d) < 3.4 or w * d < 22)):
            break
        out.append(back(u0 + i0 * su, u0 + i1 * su, v0 + j0 * sv, v0 + j1 * sv))
        g[j0:j1, i0:i1] = False
        covered += a
    return out


class Grid:
    def __init__(self, cell):
        self.c, self.d = cell, defaultdict(list)

    def put(self, x0, z0, x1, z1, v):
        c = self.c
        for i in range(int(x0 // c), int(x1 // c) + 1):
            for j in range(int(z0 // c), int(z1 // c) + 1):
                self.d[(i, j)].append(v)

    def near(self, x, z, r):
        c, seen = self.c, set()
        for i in range(int((x - r) // c), int((x + r) // c) + 1):
            for j in range(int((z - r) // c), int((z + r) // c) + 1):
                for v in self.d.get((i, j), ()):
                    if id(v) not in seen:
                        seen.add(id(v))
                        yield v


print('ilgi noktalari')
pois, zones, mosque_pts = [], [], []
CAT = [
    ('cami', lambda t: t.get('amenity') == 'place_of_worship'),
    ('okul', lambda t: t.get('amenity') in ('school', 'university', 'college')),
    ('hastane', lambda t: t.get('amenity') == 'hospital'),
    ('avm', lambda t: t.get('shop') == 'mall'),
    ('pazar', lambda t: t.get('amenity') == 'marketplace'),
    ('benzin', lambda t: t.get('amenity') == 'fuel'),
    ('polis', lambda t: t.get('amenity') == 'police'),
    ('itfaiye', lambda t: t.get('amenity') == 'fire_station'),
    ('kamu', lambda t: t.get('amenity') in ('townhall', 'library', 'arts_centre', 'theatre')),
    ('muze', lambda t: t.get('tourism') in ('museum', 'aquarium', 'attraction', 'theme_park', 'zoo') or 'historic' in t),
    ('spor', lambda t: t.get('leisure') in ('stadium', 'sports_centre')),
    ('park', lambda t: t.get('leisure') in ('park', 'garden')),
]
for e in load('poi', 'x_poi_*'):
    t = e.get('tags', {})
    cat = next((c for c, f in CAT if f(t)), None)
    if not cat or not t.get('name'):
        continue
    ring = None
    if e['type'] == 'node':
        x, z = proj(e['lat'], e['lon'])
    elif e['type'] == 'way':
        ring = geom(e)
        if not ring:
            continue
        x = (min(p[0] for p in ring) + max(p[0] for p in ring)) / 2
        z = (min(p[1] for p in ring) + max(p[1] for p in ring)) / 2
    else:
        b = e.get('bounds')
        if not b:
            continue
        x, z = proj((b['minlat'] + b['maxlat']) / 2, (b['minlon'] + b['maxlon']) / 2)
        for m in e.get('members', []):
            if m.get('role') == 'outer' and m.get('geometry'):
                r = geom(m)
                if len(r) > 3 and r[0] == r[-1]:
                    zones.append((cat, r))
    if ring and len(ring) > 3 and ring[0] == ring[-1]:
        zones.append((cat, ring))
    elif cat == 'cami':
        mosque_pts.append((x, z))
    if abs(x) < HALF and abs(z) < HALF:
        pois.append((cat, t['name'].strip(), x, z, abs(area2(ring)) / 2 if ring else 0))
zone_grid = Grid(200)
for cat, r in zones:
    if cat in ('okul', 'hastane', 'cami', 'avm'):
        zone_grid.put(min(p[0] for p in r), min(p[1] for p in r), max(p[0] for p in r), max(p[1] for p in r), (cat, r))
mosque_grid = Grid(100)
for m in mosque_pts:
    mosque_grid.put(m[0], m[1], m[0], m[1], m)
shop_grid = Grid(60)
for e in load('n_shop'):
    p = proj(e['lat'], e['lon'])
    shop_grid.put(p[0], p[1], p[0], p[1], p)

print('binalar')
bld = []
tagged = Grid(200)
for e in load('b??', 'x_bld_*'):
    if e['type'] != 'way' or e['id'] in MODELLED:
        continue
    t = e['tags']
    p = geom(e)
    if len(p) > 1 and p[0] == p[-1]:
        p = p[:-1]
    if len(p) < 3:
        continue
    A = abs(area2(p)) / 2
    cx, cz = sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)
    if A < 14 or abs(cx) > HALF or abs(cz) > HALF:
        continue
    kind = BK.get(t.get('building'))
    if t.get('amenity') == 'place_of_worship':
        kind = 'cami'
    for cat, r in zone_grid.near(cx, cz, 1):
        if inside(r, cx, cz):
            if cat == 'cami' and A > 90:
                kind = 'cami'
            elif cat != 'cami' and kind in (None, 'kamu', 'apartman'):
                kind = {'avm': 'ticari'}.get(cat, cat)
    if kind != 'cami' and any(inside(p, *m) for m in mosque_grid.near(cx, cz, 60)):
        kind = 'cami'
    lv = 0
    try:
        lv = int(float(t.get('building:levels', '0').split(',')[0].split(';')[0]))
    except ValueError:
        pass
    if not lv and 'height' in t:
        try:
            lv = max(1, round(float(t['height'].replace('m', '').strip()) / 3.1))
        except ValueError:
            pass
    b = dict(id=e['id'], poly=p, A=A, x=cx, z=cz, kind=kind, lv=min(40, lv), name=t.get('name', '').strip(),
             street=t.get('addr:street', '').strip(), no=t.get('addr:housenumber', '').strip())
    if lv and kind in (None, 'apartman'):
        tagged.put(cx, cz, cx, cz, b)
    bld.append(b)
print('  ', len(bld), 'bina', Counter(b['kind'] for b in bld).most_common())

for b in bld:
    A, r, k = b['A'], frac(b['id']), b['kind']
    if k is None:
        k = 'kulube' if A < 34 else 'ev' if A < 92 else 'apartman' if A < 1500 else 'ticari'
        b['kind'] = k
    if b['lv']:
        continue
    if k == 'kulube':
        n = 1
    elif k == 'ev':
        n = 1 + (r > .3) + (r > .85)
    elif k == 'apartman':
        n = 3 if A < 120 else 4 if A < 190 else 5 if A < 480 else 6
        n += -1 if r < .22 else 1 if r > .74 else 0
        near = [q['lv'] for q in tagged.near(b['x'], b['z'], 220) if math.hypot(q['x'] - b['x'], q['z'] - b['z']) < 220]
        if len(near) >= 3:
            n = round(n * .55 + sorted(near)[len(near) // 2] * .45)
        n = max(2, n)
    elif k == 'ticari':
        n = 1 if A < 80 else 2 if A < 400 else 3
    elif k == 'okul':
        n = 1 if A < 120 else 3 + (r > .5)
    elif k == 'hastane':
        n = 2 if A < 300 else 5 if A < 6000 else 8
    elif k == 'cami':
        n = 2
    elif k == 'sanayi':
        n = 2
    else:
        n = 1 if A < 100 else 3
    b['lv'] = n

rects = []
for b in bld:
    parts = to_rects(b['poly'])
    for i, (x, z, hu, hv, a) in enumerate(parts):
        rects.append(dict(b=b, x=x, z=z, hu=hu, hv=hv, a=a, first=i == 0))
print('  ', len(rects), 'dikdortgen')

# --------------------------------------------- how wide each street can be
print('yol genislikleri')
bgrid = Grid(50)
for r in rects:
    R = math.hypot(r['hu'], r['hv'])
    r['c'], r['s'] = math.cos(r['a']), math.sin(r['a'])
    bgrid.put(r['x'] - R, r['z'] - R, r['x'] + R, r['z'] + R, r)


def rect_dist(r, x, z):
    dx, dz = x - r['x'], z - r['z']
    u, v = dx * r['c'] + dz * r['s'], -dx * r['s'] + dz * r['c']
    return math.hypot(max(0.0, abs(u) - r['hu']), max(0.0, abs(v) - r['hv']))


def walk(p, step):
    for (ax, az), (bx, bz) in zip(p, p[1:]):
        L = math.hypot(bx - ax, bz - az)
        if L < 1e-6:
            continue
        n = max(1, int(L / step))
        for k in range(n):
            t = (k + .5) / n
            yield ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / L, (bz - az) / L


sgrid = Grid(50)
for w in ways:
    w['p'] = [(x / Q, z / Q) for x, z in w['q']]
    for a, b in zip(w['p'], w['p'][1:]):
        sgrid.put(min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1]), (a, b, w))


def seg_near(a, b, x, z):
    vx, vz = b[0] - a[0], b[1] - a[1]
    L2 = vx * vx + vz * vz
    t = max(0.0, min(1.0, ((x - a[0]) * vx + (z - a[1]) * vz) / L2)) if L2 > 1e-9 else 0.0
    return math.hypot(a[0] + vx * t - x, a[1] + vz * t - z), vx, vz


for w in ways:
    one, two = WIDTH[w['kind']]
    full = one if w['one'] else two
    if w['lanes']:
        lane = 3.6 if w['kind'] == 'trunk' else 3.3
        full = max(4.8, min(20.0, w['lanes'] * lane + (0.6 if w['one'] else 1.0)))
    hw = full / 2
    free, side = [], []
    if not w['tunnel']:
        for x, z, dx, dz in walk(w['p'], 9):
            d = 30.0
            if not w['bridge']:
                for r in bgrid.near(x, z, 14):
                    d = min(d, rect_dist(r, x, z))
            free.append(d)
            e = 60.0
            for a, b, o in sgrid.near(x, z, 14):
                if o is w or o['layer'] != w['layer']:
                    continue
                dd, vx, vz = seg_near(a, b, x, z)
                L = math.hypot(vx, vz)
                if dd > 3 and L > 1e-6 and abs(vx * dx + vz * dz) / L > .93:
                    e = min(e, dd)
            side.append(e)
    if free:
        free.sort()
        side.sort()
        room = free[int(len(free) * .15)]
        hw = min(hw, max(2.5, room - 1.3))
        gap = side[int(len(side) * .3)]
        if gap < 30:
            hw = min(hw, max(2.5, gap / 2 - .45))
    w['hw'] = max(FLOOR_HW[w['kind']], hw)
print('  ', 'ortalama', round(sum(w['hw'] for w in ways) * 2 / len(ways), 2), 'm')

# trim the footprints that still stand in a carriageway
trimmed = dropped = 0
keep = []
for r in rects:
    R = math.hypot(r['hu'], r['hv'])
    segs = [(a, b, w['hw'] + .5) for a, b, w in sgrid.near(r['x'], r['z'], R + 10) if not w['tunnel'] and not w['bridge']]
    A0 = r['hu'] * r['hv']
    ok = not segs
    for it in range(60):
        worst, push = 0.0, None
        for a, b, need in segs:
            # deepest point of the segment, in the building's own frame
            L = math.hypot(b[0] - a[0], b[1] - a[1])
            n = max(1, int(L / 1.5))
            for k in range(n + 1):
                x, z = a[0] + (b[0] - a[0]) * k / n - r['x'], a[1] + (b[1] - a[1]) * k / n - r['z']
                u, v = x * r['c'] + z * r['s'], -x * r['s'] + z * r['c']
                du, dv = abs(u) - r['hu'], abs(v) - r['hv']
                d = math.hypot(max(0, du), max(0, dv))
                if d < need and need - d > worst + 1e-3:
                    worst, push = need - d, (u, v, du, dv)
        if not push or worst < .05:
            ok = True
            break
        u, v, du, dv = push
        s = min(1.5, max(.25, worst))
        if du >= dv:
            r['hu'] -= s / 2
            k = -math.copysign(s / 2, u)
            r['x'] += k * r['c']
            r['z'] += k * r['s']
        else:
            r['hv'] -= s / 2
            k = -math.copysign(s / 2, v)
            r['x'] -= k * r['s']
            r['z'] += k * r['c']
        if min(r['hu'], r['hv']) < 1.6 or r['hu'] * r['hv'] < A0 * .3:
            break
    if ok:
        trimmed += r['hu'] * r['hv'] < A0 * .999
        keep.append(r)
    else:
        dropped += 1
rects = keep
print('  ', trimmed, 'bina kirpildi,', dropped, 'dusuruldu,', len(rects), 'kaldi')

# which wall faces the street, and whether there are shops at its foot
BUSY = {'primary', 'secondary', 'tertiary'}
for r in rects:
    best, bx, bz, bw = 60.0, 0, 0, None
    R = math.hypot(r['hu'], r['hv'])
    for a, b, w in sgrid.near(r['x'], r['z'], R + 30):
        if w['tunnel'] or w['kind'] in ('trunk', 'link'):
            continue
        vx, vz = b[0] - a[0], b[1] - a[1]
        L2 = vx * vx + vz * vz
        t = max(0.0, min(1.0, ((r['x'] - a[0]) * vx + (r['z'] - a[1]) * vz) / L2)) if L2 > 1e-9 else 0
        px, pz = a[0] + vx * t, a[1] + vz * t
        d = rect_dist(r, px, pz) - w['hw'] - (2 if w['kind'] in BUSY else 0)
        if d < best:
            best, bx, bz, bw = d, px - r['x'], pz - r['z'], w
    # game frame: local +X = (cos, -sin), local +Z = (sin, cos) of the yaw.
    # yaw is -angle; fold it into a quarter turn, swapping the sides
    u, v = bx * r['c'] + bz * r['s'], -bx * r['s'] + bz * r['c']
    if bw is None:
        face = 0
    elif abs(u) - r['hu'] > abs(v) - r['hv']:
        face = 2 if u > 0 else 3
    else:
        face = 0 if v > 0 else 1
    r['face'], r['busy'] = face, bool(bw) and bw['kind'] in BUSY and best < 12
    k = r['b']['kind']
    shop = k in ('apartman', 'ticari') and r['b']['lv'] >= 2 and (
        r['busy'] and frac(r['b']['id'] ^ 0x5bd1) < .82
        or any(rect_dist(r, *p) < 5 for p in shop_grid.near(r['x'], r['z'], R + 6)))
    r['shops'] = shop
    yaw = -r['a']
    q = math.floor(yaw / (math.pi / 2))
    yaw -= q * math.pi / 2
    hx, hz = r['hu'], r['hv']
    # each quarter turn taken off the yaw rotates the local axes the other way
    for _ in range(q % 4):
        hx, hz = hz, hx
        face = {2: 1, 1: 3, 3: 0, 0: 2}[face]
    deg = round(math.degrees(yaw) * 2)
    if deg == 180:
        deg = 0
        hx, hz = hz, hx
        face = {2: 1, 1: 3, 3: 0, 0: 2}[face]
    r.update(yaw=deg, hx=hx, hz=hz, face=face)


# ------------------------------------------------------------- elevation
print('yukseklik')
dem = np.load(DEM).astype(np.float64)
k = np.exp(-0.5 * (np.arange(-4, 5) / 1.25) ** 2)
k /= k.sum()
pad = np.pad(dem, 4, mode='edge')
pad = np.apply_along_axis(lambda m: np.convolve(m, k, 'valid'), 0, pad)
dem = np.apply_along_axis(lambda m: np.convolve(m, k, 'valid'), 1, pad)
n = int(2 * DEM_HALF / DEM_STEP) + 1
ax = -DEM_HALF + np.arange(n) * DEM_STEP
lon = LON0 + ax / KX
lat = LAT0 - ax / KZ
px = ((lon + 180) / 360 * 8192 - 4841) * 256 - .5
py = ((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * 8192 - 3099) * 256 - .5
X, Y = np.meshgrid(px, py)
x0, y0 = np.floor(X).astype(int), np.floor(Y).astype(int)
fx, fy = X - x0, Y - y0
H = (dem[y0, x0] * (1 - fx) + dem[y0, x0 + 1] * fx) * (1 - fy) + (dem[y0 + 1, x0] * (1 - fx) + dem[y0 + 1, x0 + 1] * fx) * fy
datum = math.floor(H.min())
Hq = np.round((H - datum) * Q).astype(int)
print('   deniz seviyesinden', datum, '-', round(H.max()), 'm')


def ground_at(x, z):
    """The same smooth interpolation heightfield.js uses."""
    G = Hq / Q
    u, v = (np.asarray(x) + DEM_HALF) / DEM_STEP, (np.asarray(z) + DEM_HALF) / DEM_STEP
    i, j = np.clip(np.floor(u).astype(int), 1, n - 3), np.clip(np.floor(v).astype(int), 1, n - 3)
    fu, fv = u - i, v - j

    def w(t):
        return ((1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6)
    wu, wv = w(fu), w(fv)
    return sum(wv[b] * sum(wu[a] * G[j + b - 1, i + a - 1] for a in range(4)) for b in range(4))


# ------------------------------------------------------- roads in height
# Where two roads cross without sharing a junction one of them is on a bridge.
# The lower one belongs to the ground; the upper one is a deck over the gap.
print('egimler')
CLEAR = 5.7                    # tarmac to tarmac at a flyover
STEP = 22.0


def rank(w):
    return w['layer'] + (.5 if w['bridge'] else 0) - (.5 if w['tunnel'] else 0)


for w in ways:
    s = [0.0]
    for a, b in zip(w['p'], w['p'][1:]):
        s.append(s[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    w['s'], w['cross'], w['deck'] = s, [], []
segs = []
for wi, w in enumerate(ways):
    for i in range(len(w['p']) - 1):
        segs.append((wi, i))
cg = Grid(60)
for sg in segs:
    a, b = ways[sg[0]]['p'][sg[1]], ways[sg[0]]['p'][sg[1] + 1]
    cg.put(min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1]), sg)
crossings, grade_level = [], 0
done = set()
for cell in cg.d.values():
    for i1 in range(len(cell)):
        for i2 in range(i1 + 1, len(cell)):
            s1, s2 = cell[i1], cell[i2]
            if s1[0] == s2[0] or (min(s1, s2), max(s1, s2)) in done:
                continue
            done.add((min(s1, s2), max(s1, s2)))
            A, B = ways[s1[0]], ways[s2[0]]
            p1, p2, p3, p4 = A['p'][s1[1]], A['p'][s1[1] + 1], B['p'][s2[1]], B['p'][s2[1] + 1]
            if p1 in (p3, p4) or p2 in (p3, p4):
                continue
            d1x, d1z, d2x, d2z = p2[0] - p1[0], p2[1] - p1[1], p4[0] - p3[0], p4[1] - p3[1]
            den = d1x * d2z - d1z * d2x
            if abs(den) < 1e-9:
                continue
            t = ((p3[0] - p1[0]) * d2z - (p3[1] - p1[1]) * d2x) / den
            u = ((p3[0] - p1[0]) * d1z - (p3[1] - p1[1]) * d1x) / den
            if not (0 <= t <= 1 and 0 <= u <= 1):
                continue
            ra, rb = rank(A), rank(B)
            if ra == rb:
                grade_level += 1          # mapped without a junction: leave both on the ground
                continue
            sa = A['s'][s1[1]] + t * math.hypot(d1x, d1z)
            sb = B['s'][s2[1]] + u * math.hypot(d2x, d2z)
            sin = max(.35, abs(den) / (math.hypot(d1x, d1z) * math.hypot(d2x, d2z)))
            up, lo, su, sl = (A, B, sa, sb) if ra > rb else (B, A, sb, sa)
            half = (lo['hw'] + 4.5) / sin
            up['deck'].append((max(0, su - half), min(up['s'][-1], su + half)))
            crossings.append((up, su, lo, sl))
for w in ways:
    if w['bridge']:
        w['deck'] = [(0.0, w['s'][-1])]
    d = sorted(w['deck'])
    m = []
    for a, b in d:
        if m and a <= m[-1][1] + 6:
            m[-1][1] = max(m[-1][1], b)
        else:
            m.append([a, b])
    w['deck'] = m

vert = {}                      # quantised cell -> vertex number
vx, vz = [], []


def vid(x, z, shared):
    if shared is not None and shared in vert:
        return vert[shared]
    vx.append(x)
    vz.append(z)
    if shared is not None:
        vert[shared] = len(vx) - 1
    return len(vx) - 1


for w in ways:
    s, p = w['s'], w['p']
    extra = {round(e, 2) for iv in w['deck'] for e in iv}
    pts = [(s[i], p[i][0], p[i][1], w['q'][i]) for i in range(len(p))]
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        L = b[0] - a[0]
        at = [e for e in extra if a[0] + 2.5 < e < b[0] - 2.5]
        stops = sorted(at) + [b[0]]
        cur = a[0]
        for e in stops:
            m = max(1, math.ceil((e - cur) / STEP - .15))
            for i in range(1, m + 1):
                ss = cur + (e - cur) * i / m
                if e == b[0] and i == m:
                    break
                t = (ss - a[0]) / L
                out.append((ss, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, None))
            cur = e
        out.append(b)
    w['v'] = [vid(x, z, q) for _, x, z, q in out]
    w['vs'] = [o_[0] for o_ in out]
    w['dk'] = [any(a - .6 <= s0 and s1 <= b + .6 for a, b in w['deck']) for s0, s1 in zip(w['vs'], w['vs'][1:])]
    w['q'] = [(round(x * Q), round(z * Q)) for _, x, z, _ in out]

vx, vz = np.array(vx), np.array(vz)
base = ground_at(vx, vz)
nv = len(vx)
LAMBDA = {'trunk': 110, 'link': 60, 'primary': 65, 'secondary': 50, 'tertiary': 40, 'street': 26, 'lane': 20}
GRADE = {'trunk': .07, 'link': .09, 'primary': .10, 'secondary': .12, 'tertiary': .14, 'street': .19, 'lane': .22}
ea, eb, el, eg, eq = [], [], [], [], []
lam = np.zeros(nv)
free = np.zeros(nv, bool)
for w in ways:
    for i, (a, b) in enumerate(zip(w['v'], w['v'][1:])):
        ea.append(a)
        eb.append(b)
        el.append(max(1.0, w['vs'][i + 1] - w['vs'][i]))
        eg.append(GRADE[w['kind']])
        eq.append(w['kind'] in ('trunk', 'primary', 'secondary'))
        lam[a], lam[b] = max(lam[a], LAMBDA[w['kind']]), max(lam[b], LAMBDA[w['kind']])
    for i in range(1, len(w['v']) - 1):
        if w['dk'][i - 1] and w['dk'][i]:
            free[w['v'][i]] = True
ea, eb, el, eg = np.array(ea), np.array(eb), np.array(el), np.array(eg)


def spot(w, s):
    vs = w['vs']
    i = max(0, min(len(vs) - 2, int(np.searchsorted(vs, s) - 1)))
    return w['v'][i], w['v'][i + 1], (s - vs[i]) / max(1e-6, vs[i + 1] - vs[i])


cr = [(*spot(u, su), *spot(l, sl)) for u, su, l, sl in crossings]
cr = np.array(cr) if cr else np.zeros((0, 6))
# carriageways that run side by side should agree on their height
near_v, near_a, near_b, near_t, near_w = [], [], [], [], []
vg = Grid(40)
for wi, w in enumerate(ways):
    for i in range(len(w['v']) - 1):
        a, b = w['v'][i], w['v'][i + 1]
        vg.put(min(vx[a], vx[b]), min(vz[a], vz[b]), max(vx[a], vx[b]), max(vz[a], vz[b]), (a, b, wi, w['dk'][i]))
for wi, w in enumerate(ways):
    for i, v in enumerate(w['v']):
        dk = (i and w['dk'][i - 1]) or (i < len(w['dk']) and w['dk'][i])
        for a, b, wj, dj in vg.near(vx[v], vz[v], 20):
            o_ = ways[wj]
            if wj == wi or v in (a, b) or rank(o_) != rank(w) or bool(dk) != dj:
                continue
            d, dx, dz = seg_near((vx[a], vz[a]), (vx[b], vz[b]), vx[v], vz[v])
            reach = w['hw'] + o_['hw']
            if d > reach + 3:
                continue
            L2 = dx * dx + dz * dz
            t = max(0, min(1, ((vx[v] - vx[a]) * dx + (vz[v] - vz[a]) * dz) / L2)) if L2 else 0
            near_v.append(v)
            near_a.append(a)
            near_b.append(b)
            near_t.append(t)
            near_w.append(.9 if d < reach else .9 * (reach + 3 - d) / 3)
near_v, near_a, near_b = (np.array(q, int) for q in (near_v, near_a, near_b))
near_t, near_w = np.array(near_t), np.array(near_w)
wsum = np.zeros(nv)
np.add.at(wsum, ea, 1 / el)
np.add.at(wsum, eb, 1 / el)
deg = np.zeros(nv)
np.add.at(deg, ea, 1)
np.add.at(deg, eb, 1)
Lm = deg / np.maximum(wsum, 1e-9)
alpha = Lm ** 2 / (Lm ** 2 + lam ** 2)
alpha[free] = 0
nsum = np.zeros(nv)
np.add.at(nsum, near_v, near_w)
gdeg = np.maximum(1, deg)
y = base.copy()
for it in range(1600):
    acc = np.zeros(nv)
    np.add.at(acc, ea, y[eb] / el)
    np.add.at(acc, eb, y[ea] / el)
    tgt = alpha * base + (1 - alpha) * acc / np.maximum(wsum, 1e-9)
    if len(near_v):
        nacc = np.zeros(nv)
        np.add.at(nacc, near_v, near_w * (y[near_a] * (1 - near_t) + y[near_b] * near_t))
        kk = .45 * np.minimum(1, nsum)
        tgt = tgt * (1 - kk) + kk * nacc / np.maximum(nsum, 1e-9)
    y += .8 * (tgt - y)
    if len(cr):
        ua, ub, ut, la, lb, lt = cr.T
        ua, ub, la, lb = (q.astype(int) for q in (ua, ub, la, lb))
        gap = CLEAR - (y[ua] * (1 - ut) + y[ub] * ut - y[la] * (1 - lt) - y[lb] * lt)
        gap = np.maximum(0, gap)
        up, dn = np.zeros(nv), np.zeros(nv)
        for q, t_ in ((ua, 1 - ut), (ub, ut)):
            np.maximum.at(up, q, gap * .5 * (t_ > .02))
        for q, t_ in ((la, 1 - lt), (lb, lt)):
            np.maximum.at(dn, q, gap * .5 * (t_ > .02))
        y += up - dn
    dy = y[eb] - y[ea]
    ex = np.sign(dy) * np.maximum(0, np.abs(dy) - eg * el) * .5
    mv = np.zeros(nv)
    np.add.at(mv, ea, ex)
    np.add.at(mv, eb, -ex)
    y += mv / gdeg * 1.2
ways_dev = np.abs(y - base)[~free]
dy = np.abs(y[eb] - y[ea]) / el
if len(cr):
    gap = y[ua] * (1 - ut) + y[ub] * ut - y[la] * (1 - lt) - y[lb] * lt
    print('  ', len(cr), 'ust gecit, en dar', round(gap.min(), 1), 'm, medyan', round(float(np.median(gap)), 1), 'm;', grade_level, 'hemzemin')
print('   zeminden sapma p50/p95/max', *np.round(np.percentile(ways_dev, [50, 95, 100]), 2),
      ' egim p50/p95/max', *np.round(np.percentile(dy, [50, 95, 100]), 3), ' nokta', nv)


# ----------------------------------------------------------------- polygons
def rings_of(e):
    """Outer rings of a boundary relation, stitched from its member ways."""
    parts = [geom(m) for m in e.get('members', []) if m['type'] == 'way' and m.get('role') in ('outer', '') and m.get('geometry')]
    out = []
    while parts:
        r = parts.pop()
        go = True
        while go and r[0] != r[-1]:
            go = False
            for i, q in enumerate(parts):
                if q[0] == r[-1]:
                    r = r + q[1:]
                elif q[-1] == r[-1]:
                    r = r + q[::-1][1:]
                elif q[-1] == r[0]:
                    r = q[:-1] + r
                elif q[0] == r[0]:
                    r = q[::-1][:-1] + r
                else:
                    continue
                parts.pop(i)
                go = True
                break
        if len(r) > 3:
            out.append(r)
    return out


print('mahalleler')
quarters = []
kec = None
for e in load('ilce'):
    if e['type'] == 'relation' and 'Keçiören' in e.get('tags', {}).get('name', ''):
        kec = max(rings_of(e), key=lambda r: abs(area2(r)))
for e in load('mahalle', 'x_mahalle'):
    if e['type'] != 'relation':
        continue
    name = e['tags'].get('name', '').replace(' Mahallesi', '').replace(' Mah.', '').strip()
    rs = rings_of(e)
    if not name or not rs:
        continue
    r = max(rs, key=lambda q: abs(area2(q)))
    x0, x1 = min(p[0] for p in r), max(p[0] for p in r)
    z0, z1 = min(p[1] for p in r), max(p[1] for p in r)
    if x1 < -HALF or x0 > HALF or z1 < -HALF or z0 > HALF:
        continue
    r = simplify(r, 4)
    # label point: the roomiest spot of the part that is on the map
    best = (-1, 0, 0)
    for i in range(1, 16):
        for j in range(1, 16):
            x = max(x0, -HALF) + (min(x1, HALF) - max(x0, -HALF)) * i / 16
            z = max(z0, -HALF) + (min(z1, HALF) - max(z0, -HALF)) * j / 16
            if inside(r, x, z):
                d = min(seg_near(r[k - 1], r[k], x, z)[0] for k in range(len(r)))
                if d > best[0]:
                    best = (d, x, z)
    mx, mz = best[1], best[2]
    in_kec = bool(kec) and inside(kec, mx, mz)
    quarters.append(dict(name=name, ring=r, x=mx, z=mz, kec=in_kec))
quarters.sort(key=lambda q: q['name'])
print('  ', len(quarters), 'mahalle,', sum(q['kec'] for q in quarters), 'tanesi Keçiören')

GREEN = ['park', 'cim', 'orman', 'mezarlik', 'saha', 'su', 'cali', 'askeri']
greens = []
for e in load('green', 'x_green_*'):
    t = e.get('tags', {})
    if e['type'] != 'way':
        continue
    lu, le, na = t.get('landuse'), t.get('leisure'), t.get('natural')
    k = ('su' if na == 'water' else 'mezarlik' if lu == 'cemetery' else 'orman' if lu == 'forest' or na == 'wood'
         else 'saha' if le == 'pitch' else 'park' if le in ('park', 'garden') else 'cali' if na == 'scrub'
         else 'askeri' if lu == 'military' else 'cim' if lu in ('grass', 'recreation_ground') or na == 'grass' else None)
    p = geom(e)
    if not k or len(p) < 4 or p[0] != p[-1]:
        continue
    if all(abs(q[0]) > HALF or abs(q[1]) > HALF for q in p):
        continue
    p = simplify(p, .8)[:-1]
    if len(p) >= 3 and abs(area2(p)) / 2 > 30:
        greens.append((k, p, abs(area2(p))))
greens.sort(key=lambda g: -g[2])
streams = [simplify(geom(e), 1.5) for e in load('green', 'x_green_*')
           if e.get('tags', {}).get('waterway') in ('river', 'stream', 'canal') and e['tags'].get('tunnel', 'no') == 'no']

nodes = defaultdict(list)
for e in load('n_hw'):
    x, z = proj(e['lat'], e['lon'])
    if abs(x) < HALF and abs(z) < HALF:
        nodes[e['tags']['highway']].append((x, z, e['tags'].get('name', '').strip()))
for e in load('n_tree'):
    for x, z in ([proj(e['lat'], e['lon'])] if e['type'] == 'node' else
                 [(a, b) for a, b, _, _ in walk(geom(e), 8)]):
        if abs(x) < HALF and abs(z) < HALF:
            nodes['tree'].append((x, z, ''))
print('  ', {k: len(v) for k, v in nodes.items()}, len(greens), 'yesil alan')

# ------------------------------------------------------------------ output
class Bytes:
    def __init__(self):
        self.b = bytearray()

    def u(self, v):
        v = int(v)
        assert v >= 0, v
        while v > 127:
            self.b.append(v & 127 | 128)
            v >>= 7
        self.b.append(v)

    def s(self, v):
        v = int(v)
        self.u(v << 1 if v >= 0 else (-v << 1) - 1)


strings, sidx = [''], {'': 0}


def sid(s):
    if s not in sidx:
        sidx[s] = len(strings)
        strings.append(s)
    return sidx[s]


sect = {}


def section(name):
    sect[name] = Bytes()
    return sect[name]


# street names first, most used first, so their ids are short
for nm, _ in Counter(w['name'] for w in ways if w['name']).most_common():
    sid(nm)

o = section('elev')
hi, lo = bytearray(), bytearray()
for j in range(n):
    for i in range(n):
        a = Hq[j, i - 1] if i else 0
        b = Hq[j - 1, i] if j else 0
        c = Hq[j - 1, i - 1] if i and j else 0
        d = int(Hq[j, i]) - int(a + b - c)
        d = d << 1 if d >= 0 else (-d << 1) - 1
        hi.append(d >> 8)
        lo.append(d & 255)
o.b += hi + lo

ways.sort(key=lambda w: (TYPES.index(w['kind']), w['q'][0][0] // 4000, w['q'][0][1]))
o = section('roads')
o.u(len(ways))
lx = lz = 0
for w in ways:
    o.u(TYPES.index(w['kind']))
    o.u(w['one'] | w['bridge'] << 1 | w['tunnel'] << 2 | w['ring'] << 3 | (w['layer'] + 3) << 4)
    o.u(round(w['hw'] * 20))
    o.u(sid(w['name']))
    o.u(len(w['q']) << 1 | any(w['dk']))
    for x, z in w['q']:
        o.s(x - lx)
        o.s(z - lz)
        lx, lz = x, z
    for v in w['v']:                # height above the natural ground, 5 cm steps
        o.s(round((y[v] - base[v]) * 20))
    if any(w['dk']):
        o.b += bytes(int(d) for d in w['dk'])


def tile_key(r):
    fx_, fz_ = int((r['x'] + 6000) // FAR_TILE), int((r['z'] + 6000) // FAR_TILE)
    nx_, nz_ = int((r['x'] + 6000) // NEAR_TILE), int((r['z'] + 6000) // NEAR_TILE)
    return fz_, fx_, nz_, nx_, r['b']['id'], not r['first']


rects.sort(key=tile_key)
N = len(rects)
cols = defaultdict(bytearray)
for r in rects:
    for c, v in (('x', round((r['x'] + 6000) * Q)), ('z', round((r['z'] + 6000) * Q))):
        cols[c + '2'].append(v >> 16)
        cols[c + '1'].append(v >> 8 & 255)
        cols[c + '0'].append(v & 255)
    for c, v in (('w', round(r['hx'] * Q)), ('d', round(r['hz'] * Q))):
        cols[c + '1'].append(v >> 8)
        cols[c + '0'].append(v & 255)
    cols['r'].append(r['yaw'])
    cols['f'].append(r['b']['lv'])
    cols['k'].append(KINDS.index(r['b']['kind']) | r['face'] << 4 | r['shops'] << 6 | r['first'] << 7)
o = section('bld')
o.u(N)
for c in ('x2', 'x1', 'x0', 'z2', 'z1', 'z0', 'w1', 'w0', 'd1', 'd0', 'r', 'f', 'k'):
    o.b += cols[c]
named = [(i, r['b']) for i, r in enumerate(rects) if r['first'] and r['b']['name']]
o.u(len(named))
last = 0
for i, b in named:
    o.u(i - last)
    o.u(sid(b['name']))
    last = i
addr = [(i, r['b']) for i, r in enumerate(rects) if r['first'] and r['b']['no'] and len(r['b']['no']) < 9]
o.u(len(addr))
last = 0
for i, b in addr:
    o.u(i - last)
    o.u(sid(b['street']))
    o.u(sid(b['no']))
    last = i


def write_poly(o, p):
    o.u(len(p))
    ax_, az_ = 0, 0
    for x, z in p:
        x, z = round(x * 2), round(z * 2)        # half a metre is plenty
        o.s(x - ax_)
        o.s(z - az_)
        ax_, az_ = x, z


o = section('quarters')
o.u(len(quarters))
for q in quarters:
    o.u(sid(q['name']))
    o.u(q['kec'])
    o.s(round(q['x']))
    o.s(round(q['z']))
    write_poly(o, q['ring'][:-1])
o.u(1 if kec else 0)
if kec:
    write_poly(o, simplify(kec, 6)[:-1])

o = section('greens')
o.u(len(greens))
for k_, p, _ in greens:
    o.u(GREEN.index(k_))
    write_poly(o, p)
o.u(len(streams))
for p in streams:
    write_poly(o, p)

PC = [c for c, _ in CAT]
seen = set()
plist = []
for cat, name, x, z, a in sorted(pois, key=lambda p: -p[4]):
    key = (cat, name, round(x / 150), round(z / 150))
    if key in seen:
        continue
    seen.add(key)
    plist.append((cat, name, x, z, a))
o = section('pois')
o.u(len(plist))
for cat, name, x, z, a in plist:
    o.u(PC.index(cat))
    o.u(sid(name))
    o.s(round(x))
    o.s(round(z))
    o.u(round(math.sqrt(a)))

o = section('points')
for kind in ('traffic_signals', 'crossing', 'bus_stop', 'speed_camera', 'tree'):
    v = sorted(nodes[kind], key=lambda p: (p[0] // 200, p[1]))
    o.u(len(v))
    lx = lz = 0
    for x, z, nm in v:
        x, z = round(x * Q), round(z * Q)
        o.s(x - lx)
        o.s(z - lz)
        lx, lz = x, z
        if kind == 'bus_stop':
            o.u(sid(nm))

o = section('strings')
o.b += '\n'.join(s.replace('\n', ' ') for s in strings).encode('utf-8')

head = json.dumps(dict(
    lat0=LAT0, lon0=LON0, kx=round(KX, 4), kz=KZ, half=HALF, datum=datum,
    dem=dict(n=n, step=DEM_STEP, half=DEM_HALF), types=TYPES, kinds=KINDS, greens=GREEN, pois=PC,
    sections=[[k_, len(v.b)] for k_, v in sect.items()],
), separators=(',', ':'))
raw = b''.join(bytes(v.b) for v in sect.values())
packed = zlib.compress(raw, 9)
for k_, v in sect.items():
    print('   %-9s %8d -> %7d' % (k_, len(v.b), len(zlib.compress(bytes(v.b), 9))))
text = base64.b64encode(packed).decode()
with open(OUT, 'w', encoding='utf-8') as f:
    f.write('// Generated by scripts/build-world.py — do not edit.\n')
    f.write('// Map data (c) OpenStreetMap contributors, ODbL 1.0. Elevation: Terrain Tiles (SRTM and others).\n')
    f.write('export const HEAD = ' + head + ';\n')
    f.write("export const DATA = '" + text + "';\n")
print('yazildi:', OUT, round(os.path.getsize(OUT) / 1024), 'KB,', len(strings), 'metin')
