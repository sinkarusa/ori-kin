/**
 * Closed-loop kinematics of thick rigid origami with shifted hinge axes
 * (axis-shift method): every hinge is a revolute joint whose axis is the
 * crease line moved off the midplane by +T/2 (valley) or -T/2 (mountain).
 *
 * Each independent loop of the dual graph must close:
 *   T_1(σ_1 θ_1) · T_2(σ_2 θ_2) · … · T_k(σ_k θ_k) = I
 * where T_j is the rotation about hinge j's REST (flat-state) shifted axis
 * line, σ_j = ±1 is the traversal sign (left→right = +1) and the product is
 * the product of exponentials in traversal order starting at the loop's base
 * panel. With one driver hinge held fixed, the remaining loop hinges are
 * solved by damped Gauss–Newton (Levenberg–Marquardt) whose steps are the
 * minimum-change correction, so under-constrained models stay near target.
 *
 * Residual (metres): for every loop, the closure transform G is applied to
 * the base panel's rest vertices; the loop's error is the RMS displacement
 * |G v − v| over those vertices. `residual` is the root-sum-square of the
 * loop errors, i.e. how far, in metres, the base panels would have to move
 * to close all loops. It scales linearly with the model.
 */
import type { Mechanism } from './mechanism';

export interface ClosureResult {
  /** Signed hinge rotations (radians), one per hinge; driver equals target. */
  angles: Float64Array;
  /** Closure residual of `angles` in metres (see module doc). */
  residual: number;
  /** Closure residual of `target` itself, in metres. */
  initialResidual: number;
  /** residual ≤ tolerance. Thick models are often over-constrained and only reach a least-squares minimum. */
  converged: boolean;
}

export interface ClosureOptions {
  /** Absolute tolerance in metres. Default 1e-10 × model diagonal. */
  tolerance?: number;
  /** Default 100. */
  maxIterations?: number;
}

/** Size guards; solveClosure returns null beyond them. */
export const CLOSURE_LIMITS = { maxUnknowns: 800, maxLoops: 2000, maxLoopLength: 64 } as const;

/** 3×4 rigid transform, row-major rotation then translation. */
type Rigid = Float64Array;

interface Loop {
  hinge: number[]; // 0-based hinge index
  sign: number[];
  points: Float64Array; // base-panel rest vertices, xyz
}

interface Axis {
  p: Float64Array;
  d: Float64Array;
}

/**
 * Solve the shifted-axis loop closure near `target` with hinge `driver`
 * (0-based) held at its target value. Returns null if the model exceeds
 * CLOSURE_LIMITS. Throws on malformed input (lengths, loop chains).
 * Hinges outside every loop keep their target value.
 */
export function solveClosure(
  model: Mechanism,
  target: Float64Array,
  thickness: number,
  driver: number,
  options: ClosureOptions = {},
): ClosureResult | null {
  const nH = model.hinges.length;
  if (target.length !== nH) throw new Error(`target has ${target.length} angles for ${nH} hinges`);
  if (!Number.isInteger(driver) || driver < 0 || driver >= nH) throw new Error(`driver ${driver} is not a hinge index`);
  if (!(thickness >= 0) || !Number.isFinite(thickness)) throw new Error(`thickness ${thickness} must be finite and ≥ 0`);
  for (const t of target) if (!Number.isFinite(t)) throw new Error('target angles must be finite');

  if (model.loops.length > CLOSURE_LIMITS.maxLoops) return null;
  for (const l of model.loops) if (l.length > CLOSURE_LIMITS.maxLoopLength) return null;

  const axes = model.hinges.map((h): Axis => {
    const f = model.flat;
    const d = new Float64Array([f[3 * h.b] - f[3 * h.a], f[3 * h.b + 1] - f[3 * h.a + 1], f[3 * h.b + 2] - f[3 * h.a + 2]]);
    const len = Math.hypot(d[0], d[1], d[2]);
    if (!(len > 0)) throw new Error(`hinge ${h.edge} has zero length`);
    for (let i = 0; i < 3; i++) d[i] /= len;
    const shift = (h.kind === 'V' ? 0.5 : -0.5) * thickness;
    return { p: new Float64Array([f[3 * h.a], f[3 * h.a + 1], f[3 * h.a + 2] + shift]), d };
  });

  const loops = model.loops.map((ids, li) => buildLoop(model, ids, li));

  // Unknowns: loop hinges other than the driver.
  const column = new Int32Array(nH).fill(-1);
  const free: number[] = [];
  for (const l of loops) for (const h of l.hinge) if (h !== driver && column[h] < 0) { column[h] = free.length; free.push(h); }
  if (free.length > CLOSURE_LIMITS.maxUnknowns) return null;

  const n = free.length;
  const tol = options.tolerance ?? 1e-10 * modelScale(model.flat);
  const maxIter = options.maxIterations ?? 100;

  const angles = Float64Array.from(target);
  const initialResidual = norm(residuals(loops, axes, angles, null, column).r);
  if (n === 0 || initialResidual <= tol) {
    return { angles, residual: initialResidual, initialResidual, converged: initialResidual <= tol };
  }

  let { r, blocks } = residuals(loops, axes, angles, [], column);
  let cost = norm(r);
  let lambda = -1;
  const trial = new Float64Array(nH);

  for (let iter = 0; iter < maxIter && cost > tol; iter++) {
    // Normal matrix A = JᵀJ from per-loop dense blocks.
    const A = new Float64Array(n * n);
    let maxDiag = 0;
    for (const B of blocks) {
      const k = B.cols.length;
      for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
        let s = 0;
        for (let row = 0; row < B.rows; row++) s += B.J[row * k + i] * B.J[row * k + j];
        A[B.cols[i] * n + B.cols[j]] += s;
      }
    }
    for (let i = 0; i < n; i++) maxDiag = Math.max(maxDiag, A[i * n + i]);
    if (!(maxDiag > 0)) break;
    if (lambda < 0) lambda = 1e-6 * maxDiag;

    // z pulls toward target in the null space; b = Jᵀ(−r − J z).
    const z = new Float64Array(n);
    for (let c = 0; c < n; c++) z[c] = target[free[c]] - angles[free[c]];
    const gradR = jtv(blocks, r, n, null);
    const gradZ = jtv(blocks, null, n, z);

    let accepted = false;
    while (!accepted && lambda <= 1e10 * maxDiag) {
      const M = Float64Array.from(A);
      for (let i = 0; i < n; i++) M[i * n + i] += lambda;
      const L = cholesky(M, n);
      if (L) {
        for (const pull of [true, false]) {
          const rhs = new Float64Array(n);
          for (let c = 0; c < n; c++) rhs[c] = -gradR[c] - (pull ? gradZ[c] : 0);
          const step = cholSolve(L, n, rhs);
          if (pull) for (let c = 0; c < n; c++) step[c] += z[c];
          trial.set(angles);
          for (let c = 0; c < n; c++) trial[free[c]] += step[c];
          const next = norm(residuals(loops, axes, trial, null, column).r);
          if (next < cost) {
            angles.set(trial);
            accepted = true;
            break;
          }
        }
      }
      lambda = accepted ? Math.max(lambda / 3, 1e-15 * maxDiag) : lambda * 4;
    }
    if (!accepted) break;
    const prev = cost;
    ({ r, blocks } = residuals(loops, axes, angles, [], column));
    cost = norm(r);
    if (prev - cost <= 1e-14 * prev) break; // stagnated at least-squares minimum
  }
  return { angles, residual: cost, initialResidual, converged: cost <= tol };
}

function buildLoop(model: Mechanism, ids: number[], li: number): Loop {
  if (ids.length < 2) throw new Error(`loop ${li} has fewer than two hinges`);
  const hinge: number[] = [], sign: number[] = [];
  let start = -1, at = -1;
  for (const id of ids) {
    const h = Math.abs(id) - 1;
    if (!Number.isInteger(id) || id === 0 || h >= model.hinges.length) throw new Error(`loop ${li} has bad hinge id ${id}`);
    const { left, right } = model.hinges[h];
    const [from, to] = id > 0 ? [left, right] : [right, left];
    if (start < 0) start = at = from;
    if (from !== at) throw new Error(`loop ${li} breaks at hinge id ${id}`);
    at = to;
    hinge.push(h);
    sign.push(Math.sign(id));
  }
  if (at !== start) throw new Error(`loop ${li} does not close`);
  const verts = model.panels[start].vertices;
  const points = new Float64Array(3 * verts.length);
  verts.forEach((v, i) => points.set(model.flat.subarray(3 * v, 3 * v + 3), 3 * i));
  return { hinge, sign, points };
}

interface Block {
  cols: number[]; // unknown columns touched by this loop (local order)
  rows: number;
  J: Float64Array; // rows × cols.length
}

/**
 * Stacked residual (G v − v)/√nv for every base vertex of every loop, and,
 * when `blocks` is an array, the per-loop Jacobian blocks w.r.t. unknowns.
 */
function residuals(loops: Loop[], axes: Axis[], angles: Float64Array, blocks: Block[] | null, column: Int32Array) {
  const r: number[] = [];
  for (const loop of loops) {
    const k = loop.hinge.length;
    const T = loop.hinge.map((h, j) => rotation(axes[h], loop.sign[j] * angles[h]));
    // Prefix rotations R_1…R_{j−1} (prefix[0] = I).
    const prefix: Float64Array[] = [IDENTITY_R];
    for (let j = 0; j < k - 1; j++) prefix.push(mulR(prefix[j], T[j]));

    const nv = loop.points.length / 3;
    const w = 1 / Math.sqrt(nv);
    let block: Block | null = null;
    const local = new Map<number, number>();
    if (blocks) {
      const cols: number[] = [];
      for (const h of loop.hinge) if (column[h] >= 0 && !local.has(h)) { local.set(h, cols.length); cols.push(column[h]); }
      block = { cols, rows: 3 * nv, J: new Float64Array(3 * nv * cols.length) };
      blocks.push(block);
    }
    for (let v = 0; v < nv; v++) {
      const x0 = loop.points[3 * v], y0 = loop.points[3 * v + 1], z0 = loop.points[3 * v + 2];
      let y = [x0, y0, z0];
      for (let j = k - 1; j >= 0; j--) {
        y = apply(T[j], y); // y_j = T_j y_{j+1}
        if (!block) continue;
        const h = loop.hinge[j];
        const c = local.get(h);
        if (c === undefined) continue;
        const { p, d } = axes[h];
        const s = loop.sign[j];
        const ux = y[0] - p[0], uy = y[1] - p[1], uz = y[2] - p[2];
        const t = [s * (d[1] * uz - d[2] * uy), s * (d[2] * ux - d[0] * uz), s * (d[0] * uy - d[1] * ux)];
        const P = prefix[j];
        const nc = block.cols.length;
        for (let i = 0; i < 3; i++) {
          block.J[(3 * v + i) * nc + c] += w * (P[3 * i] * t[0] + P[3 * i + 1] * t[1] + P[3 * i + 2] * t[2]);
        }
      }
      r.push(w * (y[0] - x0), w * (y[1] - y0), w * (y[2] - z0));
    }
  }
  return { r, blocks: blocks ?? [] };
}

const IDENTITY_R = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);

/** Rotation by angle about the line (p, d), d unit, right-hand rule. */
function rotation({ p, d }: Axis, angle: number): Rigid {
  const c = Math.cos(angle), s = Math.sin(angle), C = 1 - c;
  const [x, y, z] = d;
  const R = new Float64Array(12);
  R.set([
    c + x * x * C, x * y * C - z * s, x * z * C + y * s,
    y * x * C + z * s, c + y * y * C, y * z * C - x * s,
    z * x * C - y * s, z * y * C + x * s, c + z * z * C,
  ]);
  for (let i = 0; i < 3; i++) R[9 + i] = p[i] - (R[3 * i] * p[0] + R[3 * i + 1] * p[1] + R[3 * i + 2] * p[2]);
  return R;
}

/** Rotation part of a·b (translation unused for direction vectors). */
function mulR(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(12);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    out[3 * i + j] = a[3 * i] * b[j] + a[3 * i + 1] * b[3 + j] + a[3 * i + 2] * b[6 + j];
  }
  return out;
}

function apply(T: Rigid, [x, y, z]: number[]): number[] {
  return [
    T[0] * x + T[1] * y + T[2] * z + T[9],
    T[3] * x + T[4] * y + T[5] * z + T[10],
    T[6] * x + T[7] * y + T[8] * z + T[11],
  ];
}

/** Jᵀr (when r given) or JᵀJ z (when z given) using the loop blocks. */
function jtv(blocks: Block[], r: number[] | null, n: number, z: Float64Array | null): Float64Array {
  const out = new Float64Array(n);
  let offset = 0;
  for (const B of blocks) {
    const k = B.cols.length;
    for (let row = 0; row < B.rows; row++) {
      let v: number;
      if (r) v = r[offset + row];
      else {
        v = 0;
        for (let i = 0; i < k; i++) v += B.J[row * k + i] * z![B.cols[i]];
      }
      for (let i = 0; i < k; i++) out[B.cols[i]] += B.J[row * k + i] * v;
    }
    offset += B.rows;
  }
  return out;
}

function cholesky(M: Float64Array, n: number): Float64Array | null {
  const L = new Float64Array(n * n);
  for (let j = 0; j < n; j++) {
    let s = M[j * n + j];
    for (let k = 0; k < j; k++) s -= L[j * n + k] * L[j * n + k];
    if (!(s > 0)) return null;
    const ljj = Math.sqrt(s);
    L[j * n + j] = ljj;
    for (let i = j + 1; i < n; i++) {
      let t = M[i * n + j];
      for (let k = 0; k < j; k++) t -= L[i * n + k] * L[j * n + k];
      L[i * n + j] = t / ljj;
    }
  }
  return L;
}

function cholSolve(L: Float64Array, n: number, b: Float64Array): Float64Array {
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k];
    y[i] = s / L[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * y[k];
    y[i] = s / L[i * n + i];
  }
  return y;
}

function norm(r: number[]): number {
  let s = 0;
  for (const v of r) s += v * v;
  return Math.sqrt(s);
}

function modelScale(flat: Float64Array): number {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < flat.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], flat[i]);
    hi[i % 3] = Math.max(hi[i % 3], flat[i]);
  }
  const s = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  return Number.isFinite(s) && s > 0 ? s : 1;
}
