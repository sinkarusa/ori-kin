import type { FoldMesh, FoldSolver } from './model';

// XPBD folding solver.
//
// Constraints, all built from the flat input state:
// - every triangle edge keeps its rest length (rigid, zero compliance);
// - every interior edge NOT listed in mesh.edges is a triangulation diagonal
//   and keeps a dihedral angle of 0, so panels stay planar (rigid);
// - every 'M'/'V' edge shared by two triangles is a signed hinge driven
//   towards sign * progress * maxFoldAngle (soft, scale-invariant compliance).
//
// Sign convention: fold angle is positive for valleys, i.e. panels rotate
// towards the side the CCW triangle normals point to (+z for the flat mesh).
// Mountains fold towards -z.

export interface SolverOptions {
  /** Fold angle (radians) of every crease at progress 1. Default 0.95 * PI. */
  maxFoldAngle?: number;
  /** Substeps per step() call (small-steps XPBD). Default 8. */
  substeps?: number;
  /** Constraint iterations per substep. Default 2. */
  iterations?: number;
  /** Max change of the applied progress per step(), so folds animate. Default 0.02. */
  maxProgressRate?: number;
  /** Fraction of velocity removed per substep, 0..1. Default 0.15. */
  damping?: number;
  /** Relative hinge compliance (0 = hard). Default 0.5. */
  hingeCompliance?: number;
  /** Frame time in seconds. Default 1/60. */
  dt?: number;
}

const EPS = 1e-12;

export function createSolver(mesh: FoldMesh, options: SolverOptions = {}): FoldSolver {
  const maxFoldAngle = options.maxFoldAngle ?? 0.95 * Math.PI;
  const substeps = Math.max(1, Math.floor(options.substeps ?? 8));
  const iterations = Math.max(1, Math.floor(options.iterations ?? 2));
  const maxRate = options.maxProgressRate ?? 0.02;
  const keepVelocity = 1 - clamp(options.damping ?? 0.15, 0, 1);
  const hingeCompliance = Math.max(0, options.hingeCompliance ?? 0.5);
  const h = (options.dt ?? 1 / 60) / substeps;

  const x = mesh.positions;
  const n = x.length / 3;
  const rest = Float64Array.from(x);
  const prev = new Float64Array(x.length);
  const vel = new Float64Array(x.length);

  // Collect triangle edges: key -> directed occurrences (p0, p1, opposite).
  const tris = mesh.triangles;
  const occurrences = new Map<number, number[]>();
  const key = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const v = [tris[t], tris[t + 1], tris[t + 2]];
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
      const id = key(a, b);
      let list = occurrences.get(id);
      if (!list) occurrences.set(id, (list = []));
      list.push(a, b, c);
    }
  }

  const creaseType = new Map<number, 'M' | 'V' | 'B'>();
  for (const [a, b, type] of mesh.edges) creaseType.set(key(a, b), type);

  const distIdx: number[] = [];
  const distRest: number[] = [];
  const hingeIdx: number[] = []; // x1 (opp A), x2 (opp B), x3 (p0), x4 (p1)
  const hingeSign: number[] = []; // +1 valley, -1 mountain, 0 rigid panel diagonal
  for (const [id, occ] of occurrences) {
    const a = occ[0], b = occ[1];
    distIdx.push(a, b);
    distRest.push(dist(rest, a, b));
    if (occ.length < 6) continue; // boundary edge
    // Use the first two triangles; the second sees the edge as b -> a when
    // windings are consistent (as the contract requires).
    const type = creaseType.get(id);
    if (type === 'B') continue;
    hingeIdx.push(occ[2], occ[5], a, b);
    hingeSign.push(type === 'V' ? 1 : type === 'M' ? -1 : 0);
  }

  const nDist = distRest.length;
  const nHinge = hingeSign.length;
  const dIdx = Int32Array.from(distIdx);
  const dRest = Float64Array.from(distRest);
  const hIdx = Int32Array.from(hingeIdx);
  const hSign = Float64Array.from(hingeSign);
  const hTarget = new Float64Array(nHinge);
  const hLambda = new Float64Array(nHinge);
  const grad = new Float64Array(12);

  let target = 0;
  let progress = 0;

  function reset() {
    x.set(rest);
    vel.fill(0);
    progress = 0;
  }

  function projectDistances() {
    for (let c = 0; c < nDist; c++) {
      const i = dIdx[2 * c] * 3, j = dIdx[2 * c + 1] * 3;
      const dx = x[i] - x[j], dy = x[i + 1] - x[j + 1], dz = x[i + 2] - x[j + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < EPS) continue;
      // Unit inverse masses, zero compliance: split the correction equally.
      const s = (0.5 * (len - dRest[c])) / len;
      x[i] -= s * dx; x[i + 1] -= s * dy; x[i + 2] -= s * dz;
      x[j] += s * dx; x[j + 1] += s * dy; x[j + 2] += s * dz;
    }
  }

  function projectHinges() {
    for (let c = 0; c < nHinge; c++) {
      const theta = dihedral(x, hIdx[4 * c], hIdx[4 * c + 1], hIdx[4 * c + 2], hIdx[4 * c + 3], grad);
      if (theta === null) continue;
      let w = 0;
      for (let k = 0; k < 12; k++) w += grad[k] * grad[k];
      if (w < EPS) continue;
      const C = wrapAngle(theta - hTarget[c]);
      const alpha = hSign[c] === 0 ? 0 : hingeCompliance * w;
      const dLambda = (-C - alpha * hLambda[c]) / (w + alpha);
      hLambda[c] += dLambda;
      for (let v = 0; v < 4; v++) {
        const p = hIdx[4 * c + v] * 3;
        x[p] += dLambda * grad[3 * v];
        x[p + 1] += dLambda * grad[3 * v + 1];
        x[p + 2] += dLambda * grad[3 * v + 2];
      }
    }
  }

  return {
    setProgress(t: number) {
      target = clamp(Number.isFinite(t) ? t : 0, 0, 1);
      if (target === 0) reset();
    },

    step() {
      if (progress !== target) progress += clamp(target - progress, -maxRate, maxRate);
      const angle = progress * maxFoldAngle;
      for (let c = 0; c < nHinge; c++) hTarget[c] = hSign[c] * angle;

      for (let s = 0; s < substeps; s++) {
        for (let k = 0; k < x.length; k++) {
          prev[k] = x[k];
          x[k] += vel[k] * h;
        }
        hLambda.fill(0);
        for (let it = 0; it < iterations; it++) {
          projectHinges();
          projectDistances();
        }
        for (let k = 0; k < x.length; k++) {
          const v = ((x[k] - prev[k]) / h) * keepVelocity;
          vel[k] = Number.isFinite(v) ? v : 0;
        }
      }
    },
  };
}

/**
 * Signed dihedral angle (valley positive) at edge (x3, x4), with x1 the
 * opposite vertex of the triangle that runs x3 -> x4 counterclockwise and x2
 * the opposite vertex of the other triangle. Writes d(theta)/d(x1, x2, x3, x4)
 * into grad (Bridson et al. 2003). Returns null for degenerate triangles.
 */
export function dihedral(
  x: ArrayLike<number>, i1: number, i2: number, i3: number, i4: number, grad?: Float64Array,
): number | null {
  const a = i1 * 3, b = i2 * 3, c = i3 * 3, d = i4 * 3;
  const ex = x[d] - x[c], ey = x[d + 1] - x[c + 1], ez = x[d + 2] - x[c + 2];
  // N1 = (x1 - x3) x (x1 - x4), N2 = (x2 - x4) x (x2 - x3)
  const p1x = x[a] - x[c], p1y = x[a + 1] - x[c + 1], p1z = x[a + 2] - x[c + 2];
  const q1x = x[a] - x[d], q1y = x[a + 1] - x[d + 1], q1z = x[a + 2] - x[d + 2];
  const p2x = x[b] - x[d], p2y = x[b + 1] - x[d + 1], p2z = x[b + 2] - x[d + 2];
  const q2x = x[b] - x[c], q2y = x[b + 1] - x[c + 1], q2z = x[b + 2] - x[c + 2];
  const n1x = p1y * q1z - p1z * q1y, n1y = p1z * q1x - p1x * q1z, n1z = p1x * q1y - p1y * q1x;
  const n2x = p2y * q2z - p2z * q2y, n2y = p2z * q2x - p2x * q2z, n2z = p2x * q2y - p2y * q2x;
  const n1sq = n1x * n1x + n1y * n1y + n1z * n1z;
  const n2sq = n2x * n2x + n2y * n2y + n2z * n2z;
  const esq = ex * ex + ey * ey + ez * ez;
  if (n1sq < EPS || n2sq < EPS || esq < EPS) return null;
  const elen = Math.sqrt(esq);

  // theta = atan2(-(n1 x n2) . e, n1 . n2) using unnormalised vectors.
  const cx = n1y * n2z - n1z * n2y, cy = n1z * n2x - n1x * n2z, cz = n1x * n2y - n1y * n2x;
  const sinPart = -(cx * ex + cy * ey + cz * ez) / elen;
  const cosPart = n1x * n2x + n1y * n2y + n1z * n2z;
  const theta = Math.atan2(sinPart, cosPart);

  if (grad) {
    const k1 = elen / n1sq, k2 = elen / n2sq;
    grad[0] = k1 * n1x; grad[1] = k1 * n1y; grad[2] = k1 * n1z;
    grad[3] = k2 * n2x; grad[4] = k2 * n2y; grad[5] = k2 * n2z;
    // (x1 - x4).e/|e| and (x2 - x4).e/|e|; (x1 - x3).e/|e| and (x2 - x3).e/|e|
    const s14 = (q1x * ex + q1y * ey + q1z * ez) / elen / n1sq;
    const s24 = (p2x * ex + p2y * ey + p2z * ez) / elen / n2sq;
    const s13 = (p1x * ex + p1y * ey + p1z * ez) / elen / n1sq;
    const s23 = (q2x * ex + q2y * ey + q2z * ez) / elen / n2sq;
    grad[6] = s14 * n1x + s24 * n2x; grad[7] = s14 * n1y + s24 * n2y; grad[8] = s14 * n1z + s24 * n2z;
    grad[9] = -s13 * n1x - s23 * n2x; grad[10] = -s13 * n1y - s23 * n2y; grad[11] = -s13 * n1z - s23 * n2z;
  }
  return theta;
}

function dist(x: ArrayLike<number>, i: number, j: number): number {
  const a = i * 3, b = j * 3;
  return Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]);
}

function wrapAngle(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
