// Run with `npx tsx scripts/hinge-clearance.ts` from web-app/.
// Local two-panel condition only. No vertex, hinge hardware or remote contacts.
import { generateBarrelVaultPattern } from '../src/utils/barrel_vault';
import { generateDoubleBarrelVaultPattern } from '../src/utils/double_barrel_vault';
import { generatePattern } from '../src/utils/pattern_generator';
import { createAnalyticalSolver } from '../src/folding/analytical';
import { buildMesh } from '../src/folding/mesh';
import { createDoubleVault } from '../src/folding/doubleVault';
import { createDome } from '../src/folding/dome';
import { dihedral } from '../src/folding/solver';
import type { FoldMesh, FoldSolver } from '../src/folding/model';

function measure(pattern: string, { mesh, solver }: { mesh: FoldMesh; solver: FoldSolver }) {
  const opposite = new Map<string, number>();
  for (let i = 0; i < mesh.triangles.length; i += 3) {
    const [a, b, c] = mesh.triangles.slice(i, i + 3);
    opposite.set(`${a}:${b}`, c).set(`${b}:${c}`, a).set(`${c}:${a}`, b);
  }
  for (const progress of [0.35, 0.5, 0.65, 0.9]) {
    solver.setProgress(progress);
    let peak = 0;
    for (const [a, b, kind] of mesh.edges) {
      if (kind === 'B') continue;
      const angle = dihedral(mesh.positions, opposite.get(`${a}:${b}`)!, opposite.get(`${b}:${a}`)!, a, b);
      if (angle === null || !Number.isFinite(angle)) throw new Error(`Invalid hinge ${a}:${b}`);
      peak = Math.max(peak, Math.abs(angle));
    }
    console.log([pattern, progress, peak * 180 / Math.PI, Math.tan(peak / 2)].join(','));
  }
}

async function main() {
  // Use the generator defaults without a browser config server.
  globalThis.fetch = async () => Response.json({});
  console.log('pattern,progress,peak_rotation_deg,minimum_gap_over_thickness');
  const s = 4 * Math.sin(Math.PI / 12);
  for (const h of [s * Math.tan(Math.PI / 12) / 2, 0.104]) {
    const mesh = buildMesh(await generateBarrelVaultPattern(2, 6, 1, 180, h));
    measure(`single h=${h}`, { mesh, solver: createAnalyticalSolver(mesh, { s, h, n: 6, alpha: 15 }) });
  }
  const traces = await generateDoubleBarrelVaultPattern(2, 6, 1, 180, 1);
  measure('double', createDoubleVault(traces, { r: 2, n: 6, m: 1, omega: 180, a: 1 }));
  measure('dome', createDome(await generatePattern(5, 5), { r: 5, n: 5 }));
}

main();
