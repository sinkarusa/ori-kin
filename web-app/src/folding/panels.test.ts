import assert from 'node:assert/strict';
import test from 'node:test';
import { generateBarrelVaultPattern } from '../utils/barrel_vault';
import { generateDoubleBarrelVaultPattern } from '../utils/double_barrel_vault';
import { generatePattern } from '../utils/pattern_generator';
import { calculateFoldingAngle, calculateHeight, calculateSegmentLength } from '../utils/calculations';
import { createDome } from './dome';
import { createDoubleVault } from './doubleVault';
import { buildMesh } from './mesh';
import type { FoldMesh } from './model';
import { buildPanels, type Panel } from './panels';

// The browser normally fetches this configuration; use the matching defaults in Node.
const originalFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = originalFetch; });

const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
const xy = (p: Float64Array, v: number): [number, number] => [p[3 * v], p[3 * v + 1]];
const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

async function barrelVault(n: number, fraction: number) {
  const s = calculateSegmentLength(2, 180 / n);
  const h = fraction * calculateHeight(s, calculateFoldingAngle(180 / n));
  return buildMesh(await generateBarrelVaultPattern(2, n, 2, 180, h));
}

/** Contract checks shared by every pattern; returns the panels. */
function checkPanels(mesh: FoldMesh): Panel[] {
  const { positions: p, triangles, edges } = mesh;
  const panels = buildPanels(mesh);
  const scale = Math.max(...p.map(Math.abs));
  const physical = new Set(edges.map(([a, b]) => key(a, b)));
  const diagonals = new Set<string>();
  for (let t = 0; t < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const id = key(triangles[t + k], triangles[t + (k + 1) % 3]);
      if (!physical.has(id)) diagonals.add(id);
    }
  }

  const uses = new Map<number, number[]>(); // edge id → signed panel uses (+ forward a→b, − reverse)
  let panelArea = 0, panelTriangles = 0;
  panels.forEach((panel, pi) => {
    const { vertices, edges: ids } = panel;
    const L = vertices.length;
    assert.ok(L >= 3 && ids.length === L, 'one edge per side');
    assert.equal(new Set(vertices).size, L, 'simple loop');
    let area = 0;
    for (let i = 0; i < L; i++) {
      const a = vertices[i], b = vertices[(i + 1) % L], c = vertices[(i + 2) % L];
      const e = edges[ids[i]];
      assert.ok(e, 'edge id indexes mesh.edges');
      assert.equal(key(e[0], e[1]), key(a, b), `edges[${i}] joins vertices ${i} and ${i + 1}`);
      assert.ok(!diagonals.has(key(a, b)), 'no triangulation diagonal as a side');
      assert.ok(cross(xy(p, a), xy(p, b), xy(p, c)) >= -1e-9 * scale * scale, 'convex');
      area += cross([0, 0], xy(p, a), xy(p, b)) / 2;
      uses.set(ids[i], [...(uses.get(ids[i]) ?? []), e[0] === a ? pi + 1 : -(pi + 1)]);
    }
    assert.ok(area > 0, 'counterclockwise');
    panelArea += area;
    panelTriangles += L - 2;
  });

  // Panels tile the triangles exactly.
  let triangleArea = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    triangleArea += cross(xy(p, triangles[t]), xy(p, triangles[t + 1]), xy(p, triangles[t + 2])) / 2;
  }
  assert.ok(Math.abs(panelArea - triangleArea) < 1e-9 * triangleArea, 'panel area equals sheet area');
  assert.equal(panelTriangles, triangles.length / 3, 'every triangle lies in one panel');
  for (let t = 0; t < triangles.length; t += 3) {
    const c = [0, 1].map(k => (p[3 * triangles[t] + k] + p[3 * triangles[t + 1] + k] + p[3 * triangles[t + 2] + k]) / 3) as [number, number];
    const inside = panels.filter(({ vertices: v }) =>
      v.every((a, i) => cross(xy(p, a), xy(p, v[(i + 1) % v.length]), c) > 0));
    assert.equal(inside.length, 1, 'triangle centroid inside exactly one panel');
  }

  // Creases separate two panels with opposite orientation; boundaries and cut lips border one.
  edges.forEach(([, , kind], i) => {
    const u = uses.get(i) ?? [];
    if (kind === 'B') assert.equal(u.length, 1, `boundary edge ${i} borders one panel`);
    else {
      assert.equal(u.length, 2, `${kind} crease ${i} borders two panels`);
      assert.notEqual(Math.sign(u[0]), Math.sign(u[1]), 'opposite orientation');
      assert.notEqual(Math.abs(u[0]), Math.abs(u[1]), 'two distinct panels');
    }
  });
  return panels;
}

const strictlyConvex = (p: Float64Array, v: number[]) =>
  v.every((a, i) => cross(xy(p, a), xy(p, v[(i + 1) % v.length]), xy(p, v[(i + 2) % v.length])) > 1e-9);

const hasParallelSides = (p: Float64Array, v: number[]) => {
  const side = (i: number) => {
    const [ax, ay] = xy(p, v[i]), [bx, by] = xy(p, v[(i + 1) % 4]);
    return [bx - ax, by - ay];
  };
  return [0, 1].some(i => {
    const [ux, uy] = side(i), [wx, wy] = side(i + 2);
    return Math.abs(ux * wy - uy * wx) < 1e-9 * Math.hypot(ux, uy) * Math.hypot(wx, wy);
  });
};

test('square split by a diagonal is one panel; a diagonal crease gives two', () => {
  const positions = new Float64Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  const triangles = [0, 1, 2, 0, 2, 3];
  const rim: FoldMesh['edges'] = [[0, 1, 'B'], [1, 2, 'B'], [2, 3, 'B'], [0, 3, 'B']];
  const quad = checkPanels({ positions, triangles, edges: rim });
  assert.deepEqual(quad, [{ vertices: [0, 1, 2, 3], edges: [0, 1, 2, 3] }]);
  const halves = checkPanels({ positions, triangles, edges: [...rim, [0, 2, 'V']] });
  assert.deepEqual(halves.map(q => q.vertices), [[0, 1, 2], [0, 2, 3]]);
  assert.deepEqual(halves.map(q => q.edges), [[0, 1, 4], [4, 2, 3]]);
});

test('rejects non-convex panels and dangling diagonals', () => {
  // Arrow-head: a reflex vertex at index 3 joined by diagonals only.
  const positions = new Float64Array([0, 0, 0, 2, 0, 0, 2, 2, 0, 1, 0.5, 0]);
  const arrow: FoldMesh = {
    positions, triangles: [0, 1, 3, 1, 2, 3],
    edges: [[0, 1, 'B'], [1, 2, 'B'], [2, 3, 'B'], [0, 3, 'B']],
  };
  assert.throws(() => buildPanels(arrow), /not convex/);
  assert.throws(() => buildPanels({ ...arrow, triangles: [0, 1, 3] }), /only one triangle/);
});

for (const n of [5, 6]) {
  test(`barrel vault h = hMax has triangular panels, n=${n}`, async () => {
    const mesh = await barrelVault(n, 1);
    const panels = checkPanels(mesh);
    const triangles = panels.filter(q => q.vertices.length === 3);
    assert.ok(triangles.length > 0);
    for (const q of triangles) assert.ok(strictlyConvex(mesh.positions, q.vertices));
  });

  for (const fraction of [0.75, 0.3]) {
    test(`barrel vault h < hMax has trapezoidal panels, n=${n}, h/hMax=${fraction}`, async () => {
      const mesh = await barrelVault(n, fraction);
      const panels = checkPanels(mesh);
      assert.equal(panels.length, mesh.triangles.length / 6, 'every quad is two triangles');
      for (const q of panels) {
        assert.equal(q.vertices.length, 4);
        assert.ok(strictlyConvex(mesh.positions, q.vertices), 'no collinear corner');
        assert.ok(hasParallelSides(mesh.positions, q.vertices), 'trapezoid');
      }
    });
  }
}

for (const n of [3, 4, 5]) {
  test(`pseudo-dome panels are its triangles and cut lips stay open, n=${n}`, async () => {
    const r = 1;
    const { mesh } = createDome(await generatePattern(r, n), { r, n });
    const panels = checkPanels(mesh);
    assert.equal(panels.length, mesh.triangles.length / 3);
    // The main radial cut: coincident B edges with distinct vertex ids in different panels.
    const p = mesh.positions;
    const owner = new Map<number, number>();
    panels.forEach((q, i) => q.edges.forEach(e => owner.set(e, i)));
    const lips = mesh.edges.map(([a, b, kind], i) => ({ a, b, kind, i })).filter(e => e.kind === 'B');
    const pos = (v: number) => xy(p, v).map(c => c.toFixed(9)).join(',');
    const geo = (e: { a: number; b: number }) => [pos(e.a), pos(e.b)].sort().join('|');
    const byGeometry = new Map<string, number[]>();
    for (const e of lips) byGeometry.set(geo(e), [...(byGeometry.get(geo(e)) ?? []), e.i]);
    const pairs = [...byGeometry.values()].filter(ids => ids.length === 2);
    assert.ok(pairs.length >= 1, 'cut has two lips');
    for (const [e, f] of pairs) {
      assert.notEqual(key(mesh.edges[e][0], mesh.edges[e][1]), key(mesh.edges[f][0], mesh.edges[f][1]));
      assert.notEqual(owner.get(e), owner.get(f));
    }
  });
}

// Obtuse, equilateral, semicircular and n = 2 arches (see doubleVault.test.ts).
for (const [r, n, m, a] of [[3, 3, 2, 2], [3, 3, 1, 3], [2, 4, 1, 0], [3, 2, 2, 5]]) {
  test(`double barrel vault panels, r=${r}, n=${n}, m=${m}, a=${a}`, async () => {
    const traces = await generateDoubleBarrelVaultPattern(r, n, m, 180, a);
    const { mesh } = createDoubleVault(traces, { r, n, m, omega: 180, a });
    const panels = checkPanels(mesh);
    for (const q of panels) {
      assert.ok(q.vertices.length === 3 || q.vertices.length === 4);
      assert.ok(strictlyConvex(mesh.positions, q.vertices));
      if (q.vertices.length === 4) assert.ok(hasParallelSides(mesh.positions, q.vertices), 'trapezoid');
    }
  });
}
