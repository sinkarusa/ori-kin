import assert from 'node:assert/strict';
import test from 'node:test';
import { generateBarrelVaultPattern } from '../utils/barrel_vault';
import { calculateFoldingAngle, calculateHeight, calculateSegmentLength } from '../utils/calculations';
import { generateDoubleBarrelVaultPattern } from '../utils/double_barrel_vault';
import { generatePattern } from '../utils/pattern_generator';
import { createAnalyticalSolver } from './analytical';
import { createDome } from './dome';
import { createDoubleVault } from './doubleVault';
import { buildMesh } from './mesh';
import type { FoldMesh, FoldSolver } from './model';
import { toObj } from './obj';
import { buildPanels } from './panels';

// The browser normally fetches this configuration; use the matching defaults in Node.
const originalFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = originalFetch; });

function parse(obj: string) {
  const vertices: number[][] = [];
  const faces: number[][] = [];
  for (const line of obj.split('\n')) {
    const [tag, ...rest] = line.trim().split(/\s+/);
    if (tag === 'v') vertices.push(rest.map(Number));
    if (tag === 'f') faces.push(rest.map(i => Number(i) - 1));
  }
  return { vertices, faces };
}

const point = (p: Float64Array, i: number) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
const sub = (a: number[], b: number[]) => a.map((v, k) => v - b[k]);
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]) => a.reduce((s, v, k) => s + v * b[k], 0);

async function single(): Promise<{ mesh: FoldMesh; solver: FoldSolver }> {
  const r = 2, n = 6, m = 2, omega = 180;
  const s = calculateSegmentLength(r, omega / n);
  const alpha = calculateFoldingAngle(omega / n);
  const h = 0.75 * calculateHeight(s, alpha);
  const mesh = buildMesh(await generateBarrelVaultPattern(r, n, m, omega, h));
  return { mesh, solver: createAnalyticalSolver(mesh, { n, s, h, alpha }) };
}

const patterns: [string, () => Promise<{ mesh: FoldMesh; solver: FoldSolver }>][] = [
  ['single barrel vault', single],
  ['double barrel vault', async () => createDoubleVault(await generateDoubleBarrelVaultPattern(3, 3, 2, 180, 3), { r: 3, n: 3, m: 2, omega: 180, a: 3 })],
  ['pseudo-dome', async () => createDome(await generatePattern(5, 5), { r: 5, n: 5 })],
];

for (const [label, make] of patterns) {
  test(`${label}: triangle OBJ round-trips the posed mesh exactly`, async () => {
    const { mesh, solver } = await make();
    solver.setProgress(0.6);
    const { positions, triangles } = mesh;
    assert.ok(positions.some((v, i) => i % 3 === 2 && v !== 0), 'mesh is posed out of plane');
    const { vertices, faces } = parse(toObj(mesh));
    assert.equal(vertices.length, positions.length / 3, 'no vertex merged or dropped (cuts preserved)');
    vertices.forEach((v, i) => assert.deepEqual(v, point(positions, i).map(x => x + 0)));
    assert.deepEqual(faces.flat(), triangles);
  });

  test(`${label}: panel OBJ gives planar polygons covering every triangle`, async () => {
    const { mesh, solver } = await make();
    solver.setProgress(0.6);
    const { positions, triangles } = mesh;
    const panels = buildPanels(mesh);
    const { vertices, faces } = parse(toObj(mesh, { faces: 'panels' }));
    assert.equal(vertices.length, positions.length / 3);
    assert.deepEqual(faces, panels.map(p => p.vertices));
    // Panel area (flat, via the sheet's triangles) equals the triangle total.
    const area = (loop: number[], p: number[][]) => {
      let a = [0, 0, 0];
      for (let k = 1; k + 1 < loop.length; k++) {
        const c = cross(sub(p[loop[k]], p[loop[0]]), sub(p[loop[k + 1]], p[loop[0]]));
        a = a.map((v, j) => v + c[j]);
      }
      return Math.hypot(...a) / 2;
    };
    let triArea = 0;
    for (let t = 0; t < triangles.length; t += 3) triArea += area(triangles.slice(t, t + 3), vertices);
    const panelArea = faces.reduce((s, f) => s + area(f, vertices), 0);
    assert.ok(Math.abs(panelArea - triArea) < 1e-9 * triArea, `${panelArea} vs ${triArea}`);
    // Rigid panels stay planar while posed.
    for (const f of faces) {
      const normal = cross(sub(vertices[f[1]], vertices[f[0]]), sub(vertices[f[2]], vertices[f[0]]));
      const size = Math.hypot(...normal);
      for (const v of f) assert.ok(Math.abs(dot(normal, sub(vertices[v], vertices[f[0]]))) / size < 1e-9);
    }
  });
}

test('pseudo-dome keeps coincident cut lips as separate vertices', async () => {
  const { mesh } = createDome(await generatePattern(5, 5), { r: 5, n: 5 });
  const { vertices } = parse(toObj(mesh));
  const seen = new Set(vertices.map(v => v.join(',')));
  assert.ok(seen.size < vertices.length, 'flat sheet has coincident vertices across the cut');
});

test('exact output for a small mesh, scale untouched, -0 normalized', () => {
  const mesh: FoldMesh = {
    positions: new Float64Array([0, 0, -0, 1.5, 0, 0, 1.5, 2.25, 0.1, 0, 2.25, 1e-12]),
    triangles: [0, 1, 2, 0, 2, 3],
    edges: [[0, 1, 'B'], [1, 2, 'B'], [2, 3, 'B'], [0, 3, 'B']],
  };
  assert.equal(toObj(mesh, { name: 'demo sheet' }), [
    '# ORI-KIN folded sheet (zero thickness)',
    '# units: metres',
    '# vertices 4, faces 2 (triangles)',
    'o demo_sheet',
    'v 0 0 0',
    'v 1.5 0 0',
    'v 1.5 2.25 0.1',
    'v 0 2.25 1e-12',
    'f 1 2 3',
    'f 1 3 4',
    '',
  ].join('\n'));
  assert.match(toObj(mesh, { faces: 'panels' }), /\nf 1 2 3 4\n$/);
});

test('rejects non-finite coordinates and dangling indices', () => {
  const edges: FoldMesh['edges'] = [];
  assert.throws(() => toObj({ positions: new Float64Array([0, 0, NaN]), triangles: [], edges }), /non-finite/);
  assert.throws(() => toObj({ positions: new Float64Array(6), triangles: [0, 1, 2], edges }), /missing vertex 2/);
});
