import test from 'node:test';
import assert from 'node:assert/strict';
import { createDome } from './dome';
import { createDoubleVault } from './doubleVault';
import { buildMechanism } from './mechanism';
import { poseModel } from './pose';
import { generateDoubleBarrelVaultPattern } from '../utils/double_barrel_vault';
import { generatePattern } from '../utils/pattern_generator';

const saved = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = saved; });

for (const kind of ['double', 'dome']) test(`${kind}: rigid frames reproduce the ideal shape and reveal shifted-axis gaps`, async () => {
  const {mesh,solver} = kind === 'double'
    ? createDoubleVault(await generateDoubleBarrelVaultPattern(3,3,2,180,3), {r:3,n:3,m:2,omega:180,a:3})
    : createDome(await generatePattern(5,5),{r:5,n:5});
  const model = buildMechanism(mesh);
  const pose = poseModel(model);
  const x = mesh.positions;
  assert.ok(pose.place(x,pose.readAngles(x),0.02) < 1e-10);
  for (const t of [0.2,0.55,0.85,1]) {
    solver.setProgress(t);
    const angles = pose.readAngles(x);
    assert.ok(pose.place(x,angles,0) < 1e-9);
    model.panels.forEach(({vertices},p) => vertices.forEach((v,k) => {
      const i = pose.separate[p].vertices[k];
      for (let j=0;j<3;j++) assert.ok(Math.abs(pose.split[3*i+j]-x[3*v+j])<1e-9);
    }));
    if (t < 1) {
      angles.forEach((angle,i) => assert.equal(Math.sign(angle),model.hinges[i].kind === 'M' ? 1 : -1));
      const shift = pose.place(x,angles,0.01);
      assert.ok(shift > 1e-5);
      assert.ok(Math.abs(pose.place(x,angles,0.02)-2*shift)<1e-9);
    }
  }
});
