/**
 * Zero-thickness folding preview for the pseudo-dome pattern (thesis ch. 4).
 *
 * Pattern (pattern_generator.ts): RT = 2n(n+1) wedges with apex angle
 * alpha11 = θ1, neighbours mirrored across their shared radial line. Each
 * wedge is a strip of triangles Ti = P(i-1) Pi P(i+1) (i = 1..n-1) plus
 * T_l = P(n-1) Pn Q. Odd vertices P1, P3, … lie on one radial line, P0 and
 * the even vertices on the other (collinearity α(i-1)2 + βi + α(i+1)1 = π and
 * β1 + α21 = π, eqs. 4.7–4.14). Q is the foot of Pn on the ray of P(n-1).
 * Trace colours: fold_color_2 = generator zigzag creases, radial_color =
 * radial creases, black = rim, fold_color_1 = cuts: the main radial cut and
 * every P0–P1 slit (thesis §4.2.3, Figs. 4.10–4.11).
 *
 * Motion: mirror-symmetric fold. Every radial line stays in a meridian plane
 * and neighbouring meridians are rho apart. Driven by the inclination angle
 * σ = progress · π/2 (Table 4.2), the two free quantities follow the thesis:
 *   rho  = asin(cos σ · sin α11)                     (eqs. 4.60–4.61)
 *   e1   = −θ1d / 2, the elevation of P0P1, with
 *   θ1d  = 2 asin(s1 sin(δ11 + δ12) / a1),           (eq. 4.52)
 *   δi·  = atan(sin σ · tan αi·)                     (eqs. 4.21, 4.25)
 * All other vertices are placed exactly: each lies in the meridian of the
 * vertex two steps back, on two circles that keep both new triangle edges at
 * their flat lengths (closed form, panels stay rigid). The thesis'
 * uniform-σ panel model is only an approximation; the exact model has two
 * degrees of freedom (rho, e1), both fixed above. At σ = π/2 every crease is
 * folded flat and the generator lies on the radius-r quarter circle.
 */
import type { ScatterTrace } from '../utils/pattern_generator';
import { calculateParameters } from '../utils/calculations';
import { pseudoDomeDefaults } from '../utils/configLoader';
import type { FoldMesh, FoldSolver } from './model';
import { dihedral } from './solver';

type Point = [number, number];

export interface DomeParams {
  r: number;
  n: number;
  /** Trace colours; defaults to the pseudo-dome defaults. */
  colors?: { fold_color_1?: string; fold_color_2?: string; radial_color?: string };
}

/** One wedge in its flat frame: P0 at the origin, odd ray along +x, even ray at +alpha11. */
export interface WedgeGeometry {
  n: number;
  r: number;
  theta: number[];   // segment angles θk (radians), eq. 4.4
  s: number[];       // generator segment lengths sk, eq. 4.5
  alpha11: number;
  alpha12: number;
  a1: number;        // |P0 P2|, eq. 4.8
  flat: Point[];     // P0..Pn, Q
}

export function wedgeGeometry(r: number, n: number): WedgeGeometry {
  if (!(r > 0) || !Number.isInteger(n) || n < 3) throw new Error('pseudo-dome needs r > 0 and integer n >= 3');
  const [theta, s, , beta, a, alpha, h] = calculateParameters(r, n);
  const alpha11 = alpha[0][0];
  // Same turning sequence as generateHalfPattern.
  const flat: Point[] = [[0, 0]];
  let angle = 0;
  for (let i = 0; i < n; i++) {
    const [x, y] = flat[i];
    flat.push([x + s[i] * Math.cos(angle), y + s[i] * Math.sin(angle)]);
    if (i < n - 1) angle += (i % 2 === 0 ? 1 : -1) * (Math.PI - beta[i]);
  }
  const qRay = n % 2 === 0 ? 0 : alpha11;
  const [px, py] = flat[n];
  const along = px * Math.cos(qRay) + py * Math.sin(qRay);
  flat.push([along * Math.cos(qRay), along * Math.sin(qRay)]);
  const tol = 1e-9 * r;
  for (let i = 1; i <= n + 1; i++) {
    const [x, y] = flat[i];
    const ray = i <= n ? i % 2 : n % 2 === 0 ? 1 : 0; // 1 = odd ray
    const off = ray === 1 ? y : x * Math.sin(alpha11) - y * Math.cos(alpha11);
    if (!(Math.abs(off) <= tol)) throw new Error('pseudo-dome wedge vertices are not on its radial lines');
  }
  if (!(Math.abs(Math.hypot(px - flat[n + 1][0], py - flat[n + 1][1]) - h[h.length - 1]) <= tol)) {
    throw new Error('pseudo-dome last height does not match the generator');
  }
  return { n, r, theta, s, alpha11, alpha12: alpha[0][1], a1: a[0], flat };
}

/** Thesis-driven free parameters for inclination σ: meridian spacing rho and P0P1 elevation e1. */
export function domeDrive(g: WedgeGeometry, sigma: number): { rho: number; e1: number } {
  const rise = Math.sin(sigma);
  const rho = Math.asin(Math.cos(sigma) * Math.sin(g.alpha11));
  const d = Math.atan(rise * Math.tan(g.alpha11)) + Math.atan(rise * Math.tan(g.alpha12));
  const theta1d = 2 * Math.asin(Math.min(1, g.s[0] * Math.sin(d) / g.a1));
  return { rho, e1: -theta1d / 2 };
}

/**
 * Meridian coordinates (R, z) of P0..Pn, Q (z up, apex P0 at the origin) for
 * meridian spacing rho and P0P1 elevation e1. Vertex k lies in the meridian
 * of vertex i = k-2 (Q: i = n-1) at its flat distance from it, and at its flat
 * distance l from vertex j = k-1 in the other meridian, i.e. on the circle of
 * radius sqrt(l² − (Rj sin rho)²) about (Rj cos rho, zj). sign = −1 takes the
 * clockwise intersection (dome below the apex). Null if the circles miss.
 */
export function wedgeProfile(g: WedgeGeometry, rho: number, e1: number, sign = -1): Point[] | null {
  const { n, flat } = g;
  const dist = (i: number, j: number) => Math.hypot(flat[i][0] - flat[j][0], flat[i][1] - flat[j][1]);
  const out: Point[] = [[0, 0], [g.s[0] * Math.cos(e1), g.s[0] * Math.sin(e1)]];
  const c = Math.cos(rho), sn = Math.sin(rho);
  for (let k = 2; k <= n + 1; k++) {
    const i = k === n + 1 ? n - 1 : k - 2;
    const j = k === n + 1 ? n : k - 1;
    const [Rj, zj] = out[j];
    const p = circles(out[i], dist(k, i), [Rj * c, zj], dist(k, j) ** 2 - (Rj * sn) ** 2, sign);
    if (!p) return null;
    out.push(p);
  }
  return out;
}

function circles(c1: Point, r1: number, c2: Point, r2sq: number, sign: number): Point | null {
  const tol = 1e-12 * (r1 * r1 + Math.abs(r2sq));
  if (r2sq < -tol) return null;
  const r2 = Math.sqrt(Math.max(0, r2sq));
  const dx = c2[0] - c1[0], dz = c2[1] - c1[1];
  const d = Math.hypot(dx, dz);
  if (d === 0) return null;
  const x = (d * d + r1 * r1 - r2 * r2) / (2 * d);
  const y2 = r1 * r1 - x * x;
  if (y2 < -tol) return null;
  const y = Math.sqrt(Math.max(0, y2));
  const ux = dx / d, uz = dz / d;
  return [c1[0] + x * ux - sign * y * uz, c1[1] + x * uz + sign * y * ux];
}

type EdgeClass = 'zigzag' | 'radial' | 'cut' | 'rim';

export function createDome(traces: ScatterTrace[], params: DomeParams): { mesh: FoldMesh; solver: FoldSolver } {
  const { r, n } = params;
  const g = wedgeGeometry(r, n);
  const wedges = Math.round(2 * Math.PI / g.alpha11);
  if (wedges % 2 !== 0 || Math.abs(wedges * g.alpha11 - 2 * Math.PI) > 1e-9) {
    throw new Error('pseudo-dome wedges do not close around the centre');
  }

  // Vertices. Line j (0..wedges) sits at angle j·alpha11; even j carry the
  // odd ray. Lines 0 and `wedges` are the two lips of the main cut. P0 is
  // split per wedge pair (2p, 2p+1) because every odd ray's P0P1 is a slit.
  const flatXY: number[] = [];
  const vertexLine: number[] = [];   // line index, -1 for P0 copies
  const vertexSlot: number[] = [];   // index into the wedge profile (P0..Pn, Q)
  const keyed = new Map<string, number>();
  const vertex = (key: string, line: number, slot: number, x: number, y: number) => {
    let v = keyed.get(key);
    if (v === undefined) {
      v = vertexLine.length;
      keyed.set(key, v);
      flatXY.push(x, y);
      vertexLine.push(line);
      vertexSlot.push(slot);
    }
    return v;
  };
  const triangles: number[] = [];
  const edgeClass = new Map<string, [number, number, EdgeClass]>();
  const addEdge = (a: number, b: number, kind: EdgeClass) => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    edgeClass.set(`${lo},${hi}`, [lo, hi, kind]);
  };

  for (let k = 0; k < wedges; k++) {
    const mirrored = k % 2 === 1;
    const rot = (mirrored ? k + 1 : k) * g.alpha11;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const ids = g.flat.map(([x0, y0], slot) => {
      const y1 = mirrored ? -y0 : y0;
      const x = x0 * cr - y1 * sr, y = x0 * sr + y1 * cr;
      if (slot === 0) return vertex(`c${k >> 1}`, -1, 0, x, y);
      const oddRay = slot <= n ? slot % 2 === 1 : n % 2 === 0;
      const line = oddRay === !mirrored ? k : k + 1;
      return vertex(`${line}:${slot}`, line, slot, x, y);
    });
    const tri = (a: number, b: number, c: number) => {
      const area = (flatXY[2 * b] - flatXY[2 * a]) * (flatXY[2 * c + 1] - flatXY[2 * a + 1])
        - (flatXY[2 * b + 1] - flatXY[2 * a + 1]) * (flatXY[2 * c] - flatXY[2 * a]);
      if (area > 0) triangles.push(a, b, c); else triangles.push(a, c, b);
    };
    for (let i = 1; i < n; i++) tri(ids[i - 1], ids[i], ids[i + 1]);
    tri(ids[n - 1], ids[n], ids[n + 1]);

    for (let i = 1; i < n; i++) addEdge(ids[i], ids[i + 1], 'zigzag');
    addEdge(ids[n], ids[n + 1], 'rim');
    // Radial segments: consecutive vertices along each ray.
    const qOdd = n % 2 === 0;
    for (const odd of [true, false]) {
      const chain = [0];
      for (let i = 1; i <= n; i++) if ((i % 2 === 1) === odd) chain.push(i);
      if (qOdd === odd) chain.push(n + 1);
      const line = odd === !mirrored ? k : k + 1;
      const onCut = line === 0 || line === wedges;
      for (let c = 0; c + 1 < chain.length; c++) {
        const slit = odd && c === 0;
        addEdge(ids[chain[c]], ids[chain[c + 1]], onCut || slit ? 'cut' : 'radial');
      }
    }
  }

  const positions = new Float64Array(vertexLine.length * 3);
  for (let v = 0; v < vertexLine.length; v++) {
    positions[3 * v] = flatXY[2 * v];
    positions[3 * v + 1] = flatXY[2 * v + 1];
  }
  const flat = positions.slice();
  const classes = [...edgeClass.values()];
  checkTraces(traces, flatXY, classes, params, r);

  function place(sigma: number): void {
    const { rho, e1 } = domeDrive(g, sigma);
    const profile = wedgeProfile(g, rho, e1);
    if (!profile) throw new Error('pseudo-dome fold has no rigid configuration');
    let zMin = 0;
    for (const [, z] of profile) zMin = Math.min(zMin, z);
    for (let v = 0; v < vertexLine.length; v++) {
      const [R, z] = profile[vertexSlot[v]];
      // The fan closes symmetrically about the line opposite the main cut.
      const psi = Math.PI + (vertexLine[v] - wedges / 2) * rho;
      positions[3 * v] = R * Math.cos(psi);
      positions[3 * v + 1] = R * Math.sin(psi);
      positions[3 * v + 2] = z - zMin;
    }
  }

  // Mountain/valley from the fold direction mid-way (signs do not change on the path).
  place(Math.PI / 4);
  const opposite = new Map<string, number[]>();
  for (let t = 0; t < triangles.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = triangles[t + e], b = triangles[t + (e + 1) % 3], c = triangles[t + (e + 2) % 3];
      const key = `${Math.min(a, b)},${Math.max(a, b)}`;
      const list = opposite.get(key) ?? [];
      list.push(a, b, c);
      opposite.set(key, list);
    }
  }
  const edges: FoldMesh['edges'] = classes.map(([a, b, kind]) => {
    if (kind === 'cut' || kind === 'rim') return [a, b, 'B'];
    const occ = opposite.get(`${a},${b}`);
    if (!occ || occ.length !== 6) throw new Error('pseudo-dome crease is not shared by two panels');
    const theta = dihedral(positions, occ[2], occ[5], occ[0], occ[1]);
    if (theta === null || Math.abs(theta) < 1e-9) throw new Error('pseudo-dome crease does not fold');
    return [a, b, theta > 0 ? 'V' : 'M'];
  });
  edges.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  positions.set(flat);

  const mesh: FoldMesh = { positions, triangles, edges };
  return {
    mesh,
    solver: {
      setProgress(t: number) {
        const p = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
        if (p === 0) positions.set(flat);
        else place(p * Math.PI / 2);
      },
      step() { /* Closed form: no relaxation needed. */ },
    },
  };
}

/**
 * Check that the generator's traces draw exactly the mesh's creases, cuts and
 * rim: every trace segment is a chain of mesh edges of its colour class and
 * every mesh edge is drawn.
 */
function checkTraces(
  traces: ScatterTrace[], xy: number[], edges: [number, number, EdgeClass][], params: DomeParams, r: number,
): void {
  const norm = (c: string) => c.replace(/\s+/g, '').toLowerCase();
  const colors = params.colors ?? {};
  const classOf = new Map<string, EdgeClass>([
    [norm(colors.fold_color_1 ?? pseudoDomeDefaults.colors.fold_color_1), 'cut'],
    [norm(colors.fold_color_2 ?? pseudoDomeDefaults.colors.fold_color_2), 'zigzag'],
    [norm(colors.radial_color ?? pseudoDomeDefaults.colors.radial_color), 'radial'],
    ['black', 'rim'],
  ]);
  const tol = 1e-7 * r;
  const cell = r / 8;
  const grid = new Map<string, number[]>();
  for (let v = 0; v < xy.length / 2; v++) {
    const key = `${Math.floor(xy[2 * v] / cell)},${Math.floor(xy[2 * v + 1] / cell)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(v); else grid.set(key, [v]);
  }
  const lookup = new Map<string, EdgeClass>();
  for (const [a, b, kind] of edges) lookup.set(`${a},${b}`, kind);
  const drawn = new Set<string>();
  const fail = (why: string): never => {
    throw new Error(`pseudo-dome traces do not match the expected pattern: ${why}`);
  };

  for (const trace of traces) {
    if (trace.mode && !trace.mode.includes('lines')) continue;
    const kind = classOf.get(norm(trace.line?.color ?? ''));
    if (!kind) fail(`unknown colour ${trace.line?.color}`);
    for (let p = 0; p + 1 < trace.x.length; p++) {
      const x0 = trace.x[p], y0 = trace.y[p], x1 = trace.x[p + 1], y1 = trace.y[p + 1];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (!(len > tol)) continue;
      const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
      const hits: [number, number][] = [];
      for (let i = Math.floor((Math.min(x0, x1) - tol) / cell); i <= Math.floor((Math.max(x0, x1) + tol) / cell); i++) {
        for (let j = Math.floor((Math.min(y0, y1) - tol) / cell); j <= Math.floor((Math.max(y0, y1) + tol) / cell); j++) {
          for (const v of grid.get(`${i},${j}`) ?? []) {
            const dx = xy[2 * v] - x0, dy = xy[2 * v + 1] - y0;
            const along = dx * ux + dy * uy;
            if (along >= -tol && along <= len + tol && Math.abs(dx * uy - dy * ux) <= tol) hits.push([along, v]);
          }
        }
      }
      hits.sort((s, t) => s[0] - t[0]);
      if (hits.length < 2 || hits[0][0] > tol || hits[hits.length - 1][0] < len - tol) fail(`segment ends off the mesh near (${x0}, ${y0})`);
      // Group coincident vertices (the split P0 copies); consecutive groups
      // must be joined by at least one mesh edge, all of the trace's class.
      const groups: number[][] = [];
      let last = -Infinity;
      for (const [along, v] of hits) {
        if (along - last > tol) groups.push([]);
        groups[groups.length - 1].push(v);
        last = along;
      }
      if (groups.length < 2) fail(`degenerate segment near (${x0}, ${y0})`);
      for (let h = 0; h + 1 < groups.length; h++) {
        let joined = false;
        for (const p of groups[h]) for (const q of groups[h + 1]) {
          const key = `${Math.min(p, q)},${Math.max(p, q)}`;
          const expected = lookup.get(key);
          if (expected === undefined) continue;
          if (expected !== kind) fail(`${kind} segment where ${expected} expected near (${x0}, ${y0})`);
          drawn.add(key);
          joined = true;
        }
        if (!joined) fail(`segment near (${x0}, ${y0}) is not a mesh edge`);
      }
    }
  }
  for (const [a, b, kind] of edges) if (!drawn.has(`${a},${b}`)) fail(`${kind} edge (${xy[2 * a]}, ${xy[2 * a + 1]})-(${xy[2 * b]}, ${xy[2 * b + 1]}) is not drawn`);
}
