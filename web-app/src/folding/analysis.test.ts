import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateFoldingAngle, calculateHeight, calculateSegmentLength } from '../utils/calculations';
import { maximumVolume, measure } from './analysis';
import { domeDrive, wedgeGeometry, wedgeProfile } from './dome';
import { doubleVaultGeometry } from './doubleVault';
import type { Geometry } from './preview';

const close = (actual: number, expected: number, tol: number, label = '') =>
  assert.ok(Math.abs(actual - expected) <= tol, `${label} ${actual} ≠ ${expected} ± ${tol}`);

function single(r: number, n: number, m: number, omega: number, fraction = 1): Geometry {
  const s = calculateSegmentLength(r, omega / n);
  const alpha = calculateFoldingAngle(omega / n);
  return { kind: 'single', n, s, h: fraction * calculateHeight(s, alpha), alpha, m };
}

// Generator polyline built joint by joint, as the analytical solver turns it.
function polyline(s: number, turns: number[]): { span: number; height: number } {
  let angle = turns.reduce((a, b) => a + b, 0) / 2;
  let x = 0, z = 0, zMax = 0;
  for (let i = 0; i <= turns.length; i++) {
    if (i > 0) angle -= turns[i - 1];
    x += s * Math.cos(angle);
    z += s * Math.sin(angle);
    zMax = Math.max(zMax, z);
  }
  return { span: x, height: zMax - z };
}

test('single vault reproduces thesis Table 3.5 (horseshoe n 6, r 4, Ω 200°, 10 rows)', () => {
  const g = single(4, 6, 3, 200); // 2m − 1 = 5 two-row tiles
  const table: [sigma: number, area: number, depth: number, volume: number][] = [
    [0, 0, 6.87, 0], [5, 4.92, 6.84, 33.67], [10, 9.66, 6.76, 65.37], [20, 18.00, 6.45, 116.20],
    [30, 24.19, 5.95, 143.87], [35, 26.40, 5.63, 148.55], [45, 29.27, 4.86, 142.15], [60, 30.79, 3.43, 105.74],
    [65, 30.87, 2.90, 89.63], [70, 30.86, 2.35, 72.51], [85, 30.68, 0.60, 18.37], [90, 30.66, 0, 0],
  ];
  for (const [sigma, area, depth, volume] of table) {
    const m = measure(g, sigma / 90);
    close(m.area, area, 0.006, `σ=${sigma} area`);
    close(m.depth, depth, 0.006, `σ=${sigma} depth`);
    close(m.volume, volume, 0.03, `σ=${sigma} volume`);
  }
  const peak = maximumVolume(g);
  assert.ok(peak > 30 / 90 && peak < 40 / 90, `peak near 35°, got ${peak * 90}°`);
  assert.ok(measure(g, peak).volume >= 148.55);
});

test('single vault span and height follow the generator, flat to quarter-circle', () => {
  for (const [n, omega] of [[6, 200], [5, 180], [6, 180], [7, 240], [1, 60]]) {
    const r = 4;
    const g = single(r, n, 2, omega) as Extract<Geometry, { kind: 'single' }>;
    const flat = measure(g, 0);
    close(flat.span, n * g.s, 1e-12, 'flat span');
    assert.equal(flat.height, 0);
    assert.equal(flat.volume, 0);
    close(flat.depth, 2 * g.h * 2 * (2 * g.m - 1), 1e-12, 'flat depth');
    const folded = measure(g, 1);
    close(folded.span, 2 * r * Math.sin(omega / 2 * Math.PI / 180), 1e-9, `n=${n} folded span`);
    // Odd n: the generator's top is the horizontal centre segment, not the arch's crown.
    const top = n % 2 === 0 ? 1 : Math.cos(omega / n / 2 * Math.PI / 180);
    close(folded.height, r * (top - Math.cos(omega / 2 * Math.PI / 180)), 1e-9, 'folded height');
    assert.equal(folded.depth, 0);
    assert.equal(folded.volume, 0);
    // Circular segment of the final arch (eq. 3.43/3.44).
    const w = omega * Math.PI / 180;
    close(folded.area, 0.5 * r * r * (w - Math.sin(w)), 1e-9, 'folded area');
    for (const t of [0.01, 0.37, 0.8]) {
      const delta = Math.atan(Math.sin(t * Math.PI / 2) * Math.tan(g.alpha * Math.PI / 180));
      const p = polyline(g.s, Array(n - 1).fill(2 * delta));
      const m = measure(g, t);
      close(m.span, p.span, 1e-9, `n=${n} t=${t} span`);
      close(m.height, p.height, 1e-9, `n=${n} t=${t} height`);
    }
  }
});

test('progress is clamped and monotone where the thesis says so', () => {
  const g = single(4, 6, 3, 200);
  assert.deepEqual(measure(g, -1), measure(g, 0));
  assert.deepEqual(measure(g, 2), measure(g, 1));
  assert.throws(() => measure(g, NaN));
  let last = measure(g, 0);
  for (let i = 1; i <= 20; i++) {
    const m = measure(g, i / 20);
    assert.ok(m.span < last.span && m.height > last.height && m.depth < last.depth);
    last = m;
  }
});

test('small progress has no cancellation blow-up', () => {
  const g = single(4, 6, 3, 200);
  const a = measure(g, 1e-9).area, b = measure(g, 2e-9).area;
  assert.ok(a > 0 && Number.isFinite(a));
  close(b / a, 2, 1e-6, 'area linear in σ near 0');
});

test('invalid vault geometry throws', () => {
  const g = single(4, 6, 3, 200) as Extract<Geometry, { kind: 'single' }>;
  assert.throws(() => measure({ ...g, h: 0 }, 0.5));
  assert.throws(() => measure({ ...g, m: 0 }, 0.5));
  assert.throws(() => measure({ ...g, n: 2.5 }, 0.5));
  assert.throws(() => measure({ kind: 'double', r: 3, n: 3, m: 1, omega: 180, a: 7 }, 0.5));
});

test('double vault: final arch, thesis area composition and generator agreement', () => {
  for (const [r, n, a] of [[4, 3, 2], [3, 3, 3], [3, 3, 4], [2, 4, 0], [3, 2, 5]]) {
    const geometry: Geometry = { kind: 'double', r, n, m: 2, omega: 180, a };
    const g = doubleVaultGeometry({ r, n, a });
    const folded = measure(geometry, 1);
    close(folded.span, 2 * r - a, 1e-9, `r=${r} n=${n} a=${a} span`);
    close(folded.height, Math.sqrt(r * r - a * a / 4), 1e-9, 'height');
    // Triangle apex–springings plus two circular segments of radius r over Â = acos(a/2r).
    const arc = Math.acos(a / (2 * r));
    close(folded.area, folded.span * folded.height / 2 + r * r * (arc - Math.sin(arc)), 1e-9, 'area');
    assert.equal(folded.volume, 0);
    const flat = measure(geometry, 0);
    close(flat.span, 2 * n * g.s, 1e-12, 'flat span');
    close(flat.depth, 2 * g.h * 6, 1e-12, 'flat depth, Rn = 6');
    assert.equal(flat.volume, 0);
    for (const t of [0.2, 0.5, 0.9]) {
      const rise = Math.sin(t * Math.PI / 2);
      const d1 = Math.atan(rise * Math.tan(g.alpha * Math.PI / 180));
      const d2 = Math.atan(rise * Math.tan(g.apexAlpha * Math.PI / 180));
      const turns = Array(2 * n - 1).fill(2 * d1);
      turns[n - 1] = 2 * d2;
      const p = polyline(g.s, turns);
      const m = measure(geometry, t);
      close(m.span, p.span, 1e-9, 'span');
      close(m.height, p.height, 1e-9, 'height');
      close(m.volume, m.depth * m.area, 1e-9, 'volume');
    }
    const peak = maximumVolume(geometry);
    assert.ok(peak > 0.2 && peak < 0.6, `peak ${peak * 90}°`);
  }
});

test('double vault h override changes only depth and volume', () => {
  const base: Geometry = { kind: 'double', r: 4, n: 3, m: 2, omega: 180, a: 2 };
  const maxH = doubleVaultGeometry(base).h;
  const half: Geometry = { ...base, h: maxH / 2 };
  for (const t of [0, 0.3, 0.7, 1]) {
    const a = measure(base, t), b = measure(half, t);
    assert.equal(b.span, a.span);
    assert.equal(b.height, a.height);
    assert.equal(b.area, a.area);
    close(b.depth, a.depth / 2, 1e-12, 'depth');
    close(b.volume, a.volume / 2, 1e-9, 'volume');
  }
  close(maximumVolume(half), maximumVolume(base), 1e-6, 'peak independent of h');
  close(measure({ ...base, h: maxH }, 0.4).volume, measure(base, 0.4).volume, 1e-9, 'explicit max h');
  assert.throws(() => measure({ ...base, h: 2 * maxH }, 0.5));
  assert.throws(() => measure({ ...base, h: 0 }, 0.5));
});

test('dome: flat disc, folded quarter circle, exact profile', () => {
  for (const n of [3, 5, 6]) {
    const r = 5;
    const geometry: Geometry = { kind: 'dome', r, n };
    const g = wedgeGeometry(r, n);
    const flat = measure(geometry, 0);
    const radius = Math.max(...g.flat.map(([x, y]) => Math.hypot(x, y)));
    close(flat.span, radius, 1e-9, 'flat span');
    close(flat.height, 0, 1e-12, 'flat height');
    close(flat.coverage, Math.PI * radius * radius, 1e-9, 'flat coverage is the full disc');
    close(flat.volume, 0, 1e-9, 'flat volume');
    const folded = measure(geometry, 1);
    close(folded.span, r, 1e-9, 'folded span');
    close(folded.height, r, 1e-9, 'folded height');
    assert.equal(folded.coverage, 0);
    assert.equal(folded.volume, 0);
    for (const t of [0.2, 0.5, 0.8]) {
      const { rho, e1 } = domeDrive(g, t * Math.PI / 2);
      const profile = wedgeProfile(g, rho, e1)!;
      const m = measure(geometry, t);
      close(m.height, -Math.min(...profile.map(p => p[1])), 1e-12, 'height');
      close(m.span, Math.max(...profile.map(p => p[0])), 1e-12, 'span');
      const fan = Math.round(2 * Math.PI / g.alpha11) * rho;
      close(m.coverage, fan * m.span ** 2 / 2, 1e-9, 'coverage eq. 4.71');
      // Estimate bounded by the cylinder sector over the span and height.
      assert.ok(m.volume > 0 && m.volume < fan / 2 * m.span ** 2 * m.height);
    }
    const peak = maximumVolume(geometry);
    assert.ok(peak > 0.1 && peak < 0.7, `n=${n} peak ${peak * 90}°`);
    assert.ok(measure(geometry, peak).volume >= measure(geometry, Math.round(peak * 20) / 20).volume - 1e-9);
  }
});

test('dome volume is the profile region revolved through the fan angle (Pappus)', () => {
  const g = wedgeGeometry(5, 4);
  const t = 0.4;
  const { rho, e1 } = domeDrive(g, t * Math.PI / 2);
  const p = wedgeProfile(g, rho, e1)!;
  const zMin = Math.min(...p.map(q => q[1]));
  // ∬ R dA = |∮ R (z − zMin) dR|; Simpson is exact for the quadratic integrand on each edge.
  const pts: [number, number][] = [[0, zMin], ...p, [p[p.length - 1][0], zMin]];
  let moment = 0;
  for (let k = 0; k < pts.length; k++) {
    const [x0, z0] = pts[k], [x1, z1] = pts[(k + 1) % pts.length];
    const f = (u: number) => (x0 + u * (x1 - x0)) * (z0 + u * (z1 - z0) - zMin);
    moment += (f(0) + 4 * f(0.5) + f(1)) / 6 * (x1 - x0);
  }
  const fan = Math.round(2 * Math.PI / g.alpha11) * rho;
  close(measure({ kind: 'dome', r: 5, n: 4 }, t).volume, fan * Math.abs(moment), 1e-9, 'Pappus');
});
