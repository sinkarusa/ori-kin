import assert from 'node:assert/strict';
import test from 'node:test';
import { doubleBarrelVaultGeometry, generateDoubleBarrelVaultPattern } from '../utils/double_barrel_vault';
import { createDoubleBarrelVaultSvg } from '../utils/export';
import { createDoubleVault, doubleVaultGeometry } from './doubleVault';
import { dihedral } from './solver';

// The browser normally fetches this configuration; use the matching defaults in Node.
const originalFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = originalFetch; });

// hFrac scales the default (maximum) row half-height; undefined uses the default.
async function vault(r: number, n: number, m: number, a: number, hFrac?: number) {
  const h = hFrac === undefined ? undefined : hFrac * doubleBarrelVaultGeometry(r, n, a).maxH;
  const traces = await generateDoubleBarrelVaultPattern(r, n, m, 180, a, { h });
  return { traces, ...createDoubleVault(traces, { r, n, m, omega: 180, a, h }), geometry: doubleVaultGeometry({ r, n, a, h }) };
}

function length(p: Float64Array, a: number, b: number) {
  return Math.hypot(...[0, 1, 2].map(k => p[3 * a + k] - p[3 * b + k]));
}

function vertexAt(p: Float64Array, x: number, y: number) {
  for (let i = 0; i < p.length; i += 3) if (Math.hypot(p[i] - x, p[i + 1] - y) < 1e-6) return i / 3;
  throw new Error(`no vertex at (${x}, ${y})`);
}

const point = (p: Float64Array, i: number) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
const mid = (p: Float64Array, i: number, j: number) => point(p, i).map((v, k) => (v + point(p, j)[k]) / 2);

// Obtuse, equilateral and lancet arches of Table 3.10, a semicircle (a = 0), and n = 2.
// The last three use a reduced h, which makes every joint trapezoidal.
const cases: [r: number, n: number, m: number, a: number, hFrac?: number][] = [
  [3, 3, 2, 2], [3, 3, 1, 3], [3, 3, 2, 4], [2, 4, 1, 0], [3, 2, 2, 5], [3, 3, 2, 2, 0.5], [3, 2, 1, 5, 0.7], [2, 4, 1, 0, 0.25],
];

test('geometry matches thesis Table 3.10', () => {
  const rows: [number, number, number, number, number, number][] = [
    // a, s, α1, α2, h1, 2h  (r = 3, n = 3)
    [2, 1.222, 11.75, 31.22, 0.127, 0.254],
    // The thesis prints s = 1.047 (the arc length rθ); eq. 3.2 gives 2r sin(θ/2) = 1.042.
    [3, 1.042, 10, 40, 0.091, 0.183],
    [4, 0.838, 8.03, 49.84, 0.059, 0.118],
  ];
  for (const [a, s, alpha1, alpha2, h1, rowHeight] of rows) {
    const g = doubleVaultGeometry({ r: 3, n: 3, a });
    assert.equal(g.n, 6);
    assert.ok(Math.abs(g.s - s) < 1e-3, `s ${g.s}`);
    assert.ok(Math.abs(g.alpha - alpha1) < 0.01, `α1 ${g.alpha}`);
    assert.ok(Math.abs(g.apexAlpha - alpha2) < 0.01, `α2 ${g.apexAlpha}`);
    assert.ok(Math.abs(g.h - h1) < 1e-3 && Math.abs(2 * g.h - rowHeight) < 2e-3, `h ${g.h}`);
  }
});

for (const [r, n, m, a, hFrac] of cases) {
  const label = `r=${r} n=${n} m=${m} a=${a}${hFrac === undefined ? '' : ` h=${hFrac}·max`}`;
  test(`double path preserves triangle lengths and resets, ${label}`, async () => {
    const { mesh, solver } = await vault(r, n, m, a, hFrac);
    const { positions, triangles } = mesh;
    const flat = positions.slice();
    assert.ok(flat.every((v, i) => i % 3 !== 2 || v === 0));
    for (const t of [0.3, 0.8, 1, 0.1]) {
      solver.setProgress(t);
      for (let i = 0; i < triangles.length; i++) {
        const p = triangles[i], q = triangles[i % 3 === 2 ? i - 2 : i + 1];
        assert.ok(Math.abs(length(positions, p, q) - length(flat, p, q)) < 1e-9);
      }
    }
    solver.setProgress(0);
    assert.deepEqual(positions, flat);
  });

  test(`double path agrees with generated M/V assignments, ${label}`, async () => {
    const { mesh, solver } = await vault(r, n, m, a, hFrac);
    const { positions, triangles } = mesh;
    const opposite = new Map<string, number>();
    for (let i = 0; i < triangles.length; i += 3) {
      const [p, q, c] = triangles.slice(i, i + 3);
      opposite.set(`${p}:${q}`, c).set(`${q}:${c}`, p).set(`${c}:${p}`, q);
    }
    solver.setProgress(0.5);
    for (const [p, q, kind] of mesh.edges) {
      if (kind === 'B') continue;
      const angle = dihedral(positions, opposite.get(`${p}:${q}`)!, opposite.get(`${q}:${p}`)!, p, q);
      assert.ok(angle !== null && (kind === 'M' ? angle < 0 : angle > 0), `${p}:${q} ${kind} ${angle}`);
    }
  });

  test(`span and height follow eqs. 3.68–3.77 and close the arch at σ=90°, ${label}`, async () => {
    const { mesh, solver, geometry: { n: columns, s, h, alpha, apexAlpha } } = await vault(r, n, m, a, hFrac);
    const p = mesh.positions;
    const width = columns * s;
    // Midpoints of row-crossing segments lie on the pattern-generator (mid-row centerline).
    const left = [vertexAt(p, 0, 0), vertexAt(p, 0, 2 * h)];
    const right = [vertexAt(p, width, 0), vertexAt(p, width, 2 * h)];
    const d2 = 2 * h / Math.tan(apexAlpha * Math.PI / 180);
    // The apex diagonal rises left to right from y = 0 when column n−1 is even.
    const [y0, y1] = n % 2 === 1 ? [0, 2 * h] : [2 * h, 0];
    const apex = [vertexAt(p, width / 2 - d2 / 2, y0), vertexAt(p, width / 2 + d2 / 2, y1)];
    for (const sigmaDeg of [10, 30, 70, 90]) {
      solver.setProgress(sigmaDeg / 90);
      const sigma = sigmaDeg * Math.PI / 180;
      const d1 = Math.atan(Math.sin(sigma) * Math.tan(alpha * Math.PI / 180));
      const dA = Math.atan(Math.sin(sigma) * Math.tan(apexAlpha * Math.PI / 180));
      let S = 0, H = 0;
      for (let i = 0; i < n; i++) { S += 2 * s * Math.cos(dA + 2 * i * d1); H += s * Math.sin(dA + 2 * i * d1); }
      const [lx, , lz] = mid(p, left[0], left[1]);
      const [rx, , rz] = mid(p, right[0], right[1]);
      const [ax, , az] = mid(p, apex[0], apex[1]);
      assert.ok(Math.abs(rx - lx - S) < 1e-9, `span ${rx - lx} vs ${S}`);
      assert.ok(Math.abs(az - lz - H) < 1e-9 && Math.abs(rz - lz) < 1e-9, `height ${az - lz} vs ${H}`);
      assert.ok(Math.abs((lx + rx) / 2 - width / 2) < 1e-9 && Math.abs(ax - width / 2) < 1e-9);
      if (sigmaDeg === 90) {
        // Inscribed polygon: springings and apex lie on the two arcs.
        assert.ok(Math.abs(S - (2 * r - a)) < 1e-9, `final span ${S}`);
        assert.ok(Math.abs(H - Math.sqrt(r * r - a * a / 4)) < 1e-9, `final height ${H}`);
      }
    }
  });
}

test('depth follows eq. 3.67 for the generated row count', async () => {
  const m = 3;
  const { mesh, solver, geometry: { h } } = await vault(3, 3, m, 4);
  solver.setProgress(1 / 3);
  const ys = mesh.positions.filter((_, i) => i % 3 === 1);
  const rows = 2 * (2 * m - 1);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 2 * h * Math.cos(Math.PI / 6) * rows) < 1e-9);
});

test('rejects traces generated with other parameters', async () => {
  const traces = await generateDoubleBarrelVaultPattern(3, 3, 2, 180, 2);
  assert.throws(() => createDoubleVault(traces, { r: 3, n: 3, m: 2, omega: 180, a: 3 }));
  assert.throws(() => createDoubleVault(traces, { r: 3, n: 4, m: 2, omega: 180, a: 2 }));
  assert.throws(() => createDoubleVault(traces, { r: 3, n: 3, m: 1, omega: 180, a: 2 }));
  assert.throws(() => createDoubleVault(traces, { r: 3, n: 3, m: 2, omega: 180, a: 6 }), /0 ≤ a < 2r/);
});

test('custom colors are passed to the mesh builder', async () => {
  const colors = { fold_color_1: 'green', fold_color_2: 'orange', connecting_color: 'gray' };
  const traces = await generateDoubleBarrelVaultPattern(3, 3, 1, 180, 2, colors);
  assert.throws(() => createDoubleVault(traces, { r: 3, n: 3, m: 1, omega: 180, a: 2 }), /colour/);
  const { mesh } = createDoubleVault(traces, {
    r: 3, n: 3, m: 1, omega: 180, a: 2, colors: { mountain: 'green', valley: 'orange', boundary: 'gray' },
  });
  assert.ok(mesh.edges.some(([, , k]) => k === 'M') && mesh.edges.some(([, , k]) => k === 'V'));
});

test('h defaults to the maximum min(h1, h2) everywhere', async () => {
  const g = doubleBarrelVaultGeometry(3, 3, 2);
  assert.equal(g.h, g.maxH);
  assert.equal(doubleVaultGeometry({ r: 3, n: 3, a: 2 }).h, g.maxH);
  assert.deepEqual(await generateDoubleBarrelVaultPattern(3, 3, 2, 180, 2), await generateDoubleBarrelVaultPattern(3, 3, 2, 180, 2, { h: g.maxH }));
  const svg = await createDoubleBarrelVaultSvg(3, 3, 2, 180, 2);
  assert.ok(!svg.includes('<height>'));
  assert.equal(await createDoubleBarrelVaultSvg(3, 3, 2, 180, 2, undefined, g.maxH),
    svg.replace('<distance>', `<height>${g.maxH}</height>\n      <distance>`));
});

test('generator honours the h override', async () => {
  const { maxH, alpha1, alpha2, s } = doubleBarrelVaultGeometry(3, 3, 2);
  const h = 0.4 * maxH, m = 2;
  const traces = await generateDoubleBarrelVaultPattern(3, 3, m, 180, 2, { h });
  const ys = traces.flatMap(t => t.y), xs = traces.flatMap(t => t.x);
  assert.ok(Math.abs(Math.max(...ys) - 2 * h * (2 * m - 1)) < 1e-12 && Math.abs(Math.min(...ys) + 2 * h * (2 * m - 1)) < 1e-12);
  assert.ok(ys.every(y => Math.abs(y / (2 * h) - Math.round(y / (2 * h))) < 1e-9));
  // Diagonal offsets are 2h / tan α_j at arc joints and at the apex joint.
  const offsets = traces.filter(t => t.y[0] !== t.y[1] && t.x[0] !== t.x[1]).map(t => Math.abs(t.x[1] - t.x[0]));
  const expected = [alpha1, alpha2].map(alpha => 2 * h / Math.tan(alpha * Math.PI / 180));
  assert.ok(offsets.length > 0 && offsets.every(d => expected.some(e => Math.abs(d - e) < 1e-9)));
  assert.ok(expected.every(e => offsets.some(d => Math.abs(d - e) < 1e-9)));
  assert.ok(Math.abs(Math.max(...xs) - 6 * s) < 1e-9);
  // The mesh must be built with the same h.
  assert.throws(() => createDoubleVault(traces, { r: 3, n: 3, m, omega: 180, a: 2 }));
  createDoubleVault(traces, { r: 3, n: 3, m, omega: 180, a: 2, h });
});

test('SVG export records and applies the h override', async () => {
  const h = 0.5 * doubleBarrelVaultGeometry(3, 3, 2).maxH;
  const svg = await createDoubleBarrelVaultSvg(3, 3, 2, 180, 2, undefined, h);
  assert.ok(svg.includes(`<height>${h}</height>`));
  assert.notEqual(svg, await createDoubleBarrelVaultSvg(3, 3, 2, 180, 2));
});

test('invalid h is rejected consistently; round-off above the maximum is clamped', async () => {
  const { maxH } = doubleBarrelVaultGeometry(3, 3, 2);
  for (const h of [0, -0.1, NaN, Infinity, 1.01 * maxH]) {
    assert.throws(() => doubleBarrelVaultGeometry(3, 3, 2, h), /0 < h ≤/);
    assert.throws(() => doubleVaultGeometry({ r: 3, n: 3, a: 2, h }), /0 < h ≤/);
    await assert.rejects(generateDoubleBarrelVaultPattern(3, 3, 1, 180, 2, { h }), /0 < h ≤/);
    await assert.rejects(createDoubleBarrelVaultSvg(3, 3, 1, 180, 2, undefined, h), /0 < h ≤/);
    const traces = await generateDoubleBarrelVaultPattern(3, 3, 1, 180, 2);
    assert.throws(() => createDoubleVault(traces, { r: 3, n: 3, m: 1, omega: 180, a: 2, h }), /0 < h ≤/);
  }
  const nearMax = maxH * (1 + 1e-12);
  assert.equal(doubleBarrelVaultGeometry(3, 3, 2, nearMax).h, maxH);
  const traces = await generateDoubleBarrelVaultPattern(3, 3, 1, 180, 2, { h: nearMax });
  assert.deepEqual(traces, await generateDoubleBarrelVaultPattern(3, 3, 1, 180, 2));
  createDoubleVault(traces, { r: 3, n: 3, m: 1, omega: 180, a: 2, h: nearMax });
});
