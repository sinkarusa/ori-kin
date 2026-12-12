import type { FoldMesh, FoldSolver } from './model';

export interface VaultGeometry {
  n: number; // total segments (columns) across the sheet
  s: number;
  h: number;
  alpha: number; // degrees, as returned by calculateFoldingAngle
  // Double-centered vaults: folding angle α2 (degrees) of the apex joint at
  // x = (n/2)·s; n must be even. All other joints use alpha (α1).
  apexAlpha?: number;
}

// Symmetric path, T001638 §3.1, eqs. 3.17, 3.29–3.33; double-centered §3.2,
// eqs. 3.68–3.77. Each row has a polygonal centerline halfway between its two
// long creases. Rotate each panel's transverse axis by alternating ±sigma
// about that line. Joint j turns the centerline by 2·atan(sin σ · tan α_j);
// the diagonal at that joint has horizontal offset 2h / tan α_j, so adjacent
// panel maps agree on it for every σ, whatever α_j is.
export function createAnalyticalSolver({ positions }: FoldMesh, { n, s, h, alpha, apexAlpha }: VaultGeometry): FoldSolver {
  if (apexAlpha !== undefined && n % 2 !== 0) throw new Error('apexAlpha requires an even number of segments.');
  const flat = positions.slice();
  const tanAlpha = Math.tan(alpha * Math.PI / 180);
  const tanApex = Math.tan((apexAlpha ?? alpha) * Math.PI / 180);
  const apex = apexAlpha === undefined ? -1 : n / 2;
  const x = new Float64Array(n + 1);
  const z = new Float64Array(n + 1);
  const cos = new Float64Array(n);
  const sin = new Float64Array(n);

  function setProgress(t: number): void {
    if (t <= 0) {
      positions.set(flat);
      return;
    }
    const sigma = Math.min(1, t) * Math.PI / 2;
    const depth = Math.cos(sigma);
    const rise = Math.sin(sigma);
    const delta = Math.atan(rise * tanAlpha);
    const deltaApex = Math.atan(rise * tanApex);
    // Symmetric: the first heading is half the total turn over joints 1..n-1.
    let angle = apex < 0 ? (n - 1) * delta : (n - 2) * delta + deltaApex;
    for (let i = 0; i < n; i++) {
      if (i > 0) angle -= 2 * (i === apex ? deltaApex : delta);
      cos[i] = Math.cos(angle);
      sin[i] = Math.sin(angle);
      x[i + 1] = x[i] + s * cos[i];
      z[i + 1] = z[i] + s * sin[i];
    }

    // All mesh vertices lie on row boundaries. A diagonal's endpoints
    // belong to both neighboring panels; tan(delta) makes their maps agree.
    const shift = (n * s - x[n]) / 2;
    for (let k = 0; k < flat.length; k += 3) {
      const i = Math.max(0, Math.min(n - 1, Math.floor(flat[k] / s)));
      const along = flat[k] - i * s;
      const row = Math.round(flat[k + 1] / (2 * h));
      const normal = (((i + row) & 1) === 0 ? h : -h) * rise; // & 1 handles rows below y = 0
      positions[k] = shift + x[i] + along * cos[i] - normal * sin[i];
      positions[k + 1] = flat[k + 1] * depth;
      positions[k + 2] = z[i] + along * sin[i] + normal * cos[i];
    }
  }

  return { setProgress, step() { /* Closed form: no relaxation needed. */ } };
}
