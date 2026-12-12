import test from 'node:test';
import assert from 'node:assert/strict';
import { requiredGap, hingeCheck } from './clearance';
import type { FoldMesh } from './model';

test('square edges, symmetric chamfer, full fold and zero thickness', () => {
  for (const sign of [1, -1]) {
    assert.ok(Math.abs(requiredGap(sign * Math.PI / 2, 10, 0) - 10) < 1e-10);
    assert.ok(requiredGap(sign * Math.PI / 2, 10, 5) < 1e-10);
    assert.equal(requiredGap(sign * Math.PI, 10, 5), Infinity);
    assert.equal(requiredGap(sign * Math.PI, 0, 0), 0);
  }
});

test('hinge alerts follow a moving panel and ignore boundaries', () => {
  const mesh: FoldMesh = {
    positions: new Float64Array([0,0,0, 1,0,0, 0,1,0, 0,0,1]),
    edges: [[0,1,'V'], [1,2,'B'], [2,0,'B'], [0,3,'B'], [3,1,'B']],
    triangles: [0,1,2, 1,0,3],
  };
  const check = hingeCheck(mesh);
  const result = check(10, 9, 0);
  assert.equal(result.total, 1);
  assert.deepEqual([...result.blocked], [1,0,0,0,0]);
  assert.equal(check(10, 10, 0).count, 0);
  assert.equal(check(10, 0, 5).count, 0);
  mesh.positions.set([0,-1,0], 9);
  assert.equal(check(10, 0, 0).count, 0);
});
