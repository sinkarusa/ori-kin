/**
 * Instantaneous (first-order) mobility of a rigid-panel mechanism from the
 * rank of its screw loop Jacobian.
 *
 * Hinge h has the unit screw $_h = (u; p × u), u = unit(b − a), p = a, which
 * is the twist of its right panel relative to its left panel per unit angle.
 * Every dual-graph loop must close: Σ sign · θ̇_h · $_h = 0 (sign + for a
 * left→right crossing). Stacking six rows per loop gives J (6L × H) and
 *   dof = H − rank(J).
 * Hinges outside every loop are free columns. The result is a first-order
 * count: at singular poses (e.g. the flat state of zero-thickness patterns)
 * it exceeds the finite mobility.
 */
import type { Mechanism } from './mechanism';

export interface Mobility {
  rank: number;
  dof: number;
}

export interface MobilityOptions {
  /** Relative rank tolerance against the largest scaled column norm. */
  tol?: number;
  /** Cap on the dense factorisation cost, 6L · H · min(6L, H) multiply-adds. */
  maxWork?: number;
}

/** Default relative rank tolerance; needs closure/coordinate noise ≲ 1e-10 · size. */
export const RANK_TOL = 1e-8;
/** Default work cap (≈ 0.3–1 s); about 500 hinges for planar crease patterns. */
export const MAX_WORK = 4e8;

/** Coplanarity and normal-agreement tolerances for detecting the flat state. */
const FLAT_TOL = 1e-9;

/**
 * Mobility at vertex positions (xyz packed, same indexing as model.flat).
 *
 * Flat positions (all vertices coplanar, all panels facing one side) use the
 * shifted axes of a thickness-T model: valley hinges at +n·T/2 and mountain
 * hinges at −n·T/2, where n is the common CCW panel normal (+z for model.flat).
 * Thickness 0 gives the midplane axes. Posed (non-flat) positions always use
 * the zero-thickness hinge lines and ignore thickness: shifted axes carried
 * rigidly by two panels only coincide at poses closed for the thick model, so
 * use mobilityFromAxes with solver-closed axes for those.
 * Returns null when the problem exceeds maxWork.
 */
export function mobility(
  model: Mechanism,
  positions: Float64Array,
  thickness: number,
  options: MobilityOptions = {},
): Mobility | null {
  if (!(thickness >= 0)) throw new RangeError(`thickness must be non-negative, got ${thickness}`);
  const { hinges } = model;
  const n = thickness > 0 ? flatNormal(model, positions) : null;
  const axes = new Float64Array(6 * hinges.length);
  for (let h = 0; h < hinges.length; h++) {
    const { a, b, kind } = hinges[h];
    const s = n ? (kind === 'V' ? 0.5 : -0.5) * thickness : 0;
    for (let k = 0; k < 3; k++) {
      const shift = n ? s * n[k] : 0;
      axes[6 * h + k] = positions[3 * a + k] + shift;
      axes[6 * h + 3 + k] = positions[3 * b + k] + shift;
    }
  }
  return mobilityFromAxes(model, axes, options);
}

/**
 * Mobility from explicit hinge axes: per hinge, in model.hinges order, the
 * world endpoints a then b (6 numbers; direction a → b). Only meaningful when
 * the axes come from a pose that closes every loop to within ≪ tol · size.
 */
export function mobilityFromAxes(
  model: Mechanism,
  axes: Float64Array,
  options: MobilityOptions = {},
): Mobility | null {
  const tol = options.tol ?? RANK_TOL;
  const maxWork = options.maxWork ?? MAX_WORK;
  const H = model.hinges.length;
  if (axes.length !== 6 * H) throw new RangeError(`expected ${6 * H} axis coordinates, got ${axes.length}`);
  const loops = model.loops.filter((loop) => loop.length > 0);
  const m = 6 * loops.length;
  if (m === 0 || H === 0) return { rank: 0, dof: H };
  if (m * H * Math.min(m, H) > maxWork) return null;

  // Scale: centre the axis points and divide by their spread so moment rows
  // are O(1) like direction rows; the rank is invariant under this similarity.
  const c = [0, 0, 0];
  for (let i = 0; i < 2 * H; i++) for (let k = 0; k < 3; k++) c[k] += axes[3 * i + k] / (2 * H);
  let size = 0;
  for (let i = 0; i < 2 * H; i++) {
    const dx = axes[3 * i] - c[0], dy = axes[3 * i + 1] - c[1], dz = axes[3 * i + 2] - c[2];
    size = Math.max(size, Math.hypot(dx, dy, dz));
  }
  if (!(size > 0) || !Number.isFinite(size)) throw new RangeError('hinge axes are degenerate or not finite');

  // Unit screws in scaled coordinates.
  const screw = new Float64Array(6 * H);
  for (let h = 0; h < H; h++) {
    const o = 6 * h;
    const px = (axes[o] - c[0]) / size, py = (axes[o + 1] - c[1]) / size, pz = (axes[o + 2] - c[2]) / size;
    let ux = axes[o + 3] - axes[o], uy = axes[o + 4] - axes[o + 1], uz = axes[o + 5] - axes[o + 2];
    const len = Math.hypot(ux, uy, uz);
    if (!(len > FLAT_TOL * size)) throw new RangeError(`hinge ${h} has a degenerate axis`);
    ux /= len; uy /= len; uz /= len;
    screw.set([ux, uy, uz, py * uz - pz * uy, pz * ux - px * uz, px * uy - py * ux], o);
  }

  // Column-major J: column h, row 6ℓ + k.
  const J = new Float64Array(m * H);
  loops.forEach((loop, l) => {
    for (const id of loop) {
      const h = Math.abs(id) - 1;
      if (!Number.isInteger(id) || h < 0 || h >= H) throw new RangeError(`loop ${l} has invalid hinge id ${id}`);
      const sign = Math.sign(id);
      for (let k = 0; k < 6; k++) J[h * m + 6 * l + k] += sign * screw[6 * h + k];
    }
  });
  const rank = numericRank(J, m, H, tol);
  return { rank, dof: H - rank };
}

/** Common CCW normal of flat positions, or null when the positions are posed. */
function flatNormal(model: Mechanism, p: Float64Array): number[] | null {
  const sum = [0, 0, 0];
  const normals: number[][] = [];
  for (const { vertices } of model.panels) {
    const nv = [0, 0, 0];
    for (let i = 0; i < vertices.length; i++) {
      const a = 3 * vertices[i], b = 3 * vertices[(i + 1) % vertices.length];
      nv[0] += (p[a + 1] - p[b + 1]) * (p[a + 2] + p[b + 2]);
      nv[1] += (p[a + 2] - p[b + 2]) * (p[a] + p[b]);
      nv[2] += (p[a] - p[b]) * (p[a + 1] + p[b + 1]);
    }
    const len = Math.hypot(nv[0], nv[1], nv[2]);
    if (!(len > 0)) return null;
    normals.push(nv.map((x) => x / len));
    for (let k = 0; k < 3; k++) sum[k] += nv[k];
  }
  const len = Math.hypot(sum[0], sum[1], sum[2]);
  if (!(len > 0)) return null;
  const n = sum.map((x) => x / len);
  for (const nv of normals) if (nv[0] * n[0] + nv[1] * n[1] + nv[2] * n[2] < 1 - FLAT_TOL) return null;

  // All vertices on one plane.
  const N = p.length / 3;
  let d0 = 0, extent = 0;
  for (let v = 0; v < N; v++) d0 += (p[3 * v] * n[0] + p[3 * v + 1] * n[1] + p[3 * v + 2] * n[2]) / N;
  for (let v = 0; v < N; v++) for (let k = 0; k < 3; k++) extent = Math.max(extent, Math.abs(p[3 * v + k] - p[k]));
  for (let v = 0; v < N; v++) {
    const d = p[3 * v] * n[0] + p[3 * v + 1] * n[1] + p[3 * v + 2] * n[2] - d0;
    if (Math.abs(d) > FLAT_TOL * Math.max(extent, 1e-300)) return null;
  }
  return n;
}

/**
 * Rank by Householder QR with column pivoting (column-major A, m × n,
 * overwritten). Stops when the largest remaining column norm falls below
 * tol × the largest initial column norm.
 */
export function numericRank(A: Float64Array, m: number, n: number, tol: number): number {
  const perm = Array.from({ length: n }, (_, j) => j);
  let first = 0;
  const steps = Math.min(m, n);
  for (let k = 0; k < steps; k++) {
    // Exact trailing column norms (no downdating, so no cancellation drift).
    let best = -1, bestNorm = -1;
    for (let j = k; j < n; j++) {
      const col = perm[j] * m;
      let s = 0;
      for (let i = k; i < m; i++) s += A[col + i] * A[col + i];
      if (s > bestNorm) { bestNorm = s; best = j; }
    }
    const norm = Math.sqrt(bestNorm);
    if (k === 0) first = norm;
    if (!(norm > tol * first) || first === 0) return k;
    [perm[k], perm[best]] = [perm[best], perm[k]];

    // Householder reflector v = x − αe₀, α = −sign(x₀)‖x‖, on column k rows k..m−1.
    const ck = perm[k] * m;
    const x0 = A[ck + k];
    const alpha = x0 >= 0 ? -norm : norm;
    A[ck + k] = x0 - alpha;
    const vnorm2 = bestNorm - x0 * x0 + A[ck + k] * A[ck + k];
    if (vnorm2 > 0) {
      for (let j = k + 1; j < n; j++) {
        const cj = perm[j] * m;
        let dot = 0;
        for (let i = k; i < m; i++) dot += A[ck + i] * A[cj + i];
        const f = (2 * dot) / vnorm2;
        if (f !== 0) for (let i = k; i < m; i++) A[cj + i] -= f * A[ck + i];
      }
    }
    A[ck + k] = alpha;
  }
  return steps;
}
