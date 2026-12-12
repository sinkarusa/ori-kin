import type { ScatterTrace } from '../utils/pattern_generator';
import { doubleBarrelVaultGeometry } from '../utils/double_barrel_vault';
import { createAnalyticalSolver, VaultGeometry } from './analytical';
import { buildMesh, BuildMeshOptions, MeshBuildError } from './mesh';
import type { FoldMesh, FoldSolver } from './model';

export interface DoubleVaultParams {
  r: number;
  n: number; // segments per arc; the sheet has 2n columns
  m: number;
  omega: number; // ignored, as in generateDoubleBarrelVaultPattern
  a: number;
  h?: number; // row half-height override, 0 < h ≤ max (default max); as options.h of the generator
  colors?: BuildMeshOptions['colors'];
}

// Geometry exactly as generateDoubleBarrelVaultPattern computes it.
// T001638 §3.2.1.1: θ = acos(a/2r)/n (3.52–3.53), α1 = θ/2 (3.59),
// α2 = (π − β2)/2 with β2 = 2Â − θ (3.58, 3.60), s = 2r sin(θ/2) (3.2),
// h = min(h1, h2) = h1 (3.62–3.63), so arc joints are triangular (offset s)
// and only the apex joint has a shorter diagonal. A smaller h override makes
// every joint trapezoidal (diagonal offset 2h / tan α_j < s).
export function doubleVaultGeometry({ r, n, a, h }: Pick<DoubleVaultParams, 'r' | 'n' | 'a' | 'h'>): Required<VaultGeometry> {
  const g = doubleBarrelVaultGeometry(r, n, a, h);
  return { n: 2 * n, s: g.s, h: g.h, alpha: g.alpha1, apexAlpha: g.alpha2 };
}

export function createDoubleVault(traces: ScatterTrace[], params: DoubleVaultParams): { mesh: FoldMesh; solver: FoldSolver } {
  const { r, n, m, a } = params;
  const geometry = doubleVaultGeometry(params);
  if (!Number.isInteger(m) || m < 1) {
    throw new Error('Double barrel vault requires r > 0, 0 ≤ a < 2r, at least 2 segments per arc, and a positive integer m.');
  }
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
      throw new MeshBuildError(`traces do not match double vault r=${r}, n=${n}, a=${a}, h=${h} at (${x}, ${y})`);
    }
    maxY = Math.max(maxY, Math.abs(y));
  }
  if (Math.abs(maxY - 2 * h * (2 * m - 1)) > tol) {
    throw new MeshBuildError(`traces do not match double vault m=${m}`);
  }
  return { mesh, solver: createAnalyticalSolver(mesh, geometry) };
}
