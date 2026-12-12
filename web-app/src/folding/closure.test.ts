import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Hinge, Mechanism } from './mechanism';
import { CLOSURE_LIMITS, solveClosure } from './closure';

/**
 * Mechanism from CCW convex polygons: hinges on shared edges (left = first
 * panel found), loops = panel cycles around interior vertices.
 */
function mechanism(xy: number[][], polys: number[][], kind: (a: number, b: number) => 'M' | 'V'): Mechanism {
  const flat = Float64Array.from(xy.flatMap(([x, y]) => [x, y, 0]));
  const edgeId = new Map<string, number>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const owners = new Map<string, number[]>();
  const panels = polys.map((vs, p) => {
    const edges = vs.map((v, i) => {
      const w = vs[(i + 1) % vs.length], k = key(v, w);
      if (!edgeId.has(k)) edgeId.set(k, edgeId.size);
      owners.set(k, [...(owners.get(k) ?? []), p]);
      return edgeId.get(k)!;
    });
    return { vertices: vs, edges };
  });
  const hinges: Hinge[] = [];
  const hingeOf = new Map<string, number>();
  polys.forEach((vs, p) => vs.forEach((v, i) => {
    const w = vs[(i + 1) % vs.length], k = key(v, w), own = owners.get(k)!;
    if (own.length !== 2 || hingeOf.has(k)) return;
    hingeOf.set(k, hinges.length);
    hinges.push({ a: v, b: w, left: p, right: own[0] === p ? own[1] : own[0], kind: kind(v, w), edge: edgeId.get(k)! });
  }));
  const loops: number[][] = [];
  const degrees = new Map<number, number>();
  for (let v = 0; v < xy.length; v++) {
    const around = polys.map((vs, p) => [vs, p] as const).filter(([vs]) => vs.includes(v));
    const next = (vs: number[]) => vs[(vs.indexOf(v) + 1) % vs.length];
    if (!around.every(([vs]) => hingeOf.has(key(v, next(vs))))) continue; // boundary vertex
    const loop: number[] = [];
    let p = around[0][1];
    do {
      const h = hingeOf.get(key(v, next(polys[p])))!;
      loop.push(hinges[h].left === p ? h + 1 : -(h + 1));
      p = hinges[h].left === p ? hinges[h].right : hinges[h].left;
    } while (p !== around[0][1]);
    loops.push(loop);
    degrees.set(v, loop.length);
  }
  return { flat, panels, hinges, loops, degrees };
}

/** Miura sheet: 4×4 vertices, zigzag rows (offset 0.4 on odd columns), 3×3 parallelogram panels. */
function miura(scale = 1) {
  const id = (i: number, j: number) => j * 4 + i;
  const xy: number[][] = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) xy.push([i * scale, (j + (i % 2) * 0.4) * scale]);
  const polys: number[][] = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) polys.push([id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j + 1)]);
  const rowKind = (j: number) => (j % 2 ? 'V' : 'M');
  const flip = (k: 'M' | 'V') => (k === 'M' ? 'V' : 'M');
  const kind = (a: number, b: number): 'M' | 'V' => {
    const [ia, ja] = [a % 4, Math.floor(a / 4)], [ib, jb] = [b % 4, Math.floor(b / 4)];
    if (ja === jb) return rowKind(ja); // zigzag
    const i = ia, j = Math.min(ja, jb); // straight segment between rows j and j+1
    return i % 2 ? rowKind(j) : flip(rowKind(j));
  };
  const m = mechanism(xy, polys, kind);
  // Rough guess with Miura signs: valley < 0, mountain > 0.
  const isZigzag = (h: Hinge) => Math.floor(h.a / 4) === Math.floor(h.b / 4);
  const guess = Float64Array.from(m.hinges, (h) => (h.kind === 'V' ? -1 : 1) * (isZigzag(h) ? 1.0 : 0.6));
  const driver = m.hinges.findIndex(isZigzag);
  return { m, guess, driver };
}

// Independent check: place panels by a spanning tree of hinge rotations, then
// every hinge's two panels must agree (as rigid poses) up to its rotation.
function rot(p: number[], d: number[], t: number) {
  const n = Math.hypot(d[0], d[1], d[2]), [x, y, z] = d.map((v) => v / n);
  const c = Math.cos(t), s = Math.sin(t), C = 1 - c;
  const R = [
    [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
    [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
    [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
  ];
  return (q: number[]) => R.map((row, i) => p[i] + row[0] * (q[0] - p[0]) + row[1] * (q[1] - p[1]) + row[2] * (q[2] - p[2]));
}
function placementGap(m: Mechanism, angles: Float64Array, T: number): number {
  type Map3 = (q: number[]) => number[];
  const local = (h: Hinge): Map3 => {
    const f = m.flat, z = (h.kind === 'V' ? 1 : -1) * T / 2;
    return rot([f[3 * h.a], f[3 * h.a + 1], z], [f[3 * h.b] - f[3 * h.a], f[3 * h.b + 1] - f[3 * h.a + 1], 0], angles[m.hinges.indexOf(h)]);
  };
  const pose: (Map3 | undefined)[] = [(q) => q];
  const queue = [0];
  while (queue.length) {
    const p = queue.shift()!;
    for (const h of m.hinges) {
      const T_ = local(h);
      if (h.left === p && !pose[h.right]) { pose[h.right] = (q) => pose[p]!(T_(q)); queue.push(h.right); }
      if (h.right === p && !pose[h.left]) {
        const inv = rot([m.flat[3 * h.a], m.flat[3 * h.a + 1], (h.kind === 'V' ? 1 : -1) * T / 2],
          [m.flat[3 * h.b] - m.flat[3 * h.a], m.flat[3 * h.b + 1] - m.flat[3 * h.a + 1], 0], -angles[m.hinges.indexOf(h)]);
        pose[h.left] = (q) => pose[p]!(inv(q));
        queue.push(h.left);
      }
    }
  }
  let gap = 0;
  for (const h of m.hinges) {
    const T_ = local(h);
    for (const v of m.panels[h.right].vertices) {
      const q = [m.flat[3 * v], m.flat[3 * v + 1], 0];
      const a = pose[h.right]!(q), b = pose[h.left]!(T_(q));
      gap = Math.max(gap, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    }
  }
  return gap;
}

test('zero thickness Miura closes exactly near a rough target, driver held', () => {
  const { m, guess, driver } = miura();
  assert.equal(m.loops.length, 4);
  const res = solveClosure(m, guess, 0, driver)!;
  assert.ok(res.initialResidual > 1e-3);
  assert.ok(res.converged, `residual ${res.residual}`);
  assert.ok(res.residual < 1e-8);
  assert.equal(res.angles[driver], guess[driver]);
  assert.ok(placementGap(m, res.angles, 0) < 1e-7, 'panels assemble consistently');
  // Fold signs preserved (valley negative, mountain positive).
  m.hinges.forEach((h, i) => assert.equal(Math.sign(res.angles[i]), h.kind === 'V' ? -1 : 1));
});

test('exact target is returned unchanged', () => {
  const { m, guess, driver } = miura();
  const exact = solveClosure(m, guess, 0, driver)!.angles;
  const again = solveClosure(m, exact, 0, driver)!;
  assert.ok(again.converged);
  assert.deepEqual(Array.from(again.angles), Array.from(exact));
});

test('thick Miura: shifted axes break zero-thickness closure; solver reduces it', () => {
  const { m, guess, driver } = miura();
  const ideal = solveClosure(m, guess, 0, driver)!.angles;
  const T = 0.05;
  const res = solveClosure(m, ideal, T, driver)!;
  assert.ok(res.initialResidual > 1e-4, `initial ${res.initialResidual}`);
  assert.ok(res.residual < res.initialResidual);
  assert.equal(res.angles[driver], ideal[driver]);
  // Stays near the ideal pose.
  for (let i = 0; i < ideal.length; i++) assert.ok(Math.abs(res.angles[i] - ideal[i]) < 0.3);
  if (res.converged) assert.ok(placementGap(m, res.angles, T) < 1e-6);
});

test('residual is in metres: scales linearly with the model', () => {
  const a = miura(1), b = miura(10);
  const ideal = solveClosure(a.m, a.guess, 0, a.driver)!.angles;
  const ra = solveClosure(a.m, ideal, 0.05, a.driver)!;
  const rb = solveClosure(b.m, ideal, 0.5, b.driver)!;
  assert.ok(Math.abs(rb.initialResidual / ra.initialResidual - 10) < 1e-6);
  assert.ok(Math.abs(rb.residual / ra.residual - 10) < 0.05 * 10);
});

test('thick straight valley line folds exactly; collinear hinges share the signed angle', () => {
  // 2×2 squares around centre vertex 4: horizontal line valley, vertical line M/V.
  const xy = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]];
  const polys = [[0, 1, 4, 3], [1, 2, 5, 4], [3, 4, 7, 6], [4, 5, 8, 7]];
  const m = mechanism(xy, polys, (a, b) => (Math.floor(a / 3) === Math.floor(b / 3) ? 'V' : a + b === 5 ? 'M' : 'V'));
  const horizontal = m.hinges.map((h, i) => [h, i] as const).filter(([h]) => Math.floor(h.a / 3) === Math.floor(h.b / 3)).map(([, i]) => i);
  assert.equal(horizontal.length, 2);
  const target = new Float64Array(m.hinges.length);
  for (const i of horizontal) target[i] = -0.7;
  const T = 0.1;
  const exact = solveClosure(m, target, T, horizontal[0])!;
  assert.ok(exact.initialResidual < 1e-12 && exact.converged);

  target[horizontal[1]] = -0.6; // perturbed; driver at -0.7 pulls it back
  const res = solveClosure(m, target, T, horizontal[0])!;
  assert.ok(res.converged, `residual ${res.residual}`);
  assert.ok(Math.abs(res.angles[horizontal[1]] + 0.7) < 1e-7);
  assert.ok(placementGap(m, res.angles, T) < 1e-7);
});

test('guards and validation', () => {
  const { m, guess, driver } = miura();
  assert.throws(() => solveClosure(m, guess.subarray(1), 0, driver));
  assert.throws(() => solveClosure(m, guess, 0, -1));
  assert.throws(() => solveClosure(m, guess, -1, driver));
  assert.throws(() => solveClosure({ ...m, loops: [[1, 2]] }, guess, 0, driver), /breaks|close/);
  const long = Array.from({ length: CLOSURE_LIMITS.maxLoopLength + 1 }, () => 1);
  assert.equal(solveClosure({ ...m, loops: [long] }, guess, 0, driver), null);
  const none = solveClosure({ ...m, loops: [] }, guess, 0, driver)!;
  assert.ok(none.converged && none.residual === 0);
});
