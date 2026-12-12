import { Matrix4, Vector3 } from 'three';
import type { Mechanism } from './mechanism';

function frame(x: Float64Array, loop: number[]) {
  const p = new Vector3().fromArray(x, 3 * loop[0]);
  const u = new Vector3().fromArray(x, 3 * loop[1]).sub(p).normalize();
  const n = new Vector3().fromArray(x, 3 * loop[loop.length - 1]).sub(p);
  n.crossVectors(u, n).normalize();
  if (!n.lengthSq()) throw new Error('Panel has a degenerate reference corner.');
  return new Matrix4().makeBasis(u, new Vector3().crossVectors(n, u), n).setPosition(p);
}

// Use the ideal motion as a set of requested hinge angles only. Propagate
// independent panel frames along a tree, leaving other connections free to
// disagree. Welding corners here would conceal failed loop closure.
export function poseModel(model: Mechanism) {
  const { flat, panels, hinges } = model;
  const neighbours: number[][] = panels.map(() => []);
  hinges.forEach(({ left, right }, i) => {
    neighbours[left].push(i + 1);
    neighbours[right].push(-i - 1);
  });
  const order = [0], visited = new Set(order), tree: number[] = [];
  for (const p of order) {
    for (const id of neighbours[p]) {
      const hinge = hinges[Math.abs(id) - 1];
      const next = id > 0 ? hinge.right : hinge.left;
      if (visited.has(next)) continue;
      visited.add(next);
      tree.push(id);
      order.push(next);
    }
  }
  if (order.length !== panels.length) throw new Error('Expected a connected assembly.');
  const restInverse = frame(flat, panels[0].vertices).invert();
  const directions = hinges.map(({a,b}) => new Vector3().fromArray(flat,3*b).sub(new Vector3().fromArray(flat,3*a)).normalize());
  const transforms = panels.map(() => new Matrix4());
  const normals = panels.map(() => new Vector3());
  const axes = new Float64Array(hinges.length * 6);
  const opposite = axes.slice();
  const gaps = new Float64Array(hinges.length);
  const target = new Float64Array(hinges.length);
  const u = new Vector3(), v = new Vector3(), w = new Vector3();
  const rotation = new Matrix4();
  const split = new Float64Array(panels.reduce((n,p) => n + 3*p.vertices.length, 0));
  let offset = 0;
  const separate = panels.map(panel => ({ edges: panel.edges, vertices: panel.vertices.map(i => {
    u.fromArray(flat, 3*i).toArray(split, 3*offset);
    return offset++;
  }) }));

  function readAngles(x: Float64Array) {
    panels.forEach(({vertices},p) => {
      const n = normals[p].set(0,0,0);
      u.fromArray(x,3*vertices[0]);
      for (let j=2; j<vertices.length; j++) {
        v.fromArray(x,3*vertices[j-1]).sub(u);
        w.fromArray(x,3*vertices[j]).sub(u);
        n.add(v.cross(w));
      }
      n.normalize();
    });
    hinges.forEach(({a,b,left,right,kind},i) => {
      u.fromArray(x,3*b).sub(v.fromArray(x,3*a)).normalize();
      const l = normals[left], r = normals[right];
      const theta = Math.atan2(u.dot(w.crossVectors(l,r)),l.dot(r));
      target[i] = Math.abs(theta) > Math.PI - 1e-9 ? (kind === 'M' ? Math.PI : -Math.PI) : theta;
    });
    return target;
  }

  function place(x: Float64Array, angles: Float64Array, thickness: number) {
    transforms[0].copy(frame(x, panels[0].vertices)).multiply(restInverse);
    for (const id of tree) {
      const i = Math.abs(id)-1;
      const {a,kind,left,right} = hinges[i];
      u.fromArray(flat,3*a).setZ((kind === 'V' ? 1 : -1)*thickness/2);
      rotation.makeRotationAxis(directions[i], Math.sign(id)*angles[i]);
      rotation.setPosition(v.copy(u).applyMatrix4(rotation).negate().add(u));
      transforms[id > 0 ? right : left].multiplyMatrices(transforms[id > 0 ? left : right],rotation);
    }
    panels.forEach(({vertices},p) => vertices.forEach((i,j) => {
      u.fromArray(flat,3*i).applyMatrix4(transforms[p]).toArray(split, 3*separate[p].vertices[j]);
    }));
    let maxGap = 0;
    hinges.forEach(({a,b,kind,left,right},i) => {
      gaps[i] = 0;
      for (let k=0; k<2; k++) {
        const j = 6*i + 3*k;
        u.fromArray(flat,3*(k ? b : a)).setZ((kind === 'V' ? 1 : -1)*thickness/2);
        v.copy(u).applyMatrix4(transforms[left]).toArray(axes,j);
        w.copy(u).applyMatrix4(transforms[right]).toArray(opposite,j);
        gaps[i] = Math.max(gaps[i],v.distanceTo(w));
      }
      maxGap = Math.max(maxGap,gaps[i]);
    });
    return maxGap;
  }
  return { readAngles, place, axes, opposite, gaps, split, separate };
}
