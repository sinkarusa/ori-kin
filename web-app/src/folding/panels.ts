/**
 * Rigid panels of a FoldMesh: triangles joined across their non-physical
 * edges (triangulation diagonals, i.e. triangle edges absent from mesh.edges).
 */
import type { FoldMesh } from './model';

/**
 * Convex counterclockwise loop. edges[i] indexes mesh.edges and joins
 * vertices[i] → vertices[(i + 1) % vertices.length]. Collinear vertices from
 * split creases are kept, so every side is an actual crease or boundary.
 */
export interface Panel {
  vertices: number[];
  edges: number[];
}

const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);

export function buildPanels(mesh: FoldMesh): Panel[] {
  const { positions, triangles, edges } = mesh;
  const nT = triangles.length / 3;
  const edgeId = new Map<string, number>();
  edges.forEach(([a, b], i) => edgeId.set(key(a, b), i));

  // Union triangles across shared non-physical edges.
  const parent = Array.from({ length: nT }, (_, t) => t);
  const find = (t: number): number => {
    while (parent[t] !== t) t = parent[t] = parent[parent[t]];
    return t;
  };
  const diagonal = new Map<string, number>();
  for (let t = 0; t < nT; t++) {
    for (let k = 0; k < 3; k++) {
      const a = triangles[3 * t + k], b = triangles[3 * t + (k + 1) % 3];
      const id = key(a, b);
      if (edgeId.has(id)) continue;
      const other = diagonal.get(id);
      if (other === undefined) { diagonal.set(id, t); continue; }
      if (other < 0) throw new Error(`diagonal ${id} is shared by more than two triangles`);
      parent[find(t)] = find(other);
      diagonal.set(id, -1);
    }
  }
  for (const [id, t] of diagonal) if (t >= 0) throw new Error(`diagonal ${id} borders only one triangle`);

  // Boundary half-edges of each group, keyed by origin vertex.
  const groups = new Map<number, Map<number, [to: number, edge: number]>>();
  for (let t = 0; t < nT; t++) {
    const root = find(t);
    let out = groups.get(root);
    if (!out) groups.set(root, (out = new Map()));
    for (let k = 0; k < 3; k++) {
      const a = triangles[3 * t + k], b = triangles[3 * t + (k + 1) % 3];
      const e = edgeId.get(key(a, b));
      if (e === undefined) continue;
      if (out.has(a)) throw new Error(`panel boundary is not simple at vertex ${a}`);
      out.set(a, [b, e]);
    }
  }

  const x = (v: number) => positions[3 * v], y = (v: number) => positions[3 * v + 1];
  const panels: Panel[] = [];
  for (const out of groups.values()) {
    const start = Math.min(...out.keys());
    const vertices: number[] = [];
    const ids: number[] = [];
    let v = start;
    do {
      const step = out.get(v);
      if (!step || vertices.length >= out.size) throw new Error(`panel boundary is not a closed loop at vertex ${v}`);
      vertices.push(v);
      ids.push(step[1]);
      v = step[0];
    } while (v !== start);
    if (vertices.length !== out.size) throw new Error(`panel at vertex ${start} has a hole`);

    // Convex CCW check, tolerant of collinear split vertices.
    let area = 0, extent = 0;
    for (const p of vertices) extent = Math.max(extent, Math.abs(x(p) - x(start)), Math.abs(y(p) - y(start)));
    const L = vertices.length;
    for (let i = 0; i < L; i++) {
      const a = vertices[i], b = vertices[(i + 1) % L], c = vertices[(i + 2) % L];
      area += x(a) * y(b) - x(b) * y(a);
      const turn = (x(b) - x(a)) * (y(c) - y(b)) - (y(b) - y(a)) * (x(c) - x(b));
      if (turn < -1e-9 * extent * extent) throw new Error(`panel at vertex ${start} is not convex`);
    }
    if (!(area > 0)) throw new Error(`panel at vertex ${start} is not counterclockwise`);
    panels.push({ vertices, edges: ids });
  }
  return panels;
}
