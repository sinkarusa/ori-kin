import assert from 'node:assert/strict';
import test from 'node:test';
import { generatePattern, type ScatterTrace } from '../utils/pattern_generator';
import { createDome, domeDrive, wedgeGeometry, wedgeProfile } from './dome';
import { dihedral } from './solver';

// The browser normally fetches this configuration; use the matching defaults in Node.
const originalFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = originalFetch; });

const DEG = Math.PI / 180;

function length(p: Float64Array, a: number, b: number) {
  return Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
}

function triangleEdges(triangles: number[]) {
  const map = new Map<string, number[]>();
  for (let t = 0; t < triangles.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = triangles[t + e], b = triangles[t + (e + 1) % 3], c = triangles[t + (e + 2) % 3];
      const key = `${Math.min(a, b)},${Math.max(a, b)}`;
      map.set(key, [...(map.get(key) ?? []), a, b, c]);
    }
  }
  return map;
}

test('wedge reproduces thesis Table 4.1 (r 5, n 5, θ1 6°)', () => {
  const g = wedgeGeometry(5, 5);
  const d = (i: number, j: number) => Math.hypot(g.flat[i][0] - g.flat[j][0], g.flat[i][1] - g.flat[j][1]);
  assert.ok(Math.abs(g.alpha11 / DEG - 6) < 1e-9);
  [0.5234, 1.0453, 1.5643, 2.0791, 2.5882].forEach((s, k) => assert.ok(Math.abs(d(k, k + 1) - s) < 1e-4));
  [1.5643, 2.5882, 3.5837, 4.5399].forEach((a, i) => assert.ok(Math.abs(d(i, i + 2) - a) < 1e-4));
  // h_l = |P5 Q| and Q is the foot of P5 on the ray of P4.
  assert.ok(Math.abs(d(5, 6) - 0.7998) < 1e-4);
  assert.ok(Math.abs(d(4, 6) ** 2 + d(5, 6) ** 2 - d(4, 5) ** 2) < 1e-9);
});

for (const n of [3, 4, 5, 6, 7, 8]) for (const r of [1, 5]) {
  test(`mesh matches generator traces and the FoldMesh contract, n=${n}, r=${r}`, async () => {
    const { mesh } = createDome(await generatePattern(r, n), { r, n });
    const { positions, triangles, edges } = mesh;
    const wedges = 2 * n * (n + 1);
    assert.equal(triangles.length / 3, wedges * n);
    for (let v = 0; v < positions.length / 3; v++) assert.equal(positions[3 * v + 2], 0);
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = triangles.slice(t, t + 3).map(v => [positions[3 * v], positions[3 * v + 1]]);
      assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0, 'counterclockwise');
    }
    const shared = triangleEdges(triangles);
    assert.equal(edges.length, shared.size, 'every triangle edge is a crease or boundary');
    for (let k = 0; k < edges.length; k++) {
      const [a, b, kind] = edges[k];
      assert.ok(a < b);
      if (k) assert.ok(edges[k - 1][0] < a || (edges[k - 1][0] === a && edges[k - 1][1] < b), 'sorted, unique');
      const occ = shared.get(`${a},${b}`)!;
      assert.equal(occ.length, kind === 'B' ? 3 : 6, `${kind} edge has ${occ.length / 3} panels`);
    }
  });
}

test('trace check rejects patterns that differ from the expected one', async () => {
  const traces = await generatePattern(5, 5);
  const clone = () => traces.map(t => ({ ...t, x: [...t.x], y: [...t.y], line: t.line && { ...t.line } }));
  const moved = clone();
  moved[10].x[1] += 1e-3;
  const recoloured = clone();
  const radial = recoloured.find(t => t.line!.color === 'rgb(0,0,255)')!;
  radial.line!.color = 'rgb(255,0,0)';
  const missing = clone();
  missing.splice(missing.findIndex(t => t.line!.color === 'black'), 1);
  for (const bad of [moved, recoloured, missing] as ScatterTrace[][]) {
    assert.throws(() => createDome(bad, { r: 5, n: 5 }), /traces do not match/);
  }
  assert.throws(() => createDome(traces, { r: 5, n: 6 }));
});

for (const n of [3, 5, 6]) {
  test(`closed-form fold keeps panels rigid and creases monotone, n=${n}`, async () => {
    const r = 5;
    const { mesh, solver } = createDome(await generatePattern(r, n), { r, n });
    const { positions, triangles, edges } = mesh;
    const flat = positions.slice();
    const shared = triangleEdges(triangles);
    const creases = edges.filter(e => e[2] !== 'B').map(([a, b, kind]) => ({ occ: shared.get(`${a},${b}`)!, kind }));
    const previous = new Float64Array(creases.length);
    for (const t of [0.05, 0.2, 0.4, 0.6, 0.8, 0.95, 0.999]) {
      solver.setProgress(t);
      for (let i = 0; i < triangles.length; i++) {
        const a = triangles[i], b = triangles[i % 3 === 2 ? i - 2 : i + 1];
        assert.ok(Math.abs(length(positions, a, b) - length(flat, a, b)) < 1e-9 * r);
      }
      creases.forEach(({ occ, kind }, k) => {
        const angle = dihedral(positions, occ[2], occ[5], occ[0], occ[1])!;
        assert.equal(Math.sign(angle), kind === 'V' ? 1 : -1, `t=${t}: crease folds as ${kind}`);
        assert.ok(Math.abs(angle) > previous[k], `t=${t}: crease keeps folding`);
        previous[k] = Math.abs(angle);
      });
    }
    // Every crease ends folded flat (thesis Table 4.2: φ → 0).
    for (const angle of previous) assert.ok(angle > 0.95 * Math.PI);
    solver.setProgress(0);
    assert.deepEqual(positions, flat);
  });
}

test('Maekawa holds at interior degree-6 vertices', async () => {
  const { mesh } = createDome(await generatePattern(5, 5), { r: 5, n: 5 });
  const count = new Map<number, { M: number; V: number; B: number }>();
  for (const [a, b, kind] of mesh.edges) for (const v of [a, b]) {
    const c = count.get(v) ?? { M: 0, V: 0, B: 0 };
    c[kind]++;
    count.set(v, c);
  }
  let checked = 0;
  for (const c of count.values()) {
    if (c.B || c.M + c.V !== 6) continue;
    assert.equal(Math.abs(c.M - c.V), 2);
    checked++;
  }
  assert.ok(checked > 0);
});

test('fully folded state is the radius-r quarter circle in one meridian (thesis §4.1)', async () => {
  for (const n of [3, 5, 8]) {
    const r = 5;
    const g = wedgeGeometry(r, n);
    const { rho, e1 } = domeDrive(g, Math.PI / 2);
    assert.ok(Math.abs(rho) < 1e-12);
    assert.ok(Math.abs(e1 + g.theta[0] / 2) < 1e-12);
    const profile = wedgeProfile(g, rho, e1)!;
    let sum = 0;
    for (let k = 1; k <= n; k++) {
      sum += g.theta[k - 1];
      assert.ok(Math.hypot(profile[k][0] - r * Math.sin(sum), profile[k][1] - r * (Math.cos(sum) - 1)) < 1e-9 * r);
    }
    const { mesh, solver } = createDome(await generatePattern(r, n), { r, n });
    solver.setProgress(1);
    let zMax = -Infinity, xMin = Infinity;
    for (let v = 0; v < mesh.positions.length / 3; v++) {
      assert.ok(Math.abs(mesh.positions[3 * v + 1]) < 1e-9 * r, 'all panels in one meridian plane');
      zMax = Math.max(zMax, mesh.positions[3 * v + 2]);
      xMin = Math.min(xMin, mesh.positions[3 * v]);
    }
    assert.ok(Math.abs(zMax - r) < 1e-9 * r, 'height r');
    assert.ok(Math.abs(xMin + r) < 1e-9 * r, 'span r');
  }
});

test('drive follows thesis eqs. 4.52 and 4.61; the generator descends from the apex', () => {
  for (const n of [3, 5, 8]) {
    const g = wedgeGeometry(5, n);
    let lastRho = g.alpha11;
    for (const sigma of [0.1, 0.4, 0.8, 1.2, 1.5].map(x => x * Math.PI / 3.2)) {
      const { rho, e1 } = domeDrive(g, sigma);
      assert.ok(Math.abs(Math.sin(rho) - Math.cos(sigma) * Math.sin(g.alpha11)) < 1e-12);
      assert.ok(rho < lastRho && e1 < 0);
      lastRho = rho;
      const profile = wedgeProfile(g, rho, e1)!;
      for (let k = 1; k <= n; k++) {
        assert.ok(profile[k][1] < profile[k - 1][1], `σ=${sigma}: P${k} below P${k - 1}`);
        assert.ok(profile[k][0] > 0, 'stays on its meridian half-plane');
      }
    }
  }
});

test('no panels intersect during the fold', async () => {
  for (const n of [3, 4, 5]) {
    const { mesh, solver } = createDome(await generatePattern(5, n), { r: 5, n });
    const { positions: p, triangles } = mesh;
    const tris = [];
    for (let t = 0; t < triangles.length; t += 3) tris.push(triangles.slice(t, t + 3));
    const edgeList = [...triangleEdges(triangles).keys()].map(k => k.split(',').map(Number));
    for (const t of [0.3, 0.6, 0.9]) {
      solver.setProgress(t);
      for (const [a, b] of edgeList) for (const tri of tris) {
        if (tri.includes(a) || tri.includes(b)) continue;
        assert.ok(!segmentHitsTriangle(p, a, b, tri), `t=${t}: edge ${a}-${b} pierces a panel`);
      }
    }
  }
});

// Proper crossing only: touching at vertices or along shared mirror planes is fine.
function segmentHitsTriangle(p: Float64Array, a: number, b: number, [i, j, k]: number[]): boolean {
  const v = (m: number) => [p[3 * m], p[3 * m + 1], p[3 * m + 2]];
  const sub = (x: number[], y: number[]) => x.map((c, q) => c - y[q]);
  const cross = (x: number[], y: number[]) => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const A = v(a), B = v(b), P = v(i), Q = v(j), R = v(k);
  const e1 = sub(Q, P), e2 = sub(R, P), dir = sub(B, A);
  const h = cross(dir, e2);
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-12) return false;
  const s = sub(A, P);
  const u = dot(s, h) / det;
  const q = cross(s, e1);
  const w = dot(dir, q) / det;
  const t = dot(e2, q) / det;
  const eps = 1e-6;
  return t > eps && t < 1 - eps && u > eps && w > eps && u + w < 1 - eps;
}
