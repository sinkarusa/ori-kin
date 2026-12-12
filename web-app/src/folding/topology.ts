/**
 * Kinematic topology of a flat FoldMesh: rigid panels as links, M/V creases
 * as revolute hinges, and an independent basis of closed hinge loops.
 *
 * Loops are directed cycles in the dual graph (panels joined by hinges),
 * written as signed one-based hinge ids: +k crosses hinges[k - 1] from its
 * left panel to its right panel, −k crosses it right → left.
 *
 * Every interior vertex (all incident edges are hinges and its panels close
 * around it) contributes its star: the panels around it counterclockwise,
 * viewed from +z, starting at the lowest panel index. On a disk-like sheet
 * these stars already form a basis of J − P + 1 loops. Cuts that leave the
 * sheet with holes (a cut ending inside the sheet, a hole in the paper) leave
 * loops around them that no star captures; those are completed with the
 * shortest dual cycles that raise the rank.
 */
import type { FoldMesh } from './model';
import type { Hinge, Mechanism } from './mechanism';
import { buildPanels } from './panels';

/** Corner of a panel at a vertex: the panel's sides entering and leaving it. */
interface Corner { panel: number; enter: number; leave: number }

export function buildMechanism(mesh: FoldMesh): Mechanism {
  const { positions, edges } = mesh;
  checkFlat(positions);
  const panels = buildPanels(mesh);

  // Hinges in mesh.edges order. left traverses a → b (panels are CCW loops).
  const forward = new Map<number, number>(), backward = new Map<number, number>();
  const corners = new Map<number, Corner[]>();
  panels.forEach(({ vertices, edges: ids }, panel) => {
    const L = vertices.length;
    for (let i = 0; i < L; i++) {
      const e = ids[i];
      (edges[e][0] === vertices[i] ? forward : backward).set(e, panel);
      const v = vertices[i];
      let list = corners.get(v);
      if (!list) corners.set(v, (list = []));
      list.push({ panel, enter: ids[(i + L - 1) % L], leave: e });
    }
  });
  const hinges: Hinge[] = [];
  const hingeOf = new Map<number, number>(); // edge id → hinge index
  edges.forEach(([a, b, kind], edge) => {
    if (kind === 'B') return;
    const left = forward.get(edge), right = backward.get(edge);
    if (left === undefined || right === undefined) throw new Error(`${kind} crease ${edge} does not separate two panels`);
    hingeOf.set(edge, hinges.length);
    hinges.push({ a, b, left, right, kind, edge });
  });

  const adjacency = panels.map((): [hinge: number, to: number][] => []);
  hinges.forEach(({ left, right }, h) => {
    adjacency[left].push([h + 1, right]);
    adjacency[right].push([-(h + 1), left]);
  });
  checkConnected(adjacency);

  // Star loops of interior vertices.
  const loops: number[][] = [];
  const degrees = new Map<number, number>();
  const sorted = [...corners.keys()].sort((x, y) => x - y);
  for (const v of sorted) {
    const star = vertexStar(corners.get(v)!, hingeOf, hinges);
    if (!star) continue;
    loops.push(star);
    degrees.set(v, star.length);
  }

  // Stars are distinct bounded faces of the planar dual, hence independent.
  // Only a sheet with holes needs more loops, and only then is rank tracked.
  const target = hinges.length - panels.length + 1;
  if (loops.length > target) throw new Error(`found ${loops.length} vertex stars, expected at most ${target}`);
  if (loops.length < target) completeBasis(loops, target, hinges, adjacency);

  return { flat: positions.slice(), panels, hinges, loops, degrees };
}

function checkFlat(p: Float64Array) {
  let extent = 0, depth = 0;
  for (let i = 0; i < p.length; i += 3) {
    extent = Math.max(extent, Math.abs(p[i]), Math.abs(p[i + 1]));
    depth = Math.max(depth, Math.abs(p[i + 2]));
  }
  if (depth > 1e-9 * Math.max(extent, 1e-300)) throw new Error('mesh is not flat');
}

function checkConnected(adjacency: [number, number][][]) {
  if (adjacency.length === 0) throw new Error('mesh has no panels');
  const seen = new Uint8Array(adjacency.length);
  const stack = [0];
  seen[0] = 1;
  let count = 1;
  while (stack.length) {
    for (const [, q] of adjacency[stack.pop()!]) if (!seen[q]) { seen[q] = 1; count++; stack.push(q); }
  }
  if (count !== adjacency.length) throw new Error(`hinges join only ${count} of ${adjacency.length} panels`);
}

/**
 * Counterclockwise dual cycle around a vertex, or null when the vertex touches
 * a boundary or cut. Crossing a panel's entering side moves counterclockwise.
 */
function vertexStar(list: Corner[], hingeOf: Map<number, number>, hinges: Hinge[]): number[] | null {
  const leaving = new Map<number, Corner>();
  for (const c of list) {
    if (!hingeOf.has(c.enter) || !hingeOf.has(c.leave)) return null;
    leaving.set(c.leave, c);
  }
  let start = list[0];
  for (const c of list) if (c.panel < start.panel) start = c;
  const loop: number[] = [];
  let c = start;
  do {
    const h = hingeOf.get(c.enter)!;
    loop.push(hinges[h].left === c.panel ? h + 1 : -(h + 1));
    const next = leaving.get(c.enter);
    if (!next) return null;
    c = next;
    if (loop.length > list.length) throw new Error('panels around a vertex do not close');
  } while (c !== start);
  if (loop.length !== list.length) throw new Error('panels meet at a vertex in more than one fan');
  return loop;
}

/**
 * Add the shortest dual cycles through each hinge until the basis is
 * complete. Costs O(J·(P + J)) for the searches; runs only for sheets with holes.
 */
function completeBasis(loops: number[][], target: number, hinges: Hinge[], adjacency: [number, number][][]) {
  const rank = new Rank();
  for (const loop of loops) {
    if (!rank.add(loop)) throw new Error(`vertex stars are dependent at loop ${loops.indexOf(loop)}`);
  }
  const candidates: number[][] = [];
  hinges.forEach(({ left, right }, h) => {
    const path = shortestPath(adjacency, right, left, h + 1);
    if (path) candidates.push([h + 1, ...path]);
  });
  candidates.sort((x, y) => x.length - y.length);
  for (const loop of candidates) {
    if (loops.length === target) break;
    if (rank.add(loop)) loops.push(loop);
  }
  if (loops.length !== target) throw new Error(`found ${loops.length} independent loops, expected ${target}`);
}

/** Signed hinge ids of a shortest dual path from → to that avoids one hinge. */
function shortestPath(adjacency: [number, number][][], from: number, to: number, avoid: number): number[] | null {
  const via = new Map<number, [hinge: number, prev: number]>([[from, [0, -1]]]);
  const queue = [from];
  for (let i = 0; i < queue.length && !via.has(to); i++) {
    for (const [h, q] of adjacency[queue[i]]) {
      if (Math.abs(h) === avoid || via.has(q)) continue;
      via.set(q, [h, queue[i]]);
      queue.push(q);
    }
  }
  if (!via.has(to)) return null;
  const path: number[] = [];
  for (let p = to; p !== from; p = via.get(p)![1]) path.push(via.get(p)![0]);
  return path.reverse();
}

/**
 * Incremental sparse row echelon form of loop vectors modulo a prime. Rows
 * that are independent mod p are independent over the rationals.
 */
class Rank {
  private static readonly p = 1_000_003;
  private readonly rows = new Map<number, Map<number, number>>(); // pivot column → row with 1 at pivot

  add(loop: number[]): boolean {
    const { p } = Rank;
    const v = new Map<number, number>();
    const axpy = (col: number, x: number) => {
      const y = ((v.get(col) ?? 0) + x) % p;
      if (y) v.set(col, y); else v.delete(col);
    };
    for (const s of loop) axpy(Math.abs(s) - 1, s > 0 ? 1 : p - 1);
    while (v.size) {
      let j = Infinity;
      for (const col of v.keys()) if (col < j) j = col;
      const f = v.get(j)!;
      const row = this.rows.get(j);
      if (!row) {
        const inv = modInverse(f, p);
        for (const [col, x] of v) v.set(col, (x * inv) % p);
        this.rows.set(j, v);
        return true;
      }
      for (const [col, x] of row) axpy(col, p - (f * x) % p);
    }
    return false;
  }
}

function modInverse(a: number, p: number): number {
  let [r0, r1, t0, t1] = [p, a, 0, 1];
  while (r1) {
    const q = Math.floor(r0 / r1);
    [r0, r1, t0, t1] = [r1, r0 - q * r1, t1, t0 - q * t1];
  }
  return ((t0 % p) + p) % p;
}
