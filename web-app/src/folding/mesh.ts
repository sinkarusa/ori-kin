/**
 * Build a FoldMesh from the Barrel Vault generator's Plotly traces.
 *
 * Pipeline: classify traces by colour (M/V/B), merge coincident vertices,
 * drop zero-length segments, split segments at T-junctions and collinear
 * overlaps, merge duplicate edges, reject crossings, extract planar faces
 * with a half-edge walk, validate them and ear-clip each face.
 */
import type { ScatterTrace } from '../utils/pattern_generator';
import { barrelVaultDefaults } from '../utils/configLoader';
import type { FoldMesh } from './model';

type Assignment = 'M' | 'V' | 'B';

export interface BuildMeshOptions {
  /** Trace colours per assignment. Defaults to the Barrel Vault defaults. */
  colors?: { mountain?: string; valley?: string; boundary?: string };
  /** Merge/collinearity tolerance relative to the pattern extent. Default 1e-9. */
  tolerance?: number;
}

/** Thrown when the traces do not describe a valid, connected crease pattern. */
export class MeshBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MeshBuildError';
  }
}

interface Segment {
  a: number;
  b: number;
  kind: Assignment;
}

const normColor = (c: string): string => c.replace(/\s+/g, '').toLowerCase();

export function buildMesh(traces: ScatterTrace[], options: BuildMeshOptions = {}): FoldMesh {
  const colorMap = new Map<string, Assignment>();
  const c = options.colors ?? {};
  colorMap.set(normColor(c.valley ?? barrelVaultDefaults.colors.fold_color_2), 'V');
  colorMap.set(normColor(c.mountain ?? barrelVaultDefaults.colors.fold_color_1), 'M');
  colorMap.set(normColor(c.boundary ?? barrelVaultDefaults.colors.connecting_color), 'B');

  // 1. Raw segments.
  const raw: { x0: number; y0: number; x1: number; y1: number; kind: Assignment }[] = [];
  for (const t of traces) {
    if (t.mode && !t.mode.includes('lines')) continue;
    if (!t.x || !t.y || t.x.length !== t.y.length) throw new MeshBuildError('trace x/y length mismatch');
    const color = t.line?.color;
    const kind = color === undefined ? undefined : colorMap.get(normColor(color));
    if (!kind) throw new MeshBuildError(`unrecognised trace colour: ${String(color)}`);
    for (let i = 0; i + 1 < t.x.length; i++) {
      const s = { x0: t.x[i], y0: t.y[i], x1: t.x[i + 1], y1: t.y[i + 1], kind };
      if (![s.x0, s.y0, s.x1, s.y1].every(Number.isFinite)) throw new MeshBuildError('non-finite coordinate');
      raw.push(s);
    }
  }
  if (raw.length === 0) throw new MeshBuildError('no line segments');

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of raw) {
    minX = Math.min(minX, s.x0, s.x1); maxX = Math.max(maxX, s.x0, s.x1);
    minY = Math.min(minY, s.y0, s.y1); maxY = Math.max(maxY, s.y0, s.y1);
  }
  const scale = Math.max(maxX - minX, maxY - minY);
  if (!(scale > 0)) throw new MeshBuildError('pattern has zero extent');
  const tol = (options.tolerance ?? 1e-9) * scale;
  const areaEps = tol * scale;

  // 2. Merge coincident vertices (snap within tol).
  const xs: number[] = [];
  const ys: number[] = [];
  const snap = new Map<string, number[]>();
  const vertexAt = (x: number, y: number): number => {
    const ix = Math.floor(x / tol), iy = Math.floor(y / tol);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = snap.get(`${ix + dx},${iy + dy}`);
        if (!bucket) continue;
        for (const v of bucket) if (Math.hypot(xs[v] - x, ys[v] - y) <= tol) return v;
      }
    }
    const v = xs.length;
    xs.push(x); ys.push(y);
    const k = `${ix},${iy}`;
    const bucket = snap.get(k);
    if (bucket) bucket.push(v); else snap.set(k, [v]);
    return v;
  };
  const segs: Segment[] = [];
  for (const s of raw) {
    const a = vertexAt(s.x0, s.y0), b = vertexAt(s.x1, s.y1);
    if (a !== b) segs.push({ a, b, kind: s.kind }); // zero-length (e.g. h = h_max flats) dropped
  }
  if (segs.length === 0) throw new MeshBuildError('all segments are degenerate');

  // Uniform grid over vertices for the splitting pass.
  const nV = xs.length;
  const cell = Math.max(scale / Math.max(1, Math.ceil(Math.sqrt(nV))), tol * 4);
  const gi = (v: number) => Math.floor((v - minX) / cell);
  const gj = (v: number) => Math.floor((v - minY) / cell);
  const vgrid = new Map<string, number[]>();
  for (let v = 0; v < nV; v++) {
    const k = `${gi(xs[v])},${gj(ys[v])}`;
    const bucket = vgrid.get(k);
    if (bucket) bucket.push(v); else vgrid.set(k, [v]);
  }

  // 3. Split at vertices lying on segment interiors; merge duplicates.
  const priority: Record<Assignment, number> = { V: 0, M: 1, B: 2 };
  const edgeMap = new Map<string, Segment>();
  const addEdge = (a: number, b: number, kind: Assignment) => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const key = `${lo},${hi}`;
    const prev = edgeMap.get(key);
    if (!prev) { edgeMap.set(key, { a: lo, b: hi, kind }); return; }
    if (prev.kind === kind) return;
    if (prev.kind === 'B' || kind === 'B') {
      throw new MeshBuildError(`boundary overlaps a fold at (${xs[lo]}, ${ys[lo]})-(${xs[hi]}, ${ys[hi]})`);
    }
    // M/V overlap: the generator's even-n closing valley runs over the final
    // mountain flat; the mountain is the physical crease there.
    if (priority[kind] > priority[prev.kind]) prev.kind = kind;
  };
  for (const s of segs) {
    const ax = xs[s.a], ay = ys[s.a], bx = xs[s.b], by = ys[s.b];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const hits: [number, number][] = [];
    for (let i = gi(Math.min(ax, bx) - tol); i <= gi(Math.max(ax, bx) + tol); i++) {
      for (let j = gj(Math.min(ay, by) - tol); j <= gj(Math.max(ay, by) + tol); j++) {
        const bucket = vgrid.get(`${i},${j}`);
        if (!bucket) continue;
        for (const v of bucket) {
          if (v === s.a || v === s.b) continue;
          const px = xs[v] - ax, py = ys[v] - ay;
          const along = px * ux + py * uy;
          if (along <= tol || along >= len - tol) continue;
          if (Math.abs(px * uy - py * ux) <= tol) hits.push([along, v]);
        }
      }
    }
    hits.sort((p, q) => p[0] - q[0]);
    let prev = s.a;
    for (const [, v] of hits) { addEdge(prev, v, s.kind); prev = v; }
    addEdge(prev, s.b, s.kind);
  }
  const edges = [...edgeMap.values()];

  // 4. Reject proper crossings (T-junctions were split above).
  const egrid = new Map<string, number[]>();
  edges.forEach((e, idx) => {
    for (let i = gi(Math.min(xs[e.a], xs[e.b])); i <= gi(Math.max(xs[e.a], xs[e.b])); i++) {
      for (let j = gj(Math.min(ys[e.a], ys[e.b])); j <= gj(Math.max(ys[e.a], ys[e.b])); j++) {
        const k = `${i},${j}`;
        const bucket = egrid.get(k);
        if (bucket) bucket.push(idx); else egrid.set(k, [idx]);
      }
    }
  });
  const sideOf = (e: Segment, v: number) => {
    const dx = xs[e.b] - xs[e.a], dy = ys[e.b] - ys[e.a];
    return (dx * (ys[v] - ys[e.a]) - dy * (xs[v] - xs[e.a])) / Math.hypot(dx, dy);
  };
  const opposite = (p: number, q: number) => (p > tol && q < -tol) || (p < -tol && q > tol);
  const checked = new Set<string>();
  for (const bucket of egrid.values()) {
    for (let p = 0; p < bucket.length; p++) {
      for (let q = p + 1; q < bucket.length; q++) {
        const e = edges[bucket[p]], f = edges[bucket[q]];
        if (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) continue;
        const key = bucket[p] < bucket[q] ? `${bucket[p]},${bucket[q]}` : `${bucket[q]},${bucket[p]}`;
        if (checked.has(key)) continue;
        checked.add(key);
        if (opposite(sideOf(e, f.a), sideOf(e, f.b)) && opposite(sideOf(f, e.a), sideOf(f, e.b))) {
          throw new MeshBuildError(`crossing creases near (${xs[e.a]}, ${ys[e.a]})`);
        }
      }
    }
  }

  // 5. Half-edge face extraction. Half-edge 2i: a→b, 2i+1: b→a.
  const origin = (h: number) => (h & 1 ? edges[h >> 1].b : edges[h >> 1].a);
  const target = (h: number) => (h & 1 ? edges[h >> 1].a : edges[h >> 1].b);
  const out: number[][] = Array.from({ length: nV }, () => []);
  for (let h = 0; h < edges.length * 2; h++) out[origin(h)].push(h);
  const angle = (h: number) => Math.atan2(ys[target(h)] - ys[origin(h)], xs[target(h)] - xs[origin(h)]);
  const posInRing = new Int32Array(edges.length * 2);
  for (const ring of out) {
    ring.sort((p, q) => angle(p) - angle(q));
    ring.forEach((h, k) => { posInRing[h] = k; });
  }
  const next = (h: number) => {
    const ring = out[target(h)];
    const k = posInRing[h ^ 1];
    return ring[(k - 1 + ring.length) % ring.length];
  };
  const faceOf = new Int32Array(edges.length * 2).fill(-1);
  const faces: number[][] = [];
  const faceArea: number[] = [];
  for (let h0 = 0; h0 < edges.length * 2; h0++) {
    if (faceOf[h0] !== -1) continue;
    const verts: number[] = [];
    let h = h0;
    do {
      faceOf[h] = faces.length;
      verts.push(origin(h));
      h = next(h);
    } while (h !== h0);
    let area = 0;
    for (let k = 0; k < verts.length; k++) {
      const p = verts[k], q = verts[(k + 1) % verts.length];
      area += xs[p] * ys[q] - xs[q] * ys[p];
    }
    faces.push(verts);
    faceArea.push(area / 2);
  }

  // 6. Validate topology and assignments.
  for (let i = 0; i < edges.length; i++) {
    if (faceOf[2 * i] === faceOf[2 * i + 1]) {
      throw new MeshBuildError(`dangling or bridging crease at (${xs[edges[i].a]}, ${ys[edges[i].a]})`);
    }
  }
  const outer = faceArea.map((a, f) => (a < 0 ? f : -1)).filter((f) => f >= 0);
  if (outer.length !== 1) {
    throw new MeshBuildError(outer.length === 0 ? 'no outer boundary' : 'pattern is disconnected or has holes');
  }
  const outerFace = outer[0];
  for (let f = 0; f < faces.length; f++) {
    if (f === outerFace) continue;
    if (faceArea[f] <= areaEps) throw new MeshBuildError('degenerate (zero-area) panel');
    if (new Set(faces[f]).size !== faces[f].length) throw new MeshBuildError('non-simple panel');
  }
  for (let i = 0; i < edges.length; i++) {
    const onOuter = faceOf[2 * i] === outerFace || faceOf[2 * i + 1] === outerFace;
    const e = edges[i];
    if (onOuter && e.kind !== 'B') throw new MeshBuildError(`fold on the outer boundary at (${xs[e.a]}, ${ys[e.a]})`);
    if (!onOuter && e.kind === 'B') throw new MeshBuildError(`boundary line inside the sheet at (${xs[e.a]}, ${ys[e.a]})`);
  }

  // 7. Triangulate panels (ear clipping; tolerates collinear vertices).
  const used = new Int32Array(nV).fill(-1);
  const positions: number[] = [];
  const remap = (v: number) => {
    if (used[v] === -1) { used[v] = positions.length / 3; positions.push(xs[v], ys[v], 0); }
    return used[v];
  };
  const cross = (a: number, b: number, c: number) =>
    (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]);
  const onOrLeft = (a: number, b: number, p: number) =>
    cross(a, b, p) >= -tol * Math.hypot(xs[b] - xs[a], ys[b] - ys[a]);
  const triangles: number[] = [];
  for (let f = 0; f < faces.length; f++) {
    if (f === outerFace) continue;
    const poly = faces[f].slice();
    while (poly.length > 3) {
      let clipped = false;
      for (let k = 0; k < poly.length && !clipped; k++) {
        const L = poly.length;
        const a = poly[(k - 1 + L) % L], b = poly[k], c = poly[(k + 1) % L];
        if (cross(a, b, c) <= areaEps) continue;
        let blocked = false;
        for (const p of poly) {
          if (p === a || p === b || p === c) continue;
          if (onOrLeft(a, b, p) && onOrLeft(b, c, p) && onOrLeft(c, a, p)) { blocked = true; break; }
        }
        if (blocked) continue;
        triangles.push(a, b, c);
        poly.splice(k, 1);
        clipped = true;
      }
      if (!clipped) throw new MeshBuildError('panel could not be triangulated');
    }
    if (cross(poly[0], poly[1], poly[2]) <= areaEps) throw new MeshBuildError('degenerate panel triangle');
    triangles.push(poly[0], poly[1], poly[2]);
  }
  const outTriangles = triangles.map(remap);
  const outEdges: [number, number, Assignment][] = edges
    .map((e): [number, number, Assignment] => {
      const a = remap(e.a), b = remap(e.b);
      return [Math.min(a, b), Math.max(a, b), e.kind];
    })
    .sort((p, q) => p[0] - q[0] || p[1] - q[1]);

  return { positions: new Float64Array(positions), triangles: outTriangles, edges: outEdges };
}
