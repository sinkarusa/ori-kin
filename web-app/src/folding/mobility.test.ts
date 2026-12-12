import assert from 'node:assert/strict';
import test from 'node:test';
import type { Hinge, Mechanism } from './mechanism';
import { mobility, mobilityFromAxes, numericRank } from './mobility';

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Single interior vertex 0 with spokes at the given angles (CCW, degrees).
 * Spoke k runs 0 → k+1; corner k+n+1 closes panel k = [0, k+1, corner, k+2].
 * Hinge k: left panel k, right panel k−1; the vertex loop crosses each
 * hinge right → left, so it is [−1, −2, …, −n].
 */
function vertexMechanism(angles: number[], kinds: ('M' | 'V')[]): Mechanism {
  const n = angles.length;
  const flat = new Float64Array(3 * (2 * n + 1));
  angles.forEach((deg, k) => {
    flat[3 * (k + 1)] = Math.cos(rad(deg));
    flat[3 * (k + 1) + 1] = Math.sin(rad(deg));
  });
  for (let k = 0; k < n; k++) {
    const s = 3 * (k + 1), t = 3 * (((k + 1) % n) + 1), c = 3 * (k + n + 1);
    flat[c] = flat[s] + flat[t];
    flat[c + 1] = flat[s + 1] + flat[t + 1];
  }
  const panels = angles.map((_, k) => ({ vertices: [0, k + 1, k + n + 1, ((k + 1) % n) + 1], edges: [] }));
  const hinges: Hinge[] = kinds.map((kind, k) => ({ a: 0, b: k + 1, left: k, right: (k + n - 1) % n, kind, edge: k }));
  return { flat, panels, hinges, loops: [hinges.map((_, k) => -(k + 1))], degrees: new Map([[0, n]]) };
}

/** Rotate the vertices with y < 0 about the x axis by theta. */
function foldAboutX(p: Float64Array, theta: number): Float64Array {
  const q = p.slice();
  for (let v = 0; v < q.length / 3; v++) {
    const y = q[3 * v + 1], z = q[3 * v + 2];
    if (y >= -1e-12) continue;
    q[3 * v + 1] = Math.cos(theta) * y - Math.sin(theta) * z;
    q[3 * v + 2] = Math.sin(theta) * y + Math.cos(theta) * z;
  }
  return q;
}

/** Axes through the origin with the given unit directions (xyz each). */
function concurrentAxes(dirs: number[][], at = [0, 0, 0]): Float64Array {
  const axes = new Float64Array(6 * dirs.length);
  dirs.forEach((d, h) => axes.set([...at, at[0] + d[0], at[1] + d[1], at[2] + d[2]], 6 * h));
  return axes;
}

const miura = [0, 70, 180, 250];

test('single hinge without loops has one free degree', () => {
  const model = vertexMechanism([0, 90, 180], ['M', 'V', 'M']);
  const open = { ...model, loops: [] };
  assert.deepEqual(mobility(open, open.flat, 0), { rank: 0, dof: 3 });
});

test('flat zero-thickness degree-4 vertex is singular (dof 2)', () => {
  const model = vertexMechanism(miura, ['M', 'M', 'M', 'V']);
  assert.deepEqual(mobility(model, model.flat, 0), { rank: 2, dof: 2 });
});

test('posed degree-4 vertex has dof 1 and ignores thickness', () => {
  const model = vertexMechanism([0, 90, 180, 270], ['M', 'V', 'M', 'M']);
  const posed = foldAboutX(model.flat, rad(40));
  assert.deepEqual(mobility(model, posed, 0), { rank: 3, dof: 1 });
  assert.deepEqual(mobility(model, posed, 0.1), { rank: 3, dof: 1 });
  // A fold of 1e-12 rad is numerically flat: back to the singular count.
  assert.deepEqual(mobility(model, foldAboutX(model.flat, 1e-12), 0), { rank: 2, dof: 2 });
});

test('flat shifted axes: 3M1V moves, 2M2V locks, collinear pairs are singular', () => {
  const t = 0.05;
  const a = vertexMechanism(miura, ['M', 'M', 'M', 'V']);
  assert.deepEqual(mobility(a, a.flat, t), { rank: 3, dof: 1 });
  const b = vertexMechanism(miura, ['M', 'M', 'V', 'V']);
  assert.deepEqual(mobility(b, b.flat, t), { rank: 4, dof: 0 });
  // Mountains at 0° and 180° are collinear: the mountain pair spans one screw.
  const c = vertexMechanism([0, 70, 180, 300], ['M', 'V', 'M', 'V']);
  assert.deepEqual(mobility(c, c.flat, t), { rank: 3, dof: 1 });
  const d = vertexMechanism([0, 70, 180, 300], ['M', 'V', 'M', 'M']);
  assert.deepEqual(mobility(d, d.flat, t), { rank: 3, dof: 1 });
  const e = vertexMechanism([0, 90, 180, 270], ['M', 'V', 'M', 'V']);
  assert.deepEqual(mobility(e, e.flat, t), { rank: 2, dof: 2 });
  const f = vertexMechanism([0, 70, 180, 250], ['M', 'V', 'M', 'M']);
  assert.deepEqual(mobility(f, f.flat, t), { rank: 3, dof: 1 });
});

test('shift follows the panel normal of a rigidly moved flat state', () => {
  const model = vertexMechanism(miura, ['M', 'M', 'V', 'V']);
  // Rotate the flat sheet 90° about y and translate: still flat, normal now ±x.
  const p = new Float64Array(model.flat.length);
  for (let v = 0; v < p.length / 3; v++) {
    const [x, y, z] = model.flat.subarray(3 * v, 3 * v + 3);
    p.set([z + 5, y - 2, -x + 3], 3 * v);
  }
  assert.deepEqual(mobility(model, p, 0.05), { rank: 4, dof: 0 });
  assert.deepEqual(mobility(model, p, 0), { rank: 2, dof: 2 });
});

test('mobilityFromAxes: concurrent spherical loop and near-singular directions', () => {
  const model = vertexMechanism(miura, ['M', 'M', 'M', 'V']);
  const general = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 1].map((x) => x / Math.sqrt(3))];
  assert.deepEqual(mobilityFromAxes(model, concurrentAxes(general, [3, -1, 2])), { rank: 3, dof: 1 });
  const tilt = (eps: number) => [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -Math.cos(eps), Math.sin(eps)]];
  assert.deepEqual(mobilityFromAxes(model, concurrentAxes(tilt(1e-4))), { rank: 3, dof: 1 });
  assert.deepEqual(mobilityFromAxes(model, concurrentAxes(tilt(1e-13))), { rank: 2, dof: 2 });
});

test('rank is invariant under scaling and rigid motion of the axes', () => {
  const model = vertexMechanism(miura, ['M', 'M', 'V', 'V']);
  const axes = new Float64Array(24);
  model.hinges.forEach(({ a, b, kind }, h) => {
    const z = kind === 'V' ? 0.025 : -0.025;
    axes.set([model.flat[3 * a], model.flat[3 * a + 1], z, model.flat[3 * b], model.flat[3 * b + 1], z], 6 * h);
  });
  const c = Math.cos(0.7), s = Math.sin(0.7);
  for (const scale of [1e-3, 1, 1e4]) {
    const moved = axes.map((_, i) => {
      const o = i - (i % 3), x = axes[o], y = axes[o + 1], z = axes[o + 2];
      const r = [c * x - s * z, y, s * x + c * z][i % 3];
      return scale * r + [100, -50, 7][i % 3] * scale;
    });
    assert.deepEqual(mobilityFromAxes(model, moved), { rank: 4, dof: 0 });
  }
});

test('two-vertex chain: flat singular dof 3, generic dof 1', () => {
  // Two vertices sharing hinge 0 (3 → 0 joint). Generic random axes give
  // full rank 6; planar concurrent axes per vertex give rank 2 + 2.
  const hinges: Hinge[] = Array.from({ length: 7 }, (_, k) => ({ a: 0, b: 1, left: 0, right: 0, kind: 'M', edge: k }));
  const model: Mechanism = {
    flat: new Float64Array(6), panels: [], hinges, degrees: new Map(),
    loops: [[1, 2, 3, 4], [-1, 5, 6, 7]],
  };
  const flat = new Float64Array(42);
  const dirs = [0, 70, 180, 250, 120, 210, 320];
  dirs.forEach((deg, h) => {
    const at = h === 0 || h > 3 ? [h === 0 ? 0 : 1, 0, 0] : [0, 0, 0];
    // Hinge 0 joins (0,0,0) and (1,0,0): it passes through both vertices.
    const d = h === 0 ? [1, 0, 0] : [Math.cos(rad(deg)), Math.sin(rad(deg)), 0];
    flat.set([...at, at[0] + d[0], at[1] + d[1], 0], 6 * h);
  });
  assert.deepEqual(mobilityFromAxes(model, flat), { rank: 4, dof: 3 });
  // Generic closed Miura-like cell: each vertex's hinges concurrent at their
  // own point (spherical loops, rank 3 each), hinge 0 through both points.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const P = [0.1, -0.2, 0.3], Q = [1.2, 0.4, -0.5];
  const generic = new Float64Array(42);
  generic.set([...P, ...Q], 0);
  for (let h = 1; h < 7; h++) {
    const at = h <= 3 ? P : Q;
    generic.set([...at, at[0] + rand(), at[1] + rand(), at[2] + rand()], 6 * h);
  }
  assert.deepEqual(mobilityFromAxes(model, generic), { rank: 6, dof: 1 });
  // Random (non-closing) lines are overconstrained: rank 7, dof 0.
  assert.deepEqual(mobilityFromAxes(model, generic.map(() => rand())), { rank: 7, dof: 0 });
});

test('returns null above the work cap and validates input', () => {
  const model = vertexMechanism(miura, ['M', 'M', 'M', 'V']);
  assert.equal(mobility(model, model.flat, 0, { maxWork: 10 }), null);
  assert.throws(() => mobilityFromAxes(model, new Float64Array(5)), RangeError);
  assert.throws(() => mobility(model, model.flat, -1), RangeError);
});

test('numericRank of known matrices', () => {
  // Column-major 3×3 of rank 2 (third column = first + second).
  assert.equal(numericRank(Float64Array.from([1, 2, 3, 4, 5, 6, 5, 7, 9]), 3, 3, 1e-10), 2);
  assert.equal(numericRank(Float64Array.from([1, 0, 0, 0, 1e-6, 0]), 3, 2, 1e-8), 2);
  assert.equal(numericRank(Float64Array.from([1, 0, 0, 0, 1e-10, 0]), 3, 2, 1e-8), 1);
  assert.equal(numericRank(new Float64Array(6), 3, 2, 1e-8), 0);
});

test('performance: a 480-hinge problem stays within the cap and is fast', () => {
  const H = 480, L = 160;
  let seed = 3;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const hinges: Hinge[] = Array.from({ length: H }, (_, k) => ({ a: 0, b: 1, left: 0, right: 0, kind: 'V', edge: k }));
  const loops = Array.from({ length: L }, (_, l) => [0, 1, 2, 3, 4, 5].map((j) => ((3 * l + j) % H) + 1));
  const model: Mechanism = { flat: new Float64Array(6), panels: [], hinges, loops, degrees: new Map() };
  const axes = new Float64Array(6 * H).map(() => rand());
  const t0 = performance.now();
  const result = mobilityFromAxes(model, axes);
  const ms = performance.now() - t0;
  assert.ok(result);
  assert.equal(result.rank + result.dof, H);
  assert.ok(ms < 5000, `took ${ms} ms`);
});
