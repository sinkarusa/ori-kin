/**
 * Analytical workspace (span, height, depth, coverage, volume) of the folded
 * patterns as a function of fold progress t ∈ [0, 1], driven like the
 * previews by the inclination angle σ = t · π/2 (σ = 0 flat, π/2 fully folded).
 * All lengths in metres, areas in m², volumes in m³.
 *
 * Barrel vaults (T001638 §3.1.2, §3.2.2), from the pattern-generator line with
 * its apex fixed:
 *   δ = atan(sin σ · tan α)              projected folding angle   (3.17, 3.68–3.69)
 *   θd = 2δ (arc joints)                 segment angle in motion   (3.31, 3.73)
 *   span, height: sums of the segments' x/z projections from the apex
 *                                       (3.32–3.39, 3.74–3.77)
 *   depth TDl = 2h · cos σ · Rn          Rn rows                   (3.29, 3.67)
 *   single area = ½ rd² (Ωd − sin Ωd), rd = s / (2 sin(θd/2)), Ωd = n θd
 *                                       (3.40–3.44; 3.44 equals 3.43 for Ωd > π)
 *   double area = S·H/2 + 2 · ½ rd² (Âd − sin Âd), Âd = n θd  (3.78–3.82)
 *   volume = depth · area                                          (3.45–3.46, 3.83)
 * The cross-section is the thesis' circular arc through the generator's joints
 * (it slightly exceeds the polygonal generator's area). Both thesis sums for
 * even n run to i = n/2 in print; the generator has n/2 segments per side, so
 * i = 0 … n/2 − 1 is used (it reproduces Table 3.5 and the span n·s at σ = 0).
 * Rows: the generators repeat a two-row tile 2m − 1 times, Rn = 2(2m − 1).
 * Double vaults use h1 = min(h1, h2) (3.67) unless geometry.h overrides it.
 *
 * Pseudo-dome (§4.3): the exact meridian profile of the preview fold
 * (dome.ts wedgeProfile with the thesis drive domeDrive), apex at z = 0.
 *   span     = largest horizontal distance of the profile from the axis (thesis S)
 *   height   = depth of its lowest point below the apex
 *   coverage = ½ ρT S² with ρT = RT · ρ the folded fan angle   (4.70–4.71)
 *   volume   = ESTIMATE: the region between the profile (P0 … Pn, Q), the axis
 *              and the horizontal plane through the lowest point, revolved
 *              through ρT (Pappus). The real fan is faceted and its zigzag
 *              alternates between meridians ρ apart; the thesis' own eq. 4.75
 *              (semi-parabola) is a coarser approximation.
 */
import { domeDrive, wedgeGeometry, wedgeProfile } from './dome';
import { doubleVaultGeometry } from './doubleVault';
import type { Geometry } from './preview';

export type Measures = Record<string, number>;

const DEG = Math.PI / 180;

/** Segments of half the generator, from the apex outward: [length, angle below horizontal]. */
type Half = (sigma: number) => { pieces: [number, number][]; arcs: { thetaD: number; count: number }[] };

/**
 * Area between a circular arc and its chord, for an arc of `count` chords of
 * length s, each turning by thetaD (radius s / (2 sin(thetaD/2)), central angle
 * count · thetaD ≤ 2π). Series near 0 avoids cancellation (rd → ∞ as σ → 0).
 */
function arcSegment(s: number, thetaD: number, count: number): number {
  if (thetaD <= 0) return 0;
  const omega = count * thetaD;
  const rd = s / (2 * Math.sin(thetaD / 2));
  const o2 = omega * omega;
  const excess = omega < 1e-2
    ? omega * o2 / 6 * (1 - o2 / 20 * (1 - o2 / 42))
    : omega - Math.sin(omega);
  return 0.5 * rd * rd * excess;
}

function checkProgress(t: number): number {
  if (!Number.isFinite(t)) throw new Error(`fold progress must be a number (got ${t})`);
  return Math.min(1, Math.max(0, t));
}

function vault(s: number, h: number, m: number, half: Half, triangle: boolean): (t: number) => Measures {
  if (!Number.isInteger(m) || m < 1) throw new Error('barrel vault needs a positive integer m');
  if (!(h > 0) || !Number.isFinite(h)) throw new Error('barrel vault needs a positive row height h');
  const rows = 2 * (2 * m - 1);
  return t => {
    const sigma = checkProgress(t) * Math.PI / 2;
    const { pieces, arcs } = half(sigma);
    let span = 0, height = 0;
    for (const [l, angle] of pieces) {
      span += 2 * l * Math.cos(angle);
      height += l * Math.sin(angle);
    }
    let area = triangle ? span * height / 2 : 0;
    for (const { thetaD, count } of arcs) area += arcSegment(s, thetaD, count);
    // cos(π/2) is 6e-17, not 0: make the fully folded state exact.
    const depth = sigma >= Math.PI / 2 ? 0 : 2 * h * Math.cos(sigma) * rows;
    return { span, height, depth, area, volume: depth * area };
  };
}

function single(g: Extract<Geometry, { kind: 'single' }>): (t: number) => Measures {
  const { n, s, h, alpha, m } = g;
  if (!Number.isInteger(n) || n < 1 || !(s > 0) || !Number.isFinite(s) || !(alpha > 0 && alpha < 90)) {
    throw new Error('single barrel vault needs integer n ≥ 1, s > 0 and 0° < α < 90°');
  }
  const tanAlpha = Math.tan(alpha * DEG);
  return vault(s, h, m, sigma => {
    const delta = Math.atan(Math.sin(sigma) * tanAlpha);
    const thetaD = 2 * delta;
    const pieces: [number, number][] = [];
    if (n % 2 === 0) {
      for (let i = 0; i < n / 2; i++) pieces.push([s, delta + i * thetaD]); // (3.32)
    } else {
      pieces.push([s / 2, 0]); // centre segment stays horizontal (3.33, 3.35)
      for (let i = 1; i <= (n - 1) / 2; i++) pieces.push([s, i * thetaD]);
    }
    return { pieces, arcs: [{ thetaD, count: n }] };
  }, false);
}

function double(g: Extract<Geometry, { kind: 'double' }>): (t: number) => Measures {
  const { r, n, a, m } = g;
  const { s, h, alpha, apexAlpha } = doubleVaultGeometry({ r, n, a, h: g.h });
  const tan1 = Math.tan(alpha * DEG), tan2 = Math.tan(apexAlpha * DEG);
  return vault(s, h, m, sigma => {
    const rise = Math.sin(sigma);
    const delta2 = Math.atan(rise * tan2);
    const thetaD = 2 * Math.atan(rise * tan1);
    const pieces: [number, number][] = [];
    for (let i = 0; i < n; i++) pieces.push([s, delta2 + i * thetaD]); // (3.74)
    return { pieces, arcs: [{ thetaD, count: n }, { thetaD, count: n }] };
  }, true);
}

function dome(geometry: Extract<Geometry, { kind: 'dome' }>): (t: number) => Measures {
  const g = wedgeGeometry(geometry.r, geometry.n);
  const wedges = Math.round(2 * Math.PI / g.alpha11);
  return t => {
    const sigma = checkProgress(t) * Math.PI / 2;
    const { rho, e1 } = domeDrive(g, sigma);
    // σ = 0 is the flat sheet; wedgeProfile's tangent circle intersections would leave ~1e-7 r of noise.
    const profile = sigma <= 0
      ? g.flat.map(([x, y]): [number, number] => [Math.hypot(x, y), 0])
      : wedgeProfile(g, rho, e1);
    if (!profile) throw new Error('pseudo-dome fold has no rigid configuration');
    let zMin = 0, span = 0;
    for (const [R, z] of profile) {
      zMin = Math.min(zMin, z);
      span = Math.max(span, R);
    }
    const fan = sigma >= Math.PI / 2 ? 0 : wedges * rho;
    // Closed meridian region: axis foot, P0 … Pn, Q, foot below Q.
    const poly: [number, number][] = [[0, zMin], ...profile, [profile[profile.length - 1][0], zMin]];
    let moment = 0; // ∬ R dA (shoelace-style first moment about the axis)
    for (let k = 0; k < poly.length; k++) {
      const [x0, z0] = poly[k], [x1, z1] = poly[(k + 1) % poly.length];
      moment += (x0 + x1) * (x0 * z1 - x1 * z0);
    }
    moment = Math.abs(moment) / 6;
    return { span, height: -zMin, coverage: 0.5 * fan * span * span, volume: fan * moment };
  };
}

function prepare(geometry: Geometry): (t: number) => Measures {
  switch (geometry.kind) {
    case 'single': return single(geometry);
    case 'double': return double(geometry);
    case 'dome': return dome(geometry);
  }
}

/**
 * Workspace measures at fold progress t (clamped to [0, 1]).
 * Vaults: span, height, depth, area (cross-section), volume.
 * Dome: span (radial), height, coverage, volume (labelled estimate, see above).
 */
export function measure(geometry: Geometry, t: number): Measures {
  return prepare(geometry)(t);
}

/** Fold progress t ∈ [0, 1] at which the volume peaks (grid search, then golden section). */
export function maximumVolume(geometry: Geometry): number {
  const at = prepare(geometry);
  const volume = (t: number) => at(t).volume;
  const steps = 200;
  let best = 0, bestV = -Infinity;
  for (let i = 0; i <= steps; i++) {
    const v = volume(i / steps);
    if (v > bestV) { bestV = v; best = i; }
  }
  let lo = Math.max(0, (best - 1) / steps), hi = Math.min(1, (best + 1) / steps);
  const phi = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - phi * (hi - lo), x2 = lo + phi * (hi - lo);
  let v1 = volume(x1), v2 = volume(x2);
  while (hi - lo > 1e-9) {
    if (v1 < v2) { lo = x1; x1 = x2; v1 = v2; x2 = lo + phi * (hi - lo); v2 = volume(x2); }
    else { hi = x2; x2 = x1; v2 = v1; x1 = hi - phi * (hi - lo); v1 = volume(x1); }
  }
  const t = (lo + hi) / 2;
  return volume(t) >= bestV ? t : best / steps;
}
