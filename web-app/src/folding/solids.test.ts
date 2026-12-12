import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { generateBarrelVaultPattern } from '../utils/barrel_vault';
import { calculateFoldingAngle, calculateHeight, calculateSegmentLength } from '../utils/calculations';
import { generateDoubleBarrelVaultPattern } from '../utils/double_barrel_vault';
import { generatePattern } from '../utils/pattern_generator';
import { createAnalyticalSolver } from './analytical';
import { createDome } from './dome';
import { createDoubleVault } from './doubleVault';
import { buildMesh } from './mesh';
import type { FoldMesh, FoldSolver } from './model';
import { buildPanels } from './panels';
import { createSolids } from './solids';

// The browser normally fetches this configuration; use the matching defaults in Node.
const originalFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = originalFetch; });

type Solids = ReturnType<typeof createSolids>;

const positionsOf = (s: Solids) =>
  ((s.object as THREE.Mesh).geometry.getAttribute('position').array as Float32Array);
const colorsOf = (s: Solids) =>
  ((s.object as THREE.Mesh).geometry.getAttribute('color').array as Float32Array);

/** Signed volume by the divergence theorem (positive for outward-facing closed solids). */
function volume(p: Float32Array): number {
  let v = 0;
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.subarray(i, i + 9);
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v / 6;
}

/** Every directed triangle edge is matched by its reverse: closed, consistently oriented, no T-junctions. */
function assertClosed(p: Float32Array, quantum: number) {
  const key = (i: number) => `${Math.round(p[i] / quantum)},${Math.round(p[i + 1] / quantum)},${Math.round(p[i + 2] / quantum)}`;
  const count = new Map<string, number>();
  for (let t = 0; t < p.length; t += 9) {
    for (let k = 0; k < 3; k++) {
      const a = key(t + 3 * k), b = key(t + 3 * ((k + 1) % 3));
      count.set(`${a}|${b}`, (count.get(`${a}|${b}`) ?? 0) + 1);
    }
  }
  for (const [e, n] of count) {
    const [a, b] = e.split('|');
    assert.equal(count.get(`${b}|${a}`), n, `unmatched edge ${e}`);
  }
}

function range(p: Float32Array, axis: number) {
  let lo = Infinity, hi = -Infinity;
  for (let i = axis; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); }
  return [lo, hi];
}

/** Two unit squares joined by a valley along x = 1. */
function twoSquares(): FoldMesh {
  return {
    positions: new Float64Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 2, 1, 0, 1, 1, 0, 0, 1, 0]),
    triangles: [0, 1, 4, 0, 4, 5, 1, 2, 3, 1, 3, 4],
    edges: [[0, 1, 'B'], [0, 5, 'B'], [1, 2, 'B'], [1, 4, 'V'], [2, 3, 'B'], [3, 4, 'B'], [4, 5, 'B']],
  };
}

/** Rotate points with x > 1 about the crease line x = 1 (y axis direction) by `angle`. */
function foldRight(src: ArrayLike<number>, out: { [i: number]: number }, angle: number, pivotX = 1) {
  const c = Math.cos(angle), s = Math.sin(angle);
  for (let i = 0; i < src.length; i += 3) {
    const x = src[i] - pivotX, z = src[i + 2];
    if (src[i] > pivotX + 1e-12) { out[i] = pivotX + c * x - s * z; out[i + 2] = s * x + c * z; }
    else { out[i] = src[i]; out[i + 2] = z; }
    out[i + 1] = src[i + 1];
  }
}

test('gap and double-V bevel are offsets of the crease edge only', () => {
  const mesh = twoSquares();
  const solids = createSolids(mesh, buildPanels(mesh));
  const t = 0.02, g = 0.01, b = 0.004;
  assert.equal(solids.configure(t, g, b), 0);
  const p = positionsOf(solids);
  const near = (got: number[], want: number[]) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-6));
  near(range(p, 0), [0, 2]);
  near(range(p, 1), [0, 1]);
  near(range(p, 2), [-t / 2, t / 2]);
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], z = p[i + 2];
    const setback = Math.abs(x - 1);
    // Midplane sits exactly g/2 from the crease; the outer faces g/2 + b.
    assert.ok(setback >= g / 2 - 1e-6, `vertex in the gap at x=${x}`);
    if (Math.abs(setback - g / 2) < 1e-6) assert.ok(Math.abs(z) < 1e-6, 'midplane ridge only at z = 0');
    if (Math.abs(Math.abs(z) - t / 2) < 1e-6 && setback < 0.5) assert.ok(Math.abs(setback - g / 2 - b) < 1e-6);
  }
  assertClosed(p, 1e-6);
  // Each panel loses g/2 of width at the midplane and a V of depth b over t.
  const expected = 2 * (t * (1 - g / 2) - b * t / 2);
  assert.ok(Math.abs(volume(p) - expected) < 1e-8, `${volume(p)} vs ${expected}`);
});

test('no bevel gives straight walls, zero gap closes the seam', () => {
  const mesh = twoSquares();
  const solids = createSolids(mesh, buildPanels(mesh));
  solids.configure(0.01, 0, 0);
  const p = positionsOf(solids);
  assert.ok(Math.abs(volume(p) - 0.02) < 1e-9);
  // Two panels × (2 top + 2 bottom + 4 walls × 2) triangles.
  assert.equal(p.length / 9, 2 * 12);
});

test('colours: ivory top, darker walls, blue underside', () => {
  const mesh = twoSquares();
  const solids = createSolids(mesh, buildPanels(mesh));
  solids.configure(0.02, 0.01, 0.003);
  const p = positionsOf(solids), c = colorsOf(solids);
  const seen = { top: new Set<string>(), bottom: new Set<string>(), wall: new Set<string>() };
  for (let t = 0; t < p.length; t += 9) {
    const zs = [p[t + 2], p[t + 5], p[t + 8]];
    const kind = zs.every(z => z > 0.0099) ? 'top' : zs.every(z => z < -0.0099) ? 'bottom' : 'wall';
    seen[kind].add([c[t], c[t + 1], c[t + 2]].map(v => v.toFixed(4)).join());
  }
  for (const s of Object.values(seen)) assert.equal(s.size, 1);
  const [top, bottom, wall] = [seen.top, seen.bottom, seen.wall].map(s => [...s][0].split(',').map(Number));
  const lum = (v: number[]) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  assert.ok(lum(wall) < 0.7 * lum(top), 'walls contrast with the paper');
  assert.ok(top[0] > top[2], 'paper is warm');
  assert.ok(bottom[2] > bottom[0], 'underside is blue');
});

test('update follows rigid panel motion; configure uses the cached flat rest', () => {
  const mesh = twoSquares();
  const solids = createSolids(mesh, buildPanels(mesh));
  const rest = mesh.positions.slice();
  solids.configure(0.02, 0.01, 0.003);
  const flat = positionsOf(solids).slice();
  const angle = 1.1;
  foldRight(rest, mesh.positions, angle);
  solids.update();
  const expected = new Float32Array(flat.length);
  foldRight(flat, expected, angle, 1);
  // Left panel vertices (x < 1) stay; right ones rotate about the crease.
  const check = () => {
    const p = positionsOf(solids);
    for (let i = 0; i < p.length; i++) assert.ok(Math.abs(p[i] - expected[i]) < 1e-5, `component ${i}`);
  };
  check();
  const v0 = volume(positionsOf(solids));
  assert.ok(Math.abs(v0 - volume(flat)) < 1e-8, 'rigid motion preserves volume');

  // Reconfigure while folded: geometry is still built from the flat rest.
  solids.configure(0.02, 0.01, 0.003);
  check();
  mesh.positions.set(rest);
  solids.update();
  assert.deepEqual(positionsOf(solids), flat);

  // Non-finite solver output keeps the last good frame.
  mesh.positions[3 * 2] = NaN;
  solids.update();
  assert.deepEqual(positionsOf(solids), flat);
  solids.dispose();
});

test('triangle and quad panels with an oblique crease', () => {
  // Square 2×1 cut by a mountain from (1,0) to (2,1): triangle + quad (two triangles).
  const mesh: FoldMesh = {
    positions: new Float64Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 2, 1, 0, 0, 1, 0]),
    triangles: [1, 2, 3, 0, 1, 3, 0, 3, 4],
    edges: [[0, 1, 'B'], [0, 4, 'B'], [1, 2, 'B'], [1, 3, 'M'], [2, 3, 'B'], [3, 4, 'B']],
  };
  const panels = buildPanels(mesh);
  assert.deepEqual(panels.map(p => p.vertices.length).sort(), [3, 4]);
  const solids = createSolids(mesh, panels);
  const t = 0.01, g = 0.04, d = g / 2;
  assert.equal(solids.configure(t, g, 0), 0);
  const p = positionsOf(solids);
  assertClosed(p, 1e-6);
  const r2 = Math.SQRT2;
  const expected = t * ((1 - d * r2) ** 2 / 2 + 1.5 - d * r2);
  assert.ok(Math.abs(volume(p) - expected) < 1e-8, `${volume(p)} vs ${expected}`);
  // Each face triangle is one fan triangle: 1 for the triangle, 2 for the quad.
  let top = 0;
  for (let i = 0; i < p.length; i += 9) if (p[i + 2] > 0 && p[i + 5] > 0 && p[i + 8] > 0) top++;
  assert.equal(top, 3);
});

test('consumed panels are excluded and counted', () => {
  // Three strips; the middle one is 0.1 wide between two creases.
  const xs = [0, 1, 1.1, 2.1];
  const pos: number[] = [];
  for (const x of xs) pos.push(x, 0, 0);
  for (const x of xs) pos.push(x, 1, 0);
  const mesh: FoldMesh = {
    positions: new Float64Array(pos),
    triangles: [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6],
    edges: [[0, 1, 'B'], [0, 4, 'B'], [1, 2, 'B'], [1, 5, 'M'], [2, 3, 'B'], [2, 6, 'V'], [3, 7, 'B'], [4, 5, 'B'], [5, 6, 'B'], [6, 7, 'B']],
  };
  const solids = createSolids(mesh, buildPanels(mesh));
  assert.equal(solids.configure(0.01, 0.02, 0), 0);
  const full = positionsOf(solids).length;
  assert.equal(solids.configure(0.01, 0.12, 0), 1, 'gap eats the strip');
  assert.equal(positionsOf(solids).length, (full / 3) * 2);
  assert.equal(solids.configure(0.01, 0.02, 0.05), 1, 'bevel eats the strip faces');
  assert.equal(solids.configure(0.01, 0.02, 0.03), 0);
  assert.ok(Array.from(positionsOf(solids)).every(Number.isFinite));
});

async function defaultMeshes(): Promise<[string, FoldMesh, FoldSolver][]> {
  // App defaults: barrel vault r 2, n 6, m 1, Ω 180; double vault a 1; dome r 5, n 5.
  const r = 2, n = 6, omega = 180;
  const s = calculateSegmentLength(r, omega / n);
  const alpha = calculateFoldingAngle(omega / n);
  const h = 0.9 * calculateHeight(s, alpha);
  const vault = buildMesh(await generateBarrelVaultPattern(r, n, 1, omega, h));
  const double = createDoubleVault(await generateDoubleBarrelVaultPattern(r, n, 1, omega, 1), { r, n, m: 1, omega, a: 1 });
  const dome = createDome(await generatePattern(5, 5), { r: 5, n: 5 });
  return [
    ['barrel vault', vault, createAnalyticalSolver(vault, { n, s, h, alpha })],
    ['double vault', double.mesh, double.solver],
    ['pseudo-dome', dome.mesh, dome.solver],
  ];
}

test('default meshes: closed solids that keep their volume while folding', async () => {
  for (const [name, mesh, solver] of await defaultMeshes()) {
    const panels = buildPanels(mesh);
    const solids = createSolids(mesh, panels);
    const t = 0.003, g = 0.002, b = 0.001;
    assert.equal(solids.configure(t, g, b), 0, name);
    const flat = positionsOf(solids).slice();
    assertClosed(flat, 1e-6);
    let area = 0;
    for (let i = 0; i < mesh.triangles.length; i += 3) {
      const [a, c, d] = mesh.triangles.slice(i, i + 3).map(v => 3 * v);
      const P = mesh.positions;
      area += ((P[c] - P[a]) * (P[d + 1] - P[a + 1]) - (P[c + 1] - P[a + 1]) * (P[d] - P[a])) / 2;
    }
    // Each crease loses g/2 + b/2 of cross-section on both sides (corners aside).
    let creases = 0;
    for (const [a, c, kind] of mesh.edges) {
      if (kind === 'B') continue;
      const P = mesh.positions;
      creases += Math.hypot(P[3 * a] - P[3 * c], P[3 * a + 1] - P[3 * c + 1]);
    }
    const v = volume(flat), estimate = t * (area - 2 * creases * (g / 2 + b / 2));
    assert.ok(Math.abs(v - estimate) < 0.01 * estimate, `${name}: volume ${v} vs ${estimate}`);
    // Flat state: faces are exactly ±z; no extra face triangles beyond a fan.
    let faces = 0, expectedFaces = 0;
    for (const panel of panels) expectedFaces += 2 * (panel.vertices.length - 2);
    for (let i = 0; i < flat.length; i += 9) {
      if ([2, 5, 8].every(k => Math.abs(flat[i + k] - flat[i + 2]) < 1e-9) && Math.abs(Math.abs(flat[i + 2]) - t / 2) < 1e-7) faces++;
    }
    assert.ok(faces <= expectedFaces + 2 * panels.length, `${name}: ${faces} face triangles`);

    for (const progress of [0.4, 0.9]) {
      solver.setProgress(progress);
      for (let k = 0; k < 20; k++) solver.step();
      solids.update();
      const p = positionsOf(solids);
      assert.ok(Array.from(p).every(Number.isFinite), name);
      assert.ok(Math.abs(volume(p) - v) < 1e-4 * v, `${name}: volume drift at ${progress}`);
    }
    const start = performance.now();
    for (let k = 0; k < 60; k++) solids.update();
    assert.ok(performance.now() - start < 1000, `${name}: update too slow`);
    solids.dispose();
  }
});
