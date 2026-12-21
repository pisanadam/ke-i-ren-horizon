import { ELEV } from './cityData.js';

/**
 * The hills, from the real elevation model.
 *
 * Heights are metres above `DATUM` (see cityData.js) on a forty-metre grid,
 * read back through a uniform cubic B-spline: the surface and its slope are
 * both continuous, so a car crossing from one grid square to the next never
 * feels the seam. `scripts/build-world.py` grades the roads against exactly
 * this function, which is why it must not change on one side only.
 */
const { n: N, step: STEP, half: HALF, h: H } = ELEV;

export function baseHeight(x, z) {
  const u = (x + HALF) / STEP;
  const v = (z + HALF) / STEP;
  let i = Math.floor(u);
  let j = Math.floor(v);
  i = i < 1 ? 1 : i > N - 3 ? N - 3 : i;
  j = j < 1 ? 1 : j > N - 3 ? N - 3 : j;
  let s = u - i;
  let t = v - j;
  s = s < 0 ? 0 : s > 1 ? 1 : s;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const s2 = s * s;
  const s3 = s2 * s;
  const t2 = t * t;
  const t3 = t2 * t;
  const a0 = 1 - 3 * s + 3 * s2 - s3;
  const a1 = 4 - 6 * s2 + 3 * s3;
  const a2 = 1 + 3 * s + 3 * s2 - 3 * s3;
  const b0 = 1 - 3 * t + 3 * t2 - t3;
  const b1 = 4 - 6 * t2 + 3 * t3;
  const b2 = 1 + 3 * t + 3 * t2 - 3 * t3;
  const k0 = (j - 1) * N + i - 1;
  const k1 = k0 + N;
  const k2 = k1 + N;
  const k3 = k2 + N;
  return (
    b0 * (a0 * H[k0] + a1 * H[k0 + 1] + a2 * H[k0 + 2] + s3 * H[k0 + 3]) +
    b1 * (a0 * H[k1] + a1 * H[k1 + 1] + a2 * H[k1 + 2] + s3 * H[k1 + 3]) +
    b2 * (a0 * H[k2] + a1 * H[k2 + 1] + a2 * H[k2 + 2] + s3 * H[k2 + 3]) +
    t3 * (a0 * H[k3] + a1 * H[k3 + 1] + a2 * H[k3 + 2] + s3 * H[k3 + 3])
  ) / 36;
}

export function baseNormal(x, z, eps = 2) {
  const nx = baseHeight(x - eps, z) - baseHeight(x + eps, z);
  const nz = baseHeight(x, z - eps) - baseHeight(x, z + eps);
  const ny = 2 * eps;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { x: nx / len, y: ny / len, z: nz / len };
}
