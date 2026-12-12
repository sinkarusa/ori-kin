// From web-app: npx tsx scripts/mechanism-study.ts
import { generateBarrelVaultPattern } from '../src/utils/barrel_vault';
import { generateDoubleBarrelVaultPattern } from '../src/utils/double_barrel_vault';
import { generatePattern } from '../src/utils/pattern_generator';
import { createDome } from '../src/folding/dome';
import { createDoubleVault } from '../src/folding/doubleVault';
import { buildMesh } from '../src/folding/mesh';
import { createAnalyticalSolver } from '../src/folding/analytical';
import { buildMechanism } from '../src/folding/mechanism';
import { poseModel } from '../src/folding/pose';
import { solveClosure } from '../src/folding/closure';
import { mobility } from '../src/folding/mobility';
import type { FoldMesh, FoldSolver } from '../src/folding/model';

function study(pattern: string, { mesh, solver }: { mesh: FoldMesh; solver: FoldSolver }) {
  const model = buildMechanism(mesh);
  const pose = poseModel(model);
  const thickness = 0.01;
  const flat = mobility(model,model.flat,thickness);
  for (const t of [0.35,0.65,0.95]) {
    solver.setProgress(t);
    const angles = pose.readAngles(mesh.positions);
    const ideal = mobility(model, mesh.positions, 0);
    const gap = pose.place(mesh.positions, angles, thickness);
    const result = solveClosure(model, angles, thickness, 0);
    if (!result) throw new Error('Study exceeded solver limits');
    const after = pose.place(mesh.positions, result.angles, thickness);
    console.log([pattern,t,ideal?.dof,flat?.dof,(1000*gap).toFixed(4),(1000*after).toFixed(4),
      (1000*result.initialResidual).toFixed(4),(1000*result.residual).toFixed(4),result.converged].join(','));
  }
}

async function main() {
  globalThis.fetch = async () => Response.json({});
  console.log('pattern,progress,idealDOF,shiftedFlatDOF,treeBeforeMM,treeAfterMM,loopBeforeMM,loopAfterMM,converged');
  const s = 4*Math.sin(Math.PI/12);
  for (const h of [s*Math.tan(Math.PI/12)/2,0.104]) {
    const mesh = buildMesh(await generateBarrelVaultPattern(2,6,1,180,h));
    study(`single h=${h}`, {mesh,solver:createAnalyticalSolver(mesh,{s,h,n:6,alpha:15})});
  }
  const traces = await generateDoubleBarrelVaultPattern(3,3,1,180,3);
  study('double',createDoubleVault(traces,{r:3,n:3,m:1,omega:180,a:3}));
  study('dome',createDome(await generatePattern(5,4),{r:5,n:4}));
}

main();
