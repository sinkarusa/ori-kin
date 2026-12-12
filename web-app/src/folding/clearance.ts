import type { FoldMesh } from './model';
import { dihedral } from './solver';

// Total gap at the mid-plane. A bevel removes an additional b at each
// outside corner. θ is relative rotation from flat, not the slider value.
export function requiredGap(theta: number, thickness: number, bevel: number): number {
  if (thickness === 0) return 0;
  if (Math.abs(theta) >= Math.PI - 1e-10) return Infinity;
  return Math.max(0, thickness * Math.tan(Math.abs(theta) / 2) - 2 * bevel);
}

export function hingeCheck(mesh: FoldMesh) {
  const opposite = new Map<string, number>();
  const { triangles, positions } = mesh;
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.slice(i, i + 3);
    opposite.set(`${a}:${b}`, c).set(`${b}:${c}`, a).set(`${c}:${a}`, b);
  }
  const hinges = mesh.edges.flatMap(([a, b, kind], index) => {
    if (kind === 'B') return [];
    const c = opposite.get(`${a}:${b}`), d = opposite.get(`${b}:${a}`);
    if (c === undefined || d === undefined) throw new Error('Incomplete hinge');
    return [{ a, b, c, d, index }];
  });
  const blocked = new Uint8Array(mesh.edges.length);
  return (thickness: number, gap: number, bevel: number) => {
    let peak = 0, count = 0;
    for (const { a, b, c, d, index } of hinges) {
      const angle = dihedral(positions, c, d, a, b);
      if (angle === null || !Number.isFinite(angle)) throw new Error('Cannot measure degenerate hinge');
      peak = Math.max(peak, Math.abs(angle));
      blocked[index] = requiredGap(angle, thickness, bevel) > gap + 1e-7 ? 1 : 0;
      count += blocked[index];
    }
    return { peak, count, total: hinges.length, blocked, minimum: requiredGap(peak, thickness, bevel) };
  };
}
