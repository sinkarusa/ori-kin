import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FoldMesh } from './model';
import { createSolver, dihedral } from './solver';

type Edge = FoldMesh['edges'][number];

function grid(cols: number, rows: number, crease: (col: number) => 'M' | 'V'): FoldMesh {
  // (cols + 1) x (rows + 1) vertices; vertical lines x = 1..cols-1 are creases,
  // quads are split by a diagonal that is not listed (panel interior).
  const pos: number[] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) pos.push(c, r, 0);
  const id = (c: number, r: number) => r * (cols + 1) + c;
  const triangles: number[] = [];
  const edges: Edge[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      triangles.push(id(c, r), id(c + 1, r), id(c + 1, r + 1));
      triangles.push(id(c, r), id(c + 1, r + 1), id(c, r + 1));
    }
  }
  for (let r = 0; r < rows; r++) {
    edges.push([id(0, r), id(0, r + 1), 'B'], [id(cols, r), id(cols, r + 1), 'B']);
    for (let c = 1; c < cols; c++) edges.push([id(c, r), id(c, r + 1), crease(c)]);
  }
  for (let c = 0; c < cols; c++) {
    edges.push([id(c, 0), id(c + 1, 0), 'B'], [id(c, rows), id(c + 1, rows), 'B']);
  }
  return { positions: Float64Array.from(pos), triangles, edges };
}

function edgeLengths(mesh: FoldMesh): Map<string, number> {
  const out = new Map<string, number>();
  const p = mesh.positions;
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.triangles[t + k], b = mesh.triangles[t + ((k + 1) % 3)];
      out.set(`${Math.min(a, b)}-${Math.max(a, b)}`,
        Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]));
    }
  }
  return out;
}

function maxLengthError(mesh: FoldMesh, rest: Map<string, number>): number {
  let err = 0;
  for (const [k, l] of edgeLengths(mesh)) err = Math.max(err, Math.abs(l - rest.get(k)!) / rest.get(k)!);
  return err;
}

function run(solver: ReturnType<typeof createSolver>, steps: number) {
  for (let i = 0; i < steps; i++) solver.step();
}

test('dihedral gradient matches finite differences', () => {
  const x = Float64Array.from([0.3, 1.1, 0.2, 0.6, -0.9, 0.5, 0, 0, 0, 1.2, 0.1, -0.1]);
  const grad = new Float64Array(12);
  dihedral(x, 0, 1, 2, 3, grad);
  const h = 1e-6;
  for (let k = 0; k < 12; k++) {
    const xp = Float64Array.from(x); xp[k] += h;
    const xm = Float64Array.from(x); xm[k] -= h;
    const fd = (dihedral(xp, 0, 1, 2, 3)! - dihedral(xm, 0, 1, 2, 3)!) / (2 * h);
    assert.ok(Math.abs(fd - grad[k]) < 1e-5, `component ${k}: ${fd} vs ${grad[k]}`);
  }
});

test('flat mesh has zero dihedral and stays flat at progress 0', () => {
  const mesh = grid(3, 2, (c) => (c % 2 ? 'V' : 'M'));
  const flat = Float64Array.from(mesh.positions);
  const solver = createSolver(mesh);
  solver.setProgress(0);
  run(solver, 30);
  assert.deepEqual(Array.from(mesh.positions), Array.from(flat));
});

test('valley folds towards +z, mountain towards -z, reaching the target angle', () => {
  for (const type of ['V', 'M'] as const) {
    const mesh = grid(2, 1, () => type);
    const rest = edgeLengths(mesh);
    const solver = createSolver(mesh, { maxFoldAngle: Math.PI / 2, maxProgressRate: 1 });
    solver.setProgress(1);
    run(solver, 200);
    // Crease is vertex 1 -> 4; triangle (0,1,4) runs it CCW, opposite 0; other opposite 5.
    const theta = dihedral(mesh.positions, 0, 5, 1, 4)!;
    const sign = type === 'V' ? 1 : -1;
    assert.ok(Math.abs(theta - sign * Math.PI / 2) < 0.02, `${type}: theta ${theta}`);
    const p = mesh.positions;
    const zLift = (p[3 * 0 + 2] + p[3 * 2 + 2]) / 2 - (p[3 * 1 + 2] + p[3 * 4 + 2]) / 2;
    assert.ok(sign * zLift > 0.1, `${type}: outer vertices move ${zLift}`);
    assert.ok(maxLengthError(mesh, rest) < 1e-3);
    // Panel diagonals keep their quads planar.
    assert.ok(Math.abs(dihedral(p, 1, 3, 0, 4)!) < 1e-3);
    assert.ok(Math.abs(dihedral(p, 2, 4, 1, 5)!) < 1e-3);
  }
});

test('progress is rate-limited and setProgress(0) resets exactly', () => {
  const mesh = grid(2, 1, () => 'V');
  const flat = Float64Array.from(mesh.positions);
  const solver = createSolver(mesh, { maxFoldAngle: Math.PI / 2, maxProgressRate: 0.1 });
  solver.setProgress(1);
  solver.step();
  const early = dihedral(mesh.positions, 0, 5, 1, 4)!;
  assert.ok(early > 0 && early <= 0.1 * Math.PI / 2 + 1e-6, `early ${early}`);
  run(solver, 100);
  solver.setProgress(0);
  assert.deepEqual(Array.from(mesh.positions), Array.from(flat));
  solver.step();
  assert.deepEqual(Array.from(mesh.positions), Array.from(flat));
});

test('accordion folds and unfolds partially while preserving lengths', () => {
  const mesh = grid(8, 3, (c) => (c % 2 ? 'V' : 'M'));
  const rest = edgeLengths(mesh);
  const solver = createSolver(mesh, { maxFoldAngle: 0.9 * Math.PI });
  solver.setProgress(1);
  run(solver, 300);
  const id = (c: number, r: number) => r * 9 + c;
  for (let c = 1; c < 8; c++) {
    const theta = dihedral(mesh.positions, id(c - 1, 0), id(c + 1, 1), id(c, 0), id(c, 1))!;
    const want = (c % 2 ? 1 : -1) * 0.9 * Math.PI;
    assert.ok(Math.abs(theta - want) < 0.05, `crease ${c}: ${theta} vs ${want}`);
  }
  assert.ok(maxLengthError(mesh, rest) < 1e-3);
  solver.setProgress(0.5);
  run(solver, 300);
  const half = dihedral(mesh.positions, id(0, 0), id(2, 1), id(1, 0), id(1, 1))!;
  assert.ok(Math.abs(half - 0.45 * Math.PI) < 0.05, `half ${half}`);
});

test('large mesh stays finite and steps quickly', () => {
  const mesh = grid(40, 40, (c) => (c % 2 ? 'V' : 'M'));
  const rest = edgeLengths(mesh);
  const solver = createSolver(mesh);
  solver.setProgress(1);
  const start = performance.now();
  run(solver, 120);
  const perStep = (performance.now() - start) / 120;
  assert.ok(mesh.positions.every(Number.isFinite));
  assert.ok(maxLengthError(mesh, rest) < 1e-2, `length error ${maxLengthError(mesh, rest)}`);
  assert.ok(perStep < 50, `${perStep.toFixed(2)} ms per step`);
});
