import assert from 'node:assert/strict';
import test from 'node:test';
import { generateBarrelVaultPattern } from '../utils/barrel_vault';
import { calculateFoldingAngle, calculateHeight, calculateSegmentLength } from '../utils/calculations';
import { createAnalyticalSolver } from './analytical';
import { buildMesh } from './mesh';
import { createSolver, dihedral } from './solver';

// The browser normally fetches this configuration; use the matching defaults in Node.
const originalFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = originalFetch; });

async function vault(r: number, n: number, m: number, omega: number, fraction = 1) {
  const s = calculateSegmentLength(r, omega / n);
  const alpha = calculateFoldingAngle(omega / n);
  const h = fraction * calculateHeight(s, alpha);
  const mesh = buildMesh(await generateBarrelVaultPattern(r, n, m, omega, h));
  return { mesh, geometry: { n, s, h, alpha } };
}

function length(p: Float64Array, a: number, b: number) {
  return Math.hypot(...[0, 1, 2].map(k => p[3 * a + k] - p[3 * b + k]));
}

for (const n of [5, 6]) for (const fraction of [0.75, 1]) {
  test(`symmetric path preserves triangle lengths, n=${n}, h/hMax=${fraction}`, async () => {
    const { mesh, geometry } = await vault(2, n, 2, 180, fraction);
    const solver = createAnalyticalSolver(mesh, geometry);
    const { positions, triangles } = mesh;
    const flat = positions.slice();
    for (const t of [0.3, 0.8, 1, 0.1]) {
      solver.setProgress(t);
      for (let i = 0; i < triangles.length; i++) {
        const a = triangles[i], b = triangles[i % 3 === 2 ? i - 2 : i + 1];
        assert.ok(Math.abs(length(positions, a, b) - length(flat, a, b)) < 1e-9);
      }
    }
    solver.setProgress(0);
    assert.deepEqual(positions, flat);
  });
}

test('symmetric path agrees with the generated mountain and valley assignments', async () => {
  const { mesh, geometry } = await vault(2, 6, 2, 180, 0.75);
  const { positions, triangles } = mesh;
  const opposite = new Map<string, number>();
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    opposite.set(`${a}:${b}`, c).set(`${b}:${c}`, a).set(`${c}:${a}`, b);
  }
  createAnalyticalSolver(mesh, geometry).setProgress(0.5);
  for (const [a, b, kind] of mesh.edges) {
    if (kind === 'B') continue;
    const angle = dihedral(positions, opposite.get(`${a}:${b}`)!, opposite.get(`${b}:${a}`)!, a, b);
    assert.ok(angle !== null && (kind === 'M' ? angle < 0 : angle > 0), `${a}:${b} ${kind} ${angle}`);
  }
});

test('horseshoe matches thesis Table 3.5 at 30° inclination', async () => {
  // m=3 repeats the two-row tile five times, giving ten rows.
  const { mesh, geometry } = await vault(4, 6, 3, 200);
  const p = mesh.positions;
  const first = mesh.edges.find(([a, b]) => p[3*a+1] === 0 && p[3*b+1] === 0 && Math.min(p[3*a], p[3*b]) === 0)!;
  createAnalyticalSolver(mesh, geometry).setProgress(1 / 3);
  const [a, b] = first;
  const heading = Math.atan(Math.abs((p[3*a+2] - p[3*b+2]) / (p[3*a] - p[3*b])));
  const delta = heading / (geometry.n - 1);
  const ys = p.filter((_, i) => i % 3 === 1);
  assert.ok(Math.abs(2 * geometry.n * delta * 180 / Math.PI - 102.16) < 0.01);
  assert.ok(Math.abs(geometry.s / (2 * Math.sin(delta)) - 7.75) < 0.01);
  assert.ok(Math.abs(Math.max(...ys) - Math.min(...ys) - 5.95) < 0.01);
});

test('XPBD folds the default generated vault and resets exactly', async () => {
  const { mesh } = await vault(2, 6, 1, 180);
  const flat = mesh.positions.slice();
  const solver = createSolver(mesh);
  solver.setProgress(0.5);
  for (let i = 0; i < 120; i++) solver.step();
  assert.ok(mesh.positions.every(Number.isFinite));
  assert.ok(mesh.positions.some((v, i) => i % 3 === 2 && Math.abs(v) > 0.01));
  for (const [a, b] of mesh.edges) {
    assert.ok(Math.abs(length(mesh.positions, a, b) / length(flat, a, b) - 1) < 0.01);
  }
  solver.setProgress(0);
  assert.deepEqual(mesh.positions, flat);
});
