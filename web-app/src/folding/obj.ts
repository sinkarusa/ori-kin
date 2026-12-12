/**
 * Wavefront OBJ serialization of a FoldMesh in its current (posed) state.
 *
 * The sheet is zero-thickness: one face per triangle (or per rigid panel),
 * no normals or texture coordinates. Vertices are written verbatim, in mesh
 * order, so OBJ index i + 1 is mesh vertex i. Coincident vertices are never
 * merged; cut lips (e.g. the dome's main cut) stay disconnected. Coordinates
 * are model units (metres) printed as shortest round-trip decimals.
 */
import type { FoldMesh } from './model';
import { buildPanels } from './panels';

export interface ObjOptions {
  /**
   * 'triangles' (default): one `f` per mesh triangle, counterclockwise as in
   * the flat sheet. 'panels': one planar polygon per rigid panel (triangles
   * merged across triangulation diagonals; see buildPanels).
   */
  faces?: 'triangles' | 'panels';
  /** Object name for the `o` statement. Default 'ori-kin'. */
  name?: string;
}

function coordinate(v: number): string {
  if (!Number.isFinite(v)) throw new Error(`cannot export non-finite coordinate ${v}`);
  return v === 0 ? '0' : String(v); // also normalizes -0
}

export function toObj(mesh: FoldMesh, options: ObjOptions = {}): string {
  const { positions, triangles } = mesh;
  const faces = options.faces ?? 'triangles';
  const name = (options.name ?? 'ori-kin').replace(/\s+/g, '_') || 'ori-kin';
  if (positions.length % 3 !== 0) throw new Error('positions length is not a multiple of 3');
  if (triangles.length % 3 !== 0) throw new Error('triangles length is not a multiple of 3');
  const nV = positions.length / 3;

  const loops: number[][] = [];
  if (faces === 'panels') {
    for (const panel of buildPanels(mesh)) loops.push(panel.vertices);
  } else {
    for (let t = 0; t < triangles.length; t += 3) loops.push(triangles.slice(t, t + 3));
  }

  const lines = [
    '# ORI-KIN folded sheet (zero thickness)',
    '# units: metres',
    `# vertices ${nV}, faces ${loops.length} (${faces})`,
    `o ${name}`,
  ];
  for (let i = 0; i < nV; i++) {
    lines.push(`v ${coordinate(positions[3 * i])} ${coordinate(positions[3 * i + 1])} ${coordinate(positions[3 * i + 2])}`);
  }
  for (const loop of loops) {
    for (const v of loop) {
      if (!Number.isInteger(v) || v < 0 || v >= nV) throw new Error(`face references missing vertex ${v}`);
    }
    lines.push(`f ${loop.map(v => v + 1).join(' ')}`);
  }
  return lines.join('\n') + '\n';
}
