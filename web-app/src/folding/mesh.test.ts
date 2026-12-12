import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ScatterTrace } from '../utils/pattern_generator';
import { generateBarrelVaultPattern } from '../utils/barrel_vault';
import {
  calculateFoldingAngle,
  calculateHeight,
  calculateSegmentAngle,
  calculateSegmentLength,
} from '../utils/calculations';
import { buildMesh, MeshBuildError } from './mesh';
import type { FoldMesh } from './model';

// The generator's config loader fetches JSON; serve an empty override so the
// built-in defaults are used without network access or warnings.
(globalThis as { fetch: unknown }).fetch = async () => ({ ok: true, json: async () => ({}) });

const R = 10;
const OMEGA = 90;
const M_COLOR = 'rgb(255,0,0)';
const V_COLOR = 'rgb(0,0,255)';
const B_COLOR = 'black';

const hMax = (n: number) => {
  const s = calculateSegmentLength(R, calculateSegmentAngle(OMEGA, n));
  return calculateHeight(s, calculateFoldingAngle(calculateSegmentAngle(OMEGA, n)));
};

const line = (x0: number, y0: number, x1: number, y1: number, color: string): ScatterTrace => ({
  x: [x0, x1],
  y: [y0, y1],
  mode: 'lines',
  line: { color, width: 1 },
});

const square = (): ScatterTrace[] => [
  line(0, 0, 1, 0, B_COLOR),
  line(1, 0, 1, 1, B_COLOR),
  line(1, 1, 0, 1, B_COLOR),
  line(0, 1, 0, 0, B_COLOR),
];

const xy = (mesh: FoldMesh, v: number): [number, number] => [mesh.positions[3 * v], mesh.positions[3 * v + 1]];

/** Structural invariants every mesh must satisfy; returns the panel count. */
function checkMesh(mesh: FoldMesh): number {
  const { positions, triangles, edges } = mesh;
  const nV = positions.length / 3;
  assert.equal(triangles.length % 3, 0);
  for (let v = 0; v < nV; v++) assert.equal(positions[3 * v + 2], 0, 'flat state has z = 0');

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let v = 0; v < nV; v++) {
    const [x, y] = xy(mesh, v);
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }

  // CCW, non-degenerate triangles tiling the rectangular sheet.
  let area = 0;
  const triEdgeUse = new Map<string, number>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const [ax, ay] = xy(mesh, a), [bx, by] = xy(mesh, b), [cx, cy] = xy(mesh, c);
    const twice = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    assert.ok(twice > 0, 'triangle is CCW and non-degenerate');
    area += twice / 2;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) triEdgeUse.set(key(p, q), (triEdgeUse.get(key(p, q)) ?? 0) + 1);
  }
  const sheet = (maxX - minX) * (maxY - minY);
  assert.ok(Math.abs(area - sheet) < 1e-9 * sheet, `area ${area} vs sheet ${sheet}`);

  // Manifold disk: Euler characteristic 1, every triangle edge used once or twice.
  assert.equal(nV - triEdgeUse.size + triangles.length / 3, 1, 'Euler characteristic');
  for (const n of triEdgeUse.values()) assert.ok(n === 1 || n === 2);

  // Creases: unique, real triangle edges, B on the rim only, M/V interior only.
  const edgeKeys = new Set<string>();
  for (const [a, b, kind] of edges) {
    assert.ok(a < b);
    const k = key(a, b);
    assert.ok(!edgeKeys.has(k), 'no duplicate edges');
    edgeKeys.add(k);
    const uses = triEdgeUse.get(k);
    assert.equal(uses, kind === 'B' ? 1 : 2, `edge ${kind} ${k} triangle uses`);
  }
  for (const [k, n] of triEdgeUse) if (n === 1) assert.ok(edgeKeys.has(k), 'every rim edge is a B edge');

  // No vertex lies inside any edge (T-junctions split).
  for (const [a, b] of edges) {
    const [ax, ay] = xy(mesh, a), [bx, by] = xy(mesh, b);
    const len = Math.hypot(bx - ax, by - ay);
    for (let v = 0; v < nV; v++) {
      if (v === a || v === b) continue;
      const [px, py] = xy(mesh, v);
      const along = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len;
      const off = Math.abs((px - ax) * (by - ay) - (py - ay) * (bx - ax)) / len;
      assert.ok(!(off < 1e-9 && along > 1e-9 && along < len - 1e-9), 'vertex inside an edge');
    }
  }

  // Panels = triangles joined across non-crease (diagonal) edges.
  const parent = Array.from({ length: triangles.length / 3 }, (_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const owner = new Map<string, number>();
  for (let t = 0; t < triangles.length; t += 3) {
    for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) {
      const k = key(triangles[t + p], triangles[t + q]);
      if (edgeKeys.has(k)) continue;
      const o = owner.get(k);
      if (o === undefined) owner.set(k, t / 3); else parent[find(o)] = find(t / 3);
    }
  }
  return new Set(parent.map((_, i) => find(i))).size;
}

const edgesOnLine = (mesh: FoldMesh, y: number) =>
  mesh.edges.filter(([a, b]) => Math.abs(xy(mesh, a)[1] - y) < 1e-9 && Math.abs(xy(mesh, b)[1] - y) < 1e-9);

test('real generator: valid meshes across n, m and h', async () => {
  for (const n of [2, 3, 4, 5, 6, 7]) {
    for (const m of [1, 2, 3]) {
      for (const frac of [0.15, 0.5, 0.9]) {
        const h = frac * hMax(n);
        const mesh = buildMesh(await generateBarrelVaultPattern(R, n, m, OMEGA, h));
        const panels = checkMesh(mesh);
        // n panels per strip, two strips per cell, 2m - 1 cells.
        assert.equal(panels, 2 * n * (2 * m - 1), `panels n=${n} m=${m} h=${h}`);
        assert.ok(mesh.edges.some((e) => e[2] === 'M'));
        assert.ok(mesh.edges.some((e) => e[2] === 'V'));
      }
    }
  }
});

test('real generator: max height (and clipped heights) give triangular panels', async () => {
  for (const n of [3, 4, 5, 6]) {
    const exact = buildMesh(await generateBarrelVaultPattern(R, n, 2, OMEGA, hMax(n)));
    const clipped = buildMesh(await generateBarrelVaultPattern(R, n, 2, OMEGA, 1e6));
    assert.equal(checkMesh(exact), 2 * n * 3);
    assert.deepEqual([...clipped.positions], [...exact.positions]);
    assert.deepEqual(clipped.edges, exact.edges);
    // Zero-length trapezoid flats collapse, so most panels are single triangles.
    assert.ok(exact.triangles.length / 3 < 2 * (2 * n * 3), 'some panels are triangles');
  }
});

test('real generator: boundary lines are split at every vertex on them', async () => {
  const n = 5, m = 2, h = 0.5 * hMax(n);
  const mesh = buildMesh(await generateBarrelVaultPattern(R, n, m, OMEGA, h));
  const left = mesh.edges.filter(([a, b]) => Math.abs(xy(mesh, a)[0]) < 1e-9 && Math.abs(xy(mesh, b)[0]) < 1e-9);
  // Left boundary has a vertex at every horizontal crease line y = 2hk.
  assert.equal(left.length, 2 * (2 * m - 1));
  assert.ok(left.every((e) => e[2] === 'B'));
  const top = edgesOnLine(mesh, 2 * h * (2 * m - 1));
  assert.ok(top.length > 1, 'top boundary split where diagonals meet it');
  assert.ok(top.every((e) => e[2] === 'B'));
});

test('real generator: even-n closing valley overlap resolves to the mountain flat', async () => {
  for (const n of [2, 4, 6]) {
    const h = 0.5 * hMax(n);
    const mesh = buildMesh(await generateBarrelVaultPattern(R, n, 2, OMEGA, h));
    const total = Math.max(...mesh.edges.map(([a]) => xy(mesh, a)[0]));
    const s = calculateSegmentLength(R, calculateSegmentAngle(OMEGA, n));
    for (const y of [2 * h, -2 * h]) {
      const lineEdges = edgesOnLine(mesh, y);
      const last = lineEdges.find(([a, b]) => Math.max(xy(mesh, a)[0], xy(mesh, b)[0]) > total - 1e-9);
      assert.ok(last, `edge reaching the right rim on y=${y}`);
      assert.equal(last[2], 'M');
      const len = Math.abs(xy(mesh, last[0])[0] - xy(mesh, last[1])[0]);
      const sAngled = 2 * h / Math.tan((calculateFoldingAngle(calculateSegmentAngle(OMEGA, n)) * Math.PI) / 180);
      assert.ok(Math.abs(len - (s - sAngled / 2)) < 1e-9);
    }
  }
});

test('real generator: odd n keeps the closing valley', async () => {
  const n = 5, h = 0.5 * hMax(n);
  const mesh = buildMesh(await generateBarrelVaultPattern(R, n, 2, OMEGA, h));
  const total = Math.max(...mesh.edges.map(([a]) => xy(mesh, a)[0]));
  const last = edgesOnLine(mesh, 2 * h).find(([a, b]) => Math.max(xy(mesh, a)[0], xy(mesh, b)[0]) > total - 1e-9);
  assert.equal(last?.[2], 'V');
});

test('duplicates, reversed traces and near-coincident points merge', async () => {
  const traces = await generateBarrelVaultPattern(R, 4, 2, OMEGA, 0.4 * hMax(4));
  const base = buildMesh(traces);
  const noisy = traces.map((t) => ({ ...t, x: t.x.map((v) => v + 1e-12), y: t.y.map((v) => v - 1e-12) }));
  const reversed = traces.map((t) => ({ ...t, x: [...t.x].reverse(), y: [...t.y].reverse() }));
  const mesh = buildMesh([...traces, ...reversed, ...noisy]);
  checkMesh(mesh);
  assert.equal(mesh.positions.length, base.positions.length);
  assert.equal(mesh.triangles.length, base.triangles.length);
  assert.deepEqual(mesh.edges.map((e) => e[2]).sort(), base.edges.map((e) => e[2]).sort());
});

test('synthetic: square with a diagonal crease and a T-junction split', () => {
  const diag = buildMesh([...square(), line(0, 0, 1, 1, M_COLOR)]);
  assert.equal(checkMesh(diag), 2);
  assert.equal(diag.triangles.length / 3, 2);
  assert.deepEqual(diag.edges.map((e) => e[2]).sort(), ['B', 'B', 'B', 'B', 'M']);

  // A valley from the middle of the bottom rim to the middle of the top rim.
  const tee = buildMesh([...square(), line(0.5, 0, 0.5, 1, V_COLOR)]);
  assert.equal(checkMesh(tee), 2);
  assert.equal(tee.edges.filter((e) => e[2] === 'B').length, 6);
});

test('synthetic: polyline traces and colour spelling variants', () => {
  const rim: ScatterTrace = { x: [0, 2, 2, 0, 0], y: [0, 0, 1, 1, 0], mode: 'lines', line: { color: 'BLACK', width: 1 } };
  const mesh = buildMesh([rim, line(1, 0, 1, 1, 'rgb(255, 0, 0)')]);
  assert.equal(checkMesh(mesh), 2);
});

test('rejects invalid input', async () => {
  const bad: [string, ScatterTrace[]][] = [
    ['empty', []],
    ['unknown colour', [...square(), line(0, 0, 1, 1, 'green')]],
    ['NaN', [...square(), line(0, 0, NaN, 1, M_COLOR)]],
    ['crossing', [...square(), line(0, 0, 1, 1, M_COLOR), line(1, 0, 0, 1, V_COLOR)]],
    ['dangling', [...square(), line(0, 0, 0.5, 0.5, M_COLOR)]],
    ['boundary inside', [...square(), line(0, 0, 1, 1, B_COLOR)]],
    ['fold on rim', [line(0, 0, 1, 0, M_COLOR), line(1, 0, 1, 1, B_COLOR), line(1, 1, 0, 1, B_COLOR), line(0, 1, 0, 0, B_COLOR)]],
    ['boundary overlaps fold', [...square(), line(0, 0, 1, 0, V_COLOR)]],
    ['disconnected', [...square(), ...square().map((t) => ({ ...t, x: t.x.map((v) => v + 3) }))]],
    ['open outline', square().slice(0, 3)],
    ['generator h = 0', await generateBarrelVaultPattern(R, 4, 2, OMEGA, 0)],
    ['generator n = 1', await generateBarrelVaultPattern(R, 1, 1, OMEGA, 0.5 * hMax(1))],
  ];
  for (const [name, traces] of bad) {
    assert.throws(() => buildMesh(traces), MeshBuildError, name);
  }
});
