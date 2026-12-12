import type { ScatterTrace } from '../utils/pattern_generator';
import {
  calculateAlpha1Angle, calculateAlpha2Angle, calculateBetaAngle, calculateHeight, calculateSegmentLength,
} from '../utils/calculations';
import { createAnalyticalSolver, VaultGeometry } from './analytical';
import { buildMesh, BuildMeshOptions, MeshBuildError } from './mesh';
import type { FoldMesh, FoldSolver } from './model';

export interface DoubleVaultParams {
  r: number;
  n: number; // segments per arc; the sheet has 2n columns
  m: number;
  omega: number; // ignored, as in generateDoubleBarrelVaultPattern
  a: number;
  colors?: BuildMeshOptions['colors'];
}

// Geometry exactly as generateDoubleBarrelVaultPattern computes it.
// T001638 §3.2.1.1: θ = acos(a/2r)/n (3.52–3.53), α1 = θ/2 (3.59),
// α2 = (π − β2)/2 with β2 = 2Â − θ (3.58, 3.60), s = 2r sin(θ/2) (3.2),
// h = min(h1, h2) = h1 (3.62–3.63), so arc joints are triangular (offset s)
// and only the apex joint has a shorter diagonal.
export function doubleVaultGeometry({ r, n, a }: Pick<DoubleVaultParams, 'r' | 'n' | 'a'>): Required<VaultGeometry> {
  const alpha = calculateAlpha1Angle(a, r, n);
  const apexAlpha = calculateAlpha2Angle(calculateBetaAngle(a, r, n));
  const s = calculateSegmentLength(r, 2 * alpha);
  const h = Math.min(calculateHeight(s, alpha), calculateHeight(s, apexAlpha));
  return { n: 2 * n, s, h, alpha, apexAlpha };
}

export function createDoubleVault(traces: ScatterTrace[], params: DoubleVaultParams): { mesh: FoldMesh; solver: FoldSolver } {
  const { r, n, m, a } = params;
  if (!Number.isFinite(r) || r <= 0 || !Number.isFinite(a) || a < 0 || a >= 2 * r ||
      !Number.isInteger(n) || n < 2 || !Number.isInteger(m) || m < 1) {
    throw new Error('Double barrel vault requires r > 0, 0 ≤ a < 2r, at least 2 segments per arc, and a positive integer m.');
  }
  const geometry = doubleVaultGeometry(params);
  const mesh = buildMesh(traces, { colors: params.colors });

  // The closed-form path maps vertices by column and row; reject traces that
  // were not generated with these parameters.
  const { positions } = mesh;
  const { s, h } = geometry;
  const tol = 1e-6 * Math.max(geometry.n * s, 4 * h * (2 * m - 1));
  let maxY = 0;
  for (let k = 0; k < positions.length; k += 3) {
    const x = positions[k], y = positions[k + 1];
    const row = Math.round(y / (2 * h));
    const onJoint = x > tol && x < geometry.n * s - tol && Math.abs(x / s - Math.round(x / s)) * s < tol;
    if (x < -tol || x > geometry.n * s + tol || Math.abs(y - 2 * h * row) > tol || onJoint) {
      throw new MeshBuildError(`traces do not match double vault r=${r}, n=${n}, a=${a} at (${x}, ${y})`);
    }
    maxY = Math.max(maxY, Math.abs(y));
  }
  if (Math.abs(maxY - 2 * h * (2 * m - 1)) > tol) {
    throw new MeshBuildError(`traces do not match double vault m=${m}`);
  }
  return { mesh, solver: createAnalyticalSolver(mesh, geometry) };
}
