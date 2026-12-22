#!/usr/bin/env python3
"""
Works out what each building in Keciören really looks like from above.

    python3 -I scripts/measure-buildings.py <data-dir> <osm-dir> <dem.npy> <out.json>

OpenStreetMap knows where most buildings stand and what shape they are; for
only a few hundred does it say how many floors they have or what their roof is
like. This script fills that in from open measurements instead of guesses:

  footprints  OpenStreetMap (ODbL); where it has a gap, Microsoft's traced
              footprints as shipped in the Overture buildings release (ODbL)
  roofs       colour of every single roof, out of a cloud-free summer median
              of Sentinel-2 images: a 10 m pixel is a mix of the roofs under
              it, so all roofs are solved for at once
  floors      a regression on modelled heights (3D-GloBFP, CC BY 4.0), measured
              block heights (GHS-BUILT-H, CC BY 4.0), the shape and spacing of
              the building and the length of its shadow in winter images, taught
              with the buildings whose floors somebody did write down

<data-dir> holds ov/building_0.parquet, glob/x.pkl + x2.pkl (3D-GloBFP cut to
the district), ghs/*.tif, s2/all.npz (image stack) and s2/w.json (sun angles).
Needs numpy, scipy, shapely, pyproj, rasterio, scikit-learn and duckdb.
"""
import collections
import glob
import json
import math
import pickle
import sys
import warnings

import duckdb
import numpy as np
import rasterio
from pyproj import Transformer
from rasterio import Affine
from rasterio.features import rasterize
from scipy import sparse
from scipy.ndimage import map_coordinates
from scipy.sparse.linalg import cg
from scipy.spatial import cKDTree
from shapely import Polygon, STRtree, from_wkb, make_valid
from sklearn.ensemble import ExtraTreesRegressor, GradientBoostingRegressor
from sklearn.isotonic import IsotonicRegression

warnings.filterwarnings('ignore')
DATA, OSM, DEM, OUT = sys.argv[1:5]
LAT0, LON0, HALF = 40.002, 32.852, 5200
# the same flat map as build-world.py, or nothing lines up
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 110990.0
rng = 0


def game(lon, lat):
    return (lon - LON0) * KX, -(lat - LAT0) * KZ


# ------------------------------------------------------------- footprints
print('tabanlar')
seen = {}
for pat in ('b[0-9][0-9]', 'x_bld_*'):
    for f in sorted(glob.glob(f'{OSM}/{pat}.json')):
        for e in json.load(open(f, encoding='utf-8'))['elements']:
            if e['type'] == 'way':
                seen[e['id']] = e
L = []
for i, e in seen.items():
    p = [game(v['lon'], v['lat']) for v in e.get('geometry', [])]
    if len(p) > 3 and p[0] == p[-1]:
        L.append(dict(src='osm', id=i, ring=p, tags=e['tags']))
G = [make_valid(Polygon(b['ring'])) for b in L]
tree = STRtree(G)
rows = duckdb.connect().execute(
    "INSTALL spatial; LOAD spatial; SELECT sources[1].dataset, ST_AsWKB(geometry) FROM read_parquet(?)",
    [f'{DATA}/ov/building_0.parquet']).fetchall()
for ds, wkb in rows:
    if ds == 'OpenStreetMap':
        continue
    g = from_wkb(bytes(wkb))
    if g.geom_type == 'MultiPolygon':
        g = max(g.geoms, key=lambda a: a.area)
    p = [game(*v[:2]) for v in g.exterior.coords]
    a = make_valid(Polygon(p))
    x, z = a.centroid.x, a.centroid.y
    if abs(x) > HALF or abs(z) > HALF or a.area < 24:
        continue
    if sum(a.intersection(G[j]).area for j in tree.query(a)) > .12 * a.area:
        continue
    L.append(dict(src='ms', id=10 ** 12 + round(x * 10 + 60000) * 200000 + round(z * 10 + 60000), ring=p, tags={}))
G = [make_valid(Polygon(b['ring'])) for b in L]
n = len(L)
A = np.array([g.area for g in G])
C = np.array([(g.centroid.x, g.centroid.y) for g in G])
print('  ', n, collections.Counter(b['src'] for b in L))

# ----------------------------------------------------------------- images
print('uydu')
S2 = np.load(f'{DATA}/s2/all.npz')
X0, Y1 = float(S2['x0']), float(S2['y1'])
utm = Transformer.from_crs(4326, 32636, always_xy=True)
BANDS = ('red', 'green', 'blue', 'nir')
summer = {b: np.median(np.stack([S2[k] for k in S2.files if k[0] == 's' and k.endswith('_' + b)]), 0) for b in BANDS}
H, W = summer['red'].shape


def pixel(x, z):
    """Game metres to image column and row."""
    e, no = utm.transform(np.asarray(x) / KX + LON0, -np.asarray(z) / KZ + LAT0)
    return (np.asarray(e) - X0) / 10 - .5, (Y1 - np.asarray(no)) / 10 - .5


def sample(im, x, z):
    c, r = pixel(x, z)
    return map_coordinates(im, [r, c], order=1, mode='nearest')


K = 5                                            # two-metre cells under each pixel
shapes = []
for i, b in enumerate(L):
    r = np.asarray(b['ring'])
    c, q = pixel(r[:, 0], r[:, 1])
    shapes.append((make_valid(Polygon(np.c_[(c + .5) * K, (q + .5) * K])), i + 1))
label = rasterize(shapes, out_shape=(H * K, W * K), dtype='int32', transform=Affine.identity())
cover = (label > 0).reshape(H, K, W, K).mean((1, 3))

yy, xx = np.nonzero(label)
own = label[yy, xx] - 1
cy, cx = (yy + .5) / K - .5, (xx + .5) / K - .5
iy, ix = np.round(cy).astype(int), np.round(cx).astype(int)


def blur(d):
    return np.exp(-.5 * (d / .62) ** 2)


R, Q, V = [], [], []
for a in (-1, 0, 1):
    for b in (-1, 0, 1):
        ok = (iy + a >= 0) & (iy + a < H) & (ix + b >= 0) & (ix + b < W)
        R.append(((iy + a) * W + ix + b)[ok])
        Q.append(own[ok])
        V.append((blur(iy + a - cy) * blur(ix + b - cx))[ok])
norm = blur(np.arange(-1, 2)).sum() ** 2 * K * K
mix = sparse.csr_matrix((np.concatenate(V) / norm, (np.concatenate(R), np.concatenate(Q))), shape=(H * W, n))
built = np.asarray(mix.sum(1)).ravel()
cell = (np.arange(H * W) // W // 12) * (W // 12 + 1) + (np.arange(H * W) % W) // 12
ng = cell.max() + 1
open_ = sparse.csr_matrix((np.clip(1 - built, 0, 1), (np.arange(H * W), cell)), shape=(H * W, ng))
use = built > .05
M = sparse.hstack([mix, open_]).tocsr()[use]
lam = np.r_[np.full(n, .12), np.full(ng, .05)]
MtM = (M.T @ M + sparse.diags(lam)).tocsr()
roof = np.zeros((n, 4))
for q, k in enumerate(BANDS):
    im = summer[k]
    prior = np.r_[sample(im, C[:, 0], C[:, 1]), np.full(ng, np.median(im.ravel()[built < .02]))]
    x, _ = cg(MtM, M.T @ im.ravel()[use] + lam * prior, x0=prior, maxiter=60, rtol=1e-5)
    roof[:, q] = x[:n]
roof = np.clip(roof, .01, 1)
red = (roof[:, 0] - roof[:, 1]) / (roof[:, 0] + roof[:, 1])

# ------------------------------------------------------------------ slope
dem = np.load(DEM).astype(float)
k = np.exp(-.5 * (np.arange(-4, 5) / 1.25) ** 2)
k /= k.sum()
for ax in (0, 1):
    dem = np.apply_along_axis(lambda m: np.convolve(np.pad(m, 4, 'edge'), k, 'valid'), ax, dem)


def land(x, z):
    lon, lat = LON0 + np.asarray(x) / KX, LAT0 - np.asarray(z) / KZ
    a = ((lon + 180) / 360 * 8192 - 4841) * 256 - .5
    b = ((1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * 8192 - 3099) * 256 - .5
    return map_coordinates(dem, [b, a], order=1, mode='nearest')


# ----------------------------------------------------------------- shadow
# Brightness of the ground behind the building in winter against summer, read
# off at the spots a roof edge 2, 5, 8 … 59 m up would just reach.
print('golge')
sun = json.load(open(f'{DATA}/s2/w.json'))
STEPS, HS = np.arange(1, 121, 4.), np.arange(2, 62, 3.)
rings = [np.asarray(b['ring']) - c for b, c in zip(L, C)]
gx, gy = np.meshgrid(np.arange(W), np.arange(H))
lo, la = Transformer.from_crs(32636, 4326, always_xy=True).transform(X0 + 10 * (gx + .5), Y1 - 10 * (gy + .5))
dn, de = np.gradient(land((lo - LON0) * KX, -(la - LAT0) * KZ), 10)
dn = -dn


def lit(el, az):
    return np.maximum(.15, (math.sin(el) - math.cos(el) * (math.cos(az) * dn + math.sin(az) * de)) / np.sqrt(1 + dn ** 2 + de ** 2)) / math.sin(el)


grey = sum(summer[b] for b in BANDS[:3]) / 3
g0 = land(C[:, 0], C[:, 1])
dates = [d for d in range(len(sun)) if S2[f'w{d:02d}_red'].mean() < .15]      # not the ones with snow
shade, block, reach = (np.zeros((n, len(HS))) for _ in range(3))
me = np.arange(n)
for d in dates:
    el, az = math.radians(sun[d][1]), math.radians(sun[d][2])
    rat = sum(S2[f'w{d:02d}_{b}'] for b in BANDS[:3]) / 3 / np.maximum(grey, .03) / lit(el, az) * lit(math.radians(63), math.radians(140))
    rat /= np.median(rat)
    ux, uz = -math.sin(az), math.cos(az)
    edge = np.array([(r @ [ux, uz]).max() for r in rings])
    wide = np.array([np.ptp(r @ [-uz, ux]) * .28 for r in rings])
    tall = np.maximum.accumulate(np.stack([land(C[:, 0] + ux * (edge + s), C[:, 1] + uz * (edge + s)) for s in STEPS], 1)
                                 - g0[:, None] + STEPS[None] * math.tan(el), 1)
    for j, h in enumerate(HS):
        i = np.clip((tall < h).sum(1), 1, len(STEPS) - 1)
        a, b = tall[me, i - 1], tall[me, i]
        s = STEPS[i - 1] + 4 * np.clip((h - a) / np.maximum(b - a, 1e-3), 0, 1)
        reach[:, j] += s / len(dates)
        x, z = C[:, 0] + ux * (edge + s), C[:, 1] + uz * (edge + s)
        for q in (-1, 0, 1):
            shade[:, j] += sample(rat, x - uz * wide * q, z + ux * wide * q) / 3 / len(dates)
        block[:, j] += sample(cover, x, z) / len(dates)

# --------------------------------------------------------- heights of others
print('yukseklik verileri')
P3, H3 = [], []
for k in ('x', 'x2'):
    for r, p, parts in pickle.load(open(f'{DATA}/glob/{k}.pkl', 'rb')):
        P3.append(make_valid(Polygon([game(*v) for v in (p[:parts[1]] if len(parts) > 1 else p)])))
        H3.append(r['Height'])
H3 = np.array(H3)
t3 = STRtree(P3)
mod = np.full(n, np.nan)
for i, g in enumerate(G):
    js = t3.query(g)
    if len(js):
        a = np.array([g.intersection(P3[j]).area for j in js])
        if a.sum() > .2 * A[i]:
            mod[i] = (a * H3[js]).sum() / a.sum()
dist, near = cKDTree(C).query(C, k=25)
modn = np.nan_to_num(np.nanmedian(mod[near[:, :16]], 1), nan=12.)
mod = np.where(np.isnan(mod), modn, mod)
with rasterio.open(glob.glob(f'{DATA}/ghs/*.tif')[0]) as r:
    w = r.window(32.7, 39.9, 33.0, 40.1)
    im = np.clip(r.read(1, window=w).astype(float), 0, 200)
    co, ro = ~r.window_transform(w) * (C[:, 0] / KX + LON0, -C[:, 1] / KZ + LAT0)
ghs = map_coordinates(im, [ro - .5, co - .5], order=1, mode='nearest')

# ----------------------------------------------------------------- floors
print('katlar')
#: written down as 39 storeys, but the winter pictures show it throwing the
#: same short shadow as the four-storey row it stands in: a slip of the key
MISTAKEN = {405261223}
known = np.zeros(n)
for i, b in enumerate(L):
    t = b['tags']
    if b['id'] in MISTAKEN:
        continue
    try:
        known[i] = float(t.get('building:levels', '0').split(';')[0].split(',')[0])
    except ValueError:
        pass
    if not known[i] and 'height' in t:
        try:
            known[i] = max(1, round(float(t['height'].replace('m', '')) / 3.1))
        except ValueError:
            pass
per = np.array([np.hypot(*np.diff(r, axis=0).T).sum() for r in rings])
kinds = ('apartments', 'house', 'school', 'mosque', 'residential', 'commercial', 'industrial', 'hospital', 'university', 'yes', '')
dark = np.maximum(0, .95 - shade).cumsum(1)
X = np.nan_to_num(np.column_stack([
    mod, modn, ghs, np.log(A), A / per, per ** 2 / A, np.log(np.median(A[near[:, 1:]], 1)), dist[:, 1], np.log(np.pi * dist[:, 24] ** 2),
    shade, dark[:, [2, 4, 7, 11, 15, 19]], shade - np.median(shade[near[:, 1:13]], 1), block[:, ::2], reach[:, [3, 8]],
    red, roof[:, :3].mean(1), roof[:, 3], [[b['tags'].get('building', '') == k for k in kinds] for b in L]]).astype(float), nan=15.)
I = np.where((known > 0) & (A > 40))[0]
Y = np.log(known[I] + 1)
area = np.floor(C[I, 0] / 350).astype(int) * 1000 + np.floor(C[I, 1] / 350).astype(int)
fold = np.array([(a * 7919 >> 3) % 8 for a in area])
wt = 1 / np.sqrt([(area == a).sum() for a in area])


def fit(tr):
    ms = [ExtraTreesRegressor(500, min_samples_leaf=2, max_features=.4, n_jobs=4, random_state=rng),
          GradientBoostingRegressor(n_estimators=250, max_depth=3, learning_rate=.05, subsample=.6, max_features=.3, random_state=rng)]
    for m in ms:
        m.fit(X[I[tr]], Y[tr], sample_weight=wt[tr])
    return lambda x: np.exp(sum(m.predict(x) for m in ms) / 2) - 1


held = np.zeros(len(I))
for f in range(8):                               # each test block is a part of town the model has not seen
    held[fold == f] = fit(fold != f)(X[I[fold == f]])
iso = IsotonicRegression(out_of_bounds='clip').fit(np.log(held + 1), Y, sample_weight=wt)


def level(p):
    """Undo the pull towards the average, half way: the steps of the fit are themselves noisy."""
    q = np.log(p + 1)
    return np.maximum(1, np.round(np.exp((iso.predict(q) + q) / 2) - 1))


for a, b in ((1, 40), (1, 2), (3, 4), (5, 6), (7, 9), (10, 14), (15, 40)):
    m = (known[I] >= a) & (known[I] <= b)
    e = np.abs(level(held)[m] - known[I][m])
    print(f'   {a:2d}-{b:2d} katli {m.sum():4d} bina: en fazla 1 kat sapan %{100 * (e <= 1).mean():.0f}, 2 kat %{100 * (e <= 2).mean():.0f}, ortalama sapma {e.mean():.1f}')
floors = np.where(known > 0, np.maximum(1, np.round(known)), level(fit(np.ones(len(I), bool))(X)))
print('   dagilim', dict(sorted(collections.Counter(floors.astype(int)).items())))

json.dump([dict(id=b['id'], src=b['src'], ring=[[round(x, 2), round(z, 2)] for x, z in b['ring']], tags=b['tags'],
                floors=int(min(60, floors[i])), known=bool(known[i] > 0), roof=[round(float(v), 4) for v in roof[i, :3]], red=round(float(red[i]), 3))
           for i, b in enumerate(L)], open(OUT, 'w', encoding='utf-8'), ensure_ascii=False)
print('yazildi', OUT)
