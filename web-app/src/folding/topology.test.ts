import assert from 'node:assert/strict';
import test from 'node:test';
import { generateBarrelVaultPattern } from '../utils/barrel_vault';
import { generateDoubleBarrelVaultPattern } from '../utils/double_barrel_vault';
import { generatePattern } from '../utils/pattern_generator';
import { calculateFoldingAngle, calculateHeight, calculateSegmentLength } from '../utils/calculations';
import { createDome } from './dome';
import { createDoubleVault } from './doubleVault';
import type { Mechanism } from './mechanism';
import { buildMesh } from './mesh';
import type { FoldMesh } from './model';
import { buildMechanism } from './topology';

// The browser normally fetches this configuration; use the matching defaults in Node.
const originalFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = originalFetch; });

async function barrelVault(n: number, m: number, fraction: number) {
  const s = calculateSegmentLength(2, 180 / n);
  const h = fraction * calculateHeight(s, calculateFoldingAngle(180 / n));
  return buildMesh(await generateBarrelVaultPattern(2, n, m, 180, h));
}

/** Rank of signed loop vectors over the reals. */
function rank(loops: number[][], columns: number): number {
  const rows = loops.map(loop => {
    const v = new Array<number>(columns).fill(0);
    for (const s of loop) v[Math.abs(s) - 1] += Math.sign(s);
    return v;
  });
  let r = 0;
  for (let j = 0; j < columns && r < rows.length; j++) {
    let best = r;
    for (let i = r; i < rows.length; i++) if (Math.abs(rows[i][j]) > Math.abs(rows[best][j])) best = i;
    if (Math.abs(rows[best][j]) < 1e-9) continue;
    [rows[r], rows[best]] = [rows[best], rows[r]];
    for (let i = r + 1; i < rows.length; i++) {
      const f = rows[i][j] / rows[r][j];
      for (let k = j; k < columns; k++) rows[i][k] -= f * rows[r][k];
    }
    r++;
  }
  return r;
}

/** Contract checks shared by every pattern; returns the mechanism. */
function checkMechanism(mesh: FoldMesh): Mechanism {
  const mech = buildMechanism(mesh);
  const { panels, hinges, loops, degrees, flat } = mech;
  assert.deepEqual(flat, mesh.positions);
  assert.notEqual(flat, mesh.positions, 'flat is a copy');

  const creases = mesh.edges.map((e, i) => [e, i] as const).filter(([e]) => e[2] !== 'B');
  assert.equal(hinges.length, creases.length, 'one hinge per crease');
  hinges.forEach((h, i) => {
    const [[a, b, kind], edge] = creases[i];
    assert.deepEqual([h.a, h.b, h.kind, h.edge], [a, b, kind, edge]);
    const L = panels[h.left].vertices, R = panels[h.right].vertices;
    const side = (loop: number[], from: number, to: number) =>
      loop.some((v, k) => v === from && loop[(k + 1) % loop.length] === to);
    assert.ok(side(L, a, b), 'left panel runs a → b');
    assert.ok(side(R, b, a), 'right panel runs b → a');
  });

  // Each loop is a closed directed walk in the dual graph.
  const ends = (s: number) => {
    const h = hinges[Math.abs(s) - 1];
    assert.ok(h, 'signed one-based hinge id');
    return s > 0 ? [h.left, h.right] : [h.right, h.left];
  };
  for (const loop of loops) {
    assert.ok(loop.length >= 2);
    assert.equal(new Set(loop.map(Math.abs)).size, loop.length, 'hinge used once per loop');
    loop.forEach((s, k) => assert.equal(ends(s)[1], ends(loop[(k + 1) % loop.length])[0], 'consecutive hinges share a panel'));
  }
  assert.equal(loops.length, hinges.length - panels.length + 1, 'Euler: L = j − l + 1');
  assert.equal(rank(loops, hinges.length), loops.length, 'loops are independent');

  // Degrees: interior vertices, all incident edges are hinges.
  const boundary = new Set(mesh.edges.filter(e => e[2] === 'B').flatMap(([a, b]) => [a, b]));
  for (const [v, d] of degrees) {
    assert.ok(!boundary.has(v), `vertex ${v} is interior`);
    assert.equal(hinges.filter(h => h.a === v || h.b === v).length, d, `degree of ${v}`);
  }
  return mech;
}

const lengths = (m: Mechanism) => m.loops.map(l => l.length).sort((x, y) => x - y);

test('degree-4 vertex gives one counterclockwise 4-hinge loop', () => {
  // 2×2 grid of unit squares around vertex 4.
  const positions = new Float64Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0, 1, 1, 0, 2, 1, 0, 0, 2, 0, 1, 2, 0, 2, 2, 0]);
  const quads = [[0, 1, 4, 3], [1, 2, 5, 4], [4, 5, 8, 7], [3, 4, 7, 6]];
  const mesh: FoldMesh = {
    positions,
    triangles: quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]),
    edges: [[0, 1, 'B'], [1, 2, 'B'], [2, 5, 'B'], [5, 8, 'B'], [8, 7, 'B'], [7, 6, 'B'], [6, 3, 'B'], [3, 0, 'B'],
      [1, 4, 'M'], [4, 5, 'V'], [4, 7, 'M'], [3, 4, 'V']],
  };
  const mech = checkMechanism(mesh);
  assert.deepEqual([...mech.degrees], [[4, 4]]);
  // Panels 0 → 1 → 2 → 3 counterclockwise around vertex 4.
  const walk = mech.loops[0].map(s => {
    const h = mech.hinges[Math.abs(s) - 1];
    return s > 0 ? h.left : h.right;
  });
  assert.deepEqual(walk, [0, 1, 2, 3]);
});

test('hole in the sheet adds a loop around it', () => {
  // Square ring of four trapezoids around a square hole; no interior vertex.
  const positions = new Float64Array([0, 0, 0, 3, 0, 0, 3, 3, 0, 0, 3, 0, 1, 1, 0, 2, 1, 0, 2, 2, 0, 1, 2, 0]);
  const quads = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
  const mesh: FoldMesh = {
    positions,
    triangles: quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]),
    edges: [[0, 1, 'B'], [1, 2, 'B'], [2, 3, 'B'], [3, 0, 'B'], [4, 5, 'B'], [5, 6, 'B'], [6, 7, 'B'], [7, 4, 'B'],
      [0, 4, 'V'], [1, 5, 'V'], [2, 6, 'V'], [3, 7, 'V']],
  };
  const mech = checkMechanism(mesh);
  assert.equal(mech.degrees.size, 0);
  assert.deepEqual(lengths(mech), [4]);
});

test('rejects folded meshes and panels no hinge reaches', () => {
  const positions = new Float64Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
  const rim: FoldMesh['edges'] = [[0, 1, 'B'], [1, 2, 'B'], [2, 3, 'B'], [0, 3, 'B']];
  const square: FoldMesh = { positions, triangles: [0, 1, 2, 0, 2, 3], edges: rim };
  assert.deepEqual(checkMechanism(square).loops, []);
  const lifted = positions.slice();
  lifted[2] = 0.1;
  assert.throws(() => buildMechanism({ ...square, positions: lifted }), /not flat/);
  // The diagonal is a cut: both triangles become separate panels with no hinge.
  assert.throws(() => buildMechanism({ ...square, edges: [...rim, [0, 2, 'B']] }), /join only 1 of 2 panels/);
});

// Thesis Table 3.6 (2 rows) and §3.1.3.2: m = 1 is the double-row pattern.
for (const [n, fraction, joints, sizes] of [
  [6, 1, 14, [4, 6, 6]], [5, 1, 12, [4, 4, 6]], [6, 0.5, 16, [4, 4, 4, 4, 4]],
] as const) {
  test(`barrel vault double row matches thesis loop counts, n=${n}, h/hMax=${fraction}`, async () => {
    const mech = checkMechanism(await barrelVault(n, 1, fraction));
    assert.equal(mech.panels.length, 2 * n);
    assert.equal(mech.hinges.length, joints);
    assert.deepEqual(lengths(mech), sizes);
    assert.deepEqual([...mech.degrees.values()].sort((x, y) => x - y), [...sizes]);
  });
}

for (const n of [5, 6]) for (const fraction of [1, 0.5]) {
  test(`barrel vault loops are vertex stars, n=${n}, m=3, h/hMax=${fraction}`, async () => {
    const mech = checkMechanism(await barrelVault(n, 3, fraction));
    assert.equal(mech.degrees.size, mech.loops.length);
  });
}

for (const n of [3, 4, 5]) {
  test(`pseudo-dome with its radial cut, n=${n}`, async () => {
    const { mesh } = createDome(await generatePattern(1, n), { r: 1, n });
    checkMechanism(mesh);
  });
}

for (const [r, n, m, a] of [[3, 3, 2, 2], [2, 4, 1, 0]]) {
  test(`double barrel vault, r=${r}, n=${n}, m=${m}, a=${a}`, async () => {
    const traces = await generateDoubleBarrelVaultPattern(r, n, m, 180, a);
    const { mesh } = createDoubleVault(traces, { r, n, m, omega: 180, a });
    checkMechanism(mesh);
  });
}

test('large pseudo-dome stays linear: every loop is a vertex star, n=20', async () => {
  const { mesh } = createDome(await generatePattern(1, 20), { r: 1, n: 20 });
  const mech = buildMechanism(mesh);
  assert.equal(mech.loops.length, mech.hinges.length - mech.panels.length + 1);
  assert.equal(mech.degrees.size, mech.loops.length);
});
