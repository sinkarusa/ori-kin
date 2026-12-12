/**
 * Thick-panel solids for the folding viewers.
 *
 * Every rigid panel becomes a closed prism around its midplane. At shared
 * crease edges the polygon is offset inward: g/2 at the midplane (so two
 * neighbours sit g apart in the flat state) and g/2 + bevel on both outer
 * faces, giving a double-V chamfer. Boundary edges stay put (no trimming).
 *
 * All solids live in one non-indexed BufferGeometry (one draw call). Panel
 * vertices are stored in a rest frame cached at creation; update() fits each
 * panel's current frame from mesh.positions and transforms its vertices.
 */
import * as THREE from 'three';
import type { FoldMesh } from './model';
import type { Panel } from './panels';

export interface Solids {
  object: THREE.Object3D;
  /** Rebuild for thickness, flat gap and bevel (metres); returns the number of consumed (hidden) panels. */
  configure(thickness: number, gap: number, bevel: number): number;
  /** Follow mesh.positions. Call once per frame. */
  update(): void;
  dispose(): void;
}

const PAPER = new THREE.Color(0xf6ecd4); // warm ivory top
const WALL = new THREE.Color(0x9a7f58); // darker cut edge
const UNDER = new THREE.Color(0x9db8d8); // blue underside

/** Panel frame: centre, in-plane axes ex/ey, normal ez (packed, 12 numbers). */
type Frame = Float64Array;

/** Fit a frame to the panel loop: centroid, Newell normal, ex towards a reference vertex. */
function fitFrame(p: ArrayLike<number>, loop: number[], ref: number, out: Frame): boolean {
  const L = loop.length;
  let cx = 0, cy = 0, cz = 0, nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < L; i++) {
    const a = 3 * loop[i], b = 3 * loop[(i + 1) % L];
    const ax = p[a], ay = p[a + 1], az = p[a + 2], bx = p[b], by = p[b + 1], bz = p[b + 2];
    cx += ax; cy += ay; cz += az;
    nx += (ay - by) * (az + bz);
    ny += (az - bz) * (ax + bx);
    nz += (ax - bx) * (ay + by);
  }
  cx /= L; cy /= L; cz /= L;
  const nl = Math.hypot(nx, ny, nz);
  if (!(nl > 0) || !Number.isFinite(cx + cy + cz)) return false;
  nx /= nl; ny /= nl; nz /= nl;
  const r = 3 * ref;
  let ux = p[r] - cx, uy = p[r + 1] - cy, uz = p[r + 2] - cz;
  const d = ux * nx + uy * ny + uz * nz;
  ux -= d * nx; uy -= d * ny; uz -= d * nz;
  const ul = Math.hypot(ux, uy, uz);
  if (!(ul > 0)) return false;
  ux /= ul; uy /= ul; uz /= ul;
  out[0] = cx; out[1] = cy; out[2] = cz;
  out[3] = ux; out[4] = uy; out[5] = uz;
  out[6] = ny * uz - nz * uy; out[7] = nz * ux - nx * uz; out[8] = nx * uy - ny * ux;
  out[9] = nx; out[10] = ny; out[11] = nz;
  return true;
}

/** Convex polygon whose side k (point k → k+1) lies on original panel edge label[k]. */
interface Loop { x: number[]; y: number[]; label: number[] }

/** Clip by n·p ≥ d, labelling the new side `label` (Sutherland–Hodgman). */
function clip(poly: Loop, nx: number, ny: number, d: number, label: number, eps: number): Loop {
  const { x, y } = poly;
  const L = x.length;
  const out: Loop = { x: [], y: [], label: [] };
  const push = (px: number, py: number, l: number) => { out.x.push(px); out.y.push(py); out.label.push(l); };
  for (let k = 0; k < L; k++) {
    const j = (k + 1) % L;
    const fa = nx * x[k] + ny * y[k] - d, fb = nx * x[j] + ny * y[j] - d;
    const ina = fa >= -eps, inb = fb >= -eps;
    if (ina) push(x[k], y[k], poly.label[k]);
    if (ina !== inb) {
      const t = Math.min(1, Math.max(0, fa / (fa - fb)));
      const px = x[k] + t * (x[j] - x[k]), py = y[k] + t * (y[j] - y[k]);
      push(px, py, ina ? label : poly.label[k]);
    }
  }
  // Drop zero-length sides; the surviving point keeps the outgoing label.
  for (let k = out.x.length - 1; k >= 0 && out.x.length > 1; k--) {
    const j = (k + 1) % out.x.length;
    if (Math.abs(out.x[j] - out.x[k]) <= eps && Math.abs(out.y[j] - out.y[k]) <= eps) {
      out.x.splice(k, 1); out.y.splice(k, 1); out.label.splice(k, 1);
    }
  }
  return out;
}

function area2(poly: Loop): number {
  let a = 0;
  for (let k = 0, L = poly.x.length; k < L; k++) {
    const j = (k + 1) % L;
    a += poly.x[k] * poly.y[j] - poly.x[j] * poly.y[k];
  }
  return a;
}

/**
 * Offset a convex CCW polygon inward by setback[i] along side i. Returns, per
 * original side, its start/end point; vanished sides collapse to a point, so
 * loops at different levels stay in one-to-one side correspondence.
 */
function offsetSides(
  px: number[], py: number[], setback: number[], eps: number, minArea2: number,
): { sx: number[]; sy: number[]; ex: number[]; ey: number[]; area2: number } | null {
  const L = px.length;
  let poly: Loop = { x: px.slice(), y: py.slice(), label: px.map((_, i) => i) };
  for (let i = 0; i < L && poly.x.length >= 3; i++) {
    if (!(setback[i] > 0)) continue;
    const j = (i + 1) % L;
    const dx = px[j] - px[i], dy = py[j] - py[i], len = Math.hypot(dx, dy);
    const nx = -dy / len, ny = dx / len;
    poly = clip(poly, nx, ny, nx * px[i] + ny * py[i] + setback[i], i, eps);
  }
  const a = poly.x.length >= 3 ? area2(poly) : 0;
  if (!(a > minArea2)) return null;
  const at = new Int32Array(L).fill(-1);
  poly.label.forEach((l, k) => { at[l] = k; });
  const M = poly.x.length;
  const sx = new Array<number>(L), sy = new Array<number>(L), ex = new Array<number>(L), ey = new Array<number>(L);
  for (let i = 0; i < L; i++) {
    let k = at[i];
    if (k >= 0) {
      const j = (k + 1) % M;
      sx[i] = poly.x[k]; sy[i] = poly.y[k]; ex[i] = poly.x[j]; ey[i] = poly.y[j];
      continue;
    }
    // Vanished side: the point where the previous surviving side ends.
    let p = i;
    do { p = (p - 1 + L) % L; k = at[p]; } while (k < 0);
    const j = (k + 1) % M;
    sx[i] = ex[i] = poly.x[j];
    sy[i] = ey[i] = poly.y[j];
  }
  return { sx, sy, ex, ey, area2: a };
}

export function createSolids(mesh: FoldMesh, panels: Panel[]): Solids {
  const rest = Float64Array.from(mesh.positions);
  const P = panels.length;

  // Which edges are shared creases (bordered by two panels).
  const uses = new Uint8Array(mesh.edges.length);
  for (const panel of panels) for (const e of panel.edges) uses[e] = Math.min(255, uses[e] + 1);

  // Rest frames and 2D outlines in those frames.
  const refs = new Int32Array(P);
  const restFrames: Frame[] = [];
  const outlines: { x: number[]; y: number[]; crease: boolean[]; extent: number }[] = [];
  panels.forEach((panel, p) => {
    const L = panel.vertices.length;
    let cx = 0, cy = 0, cz = 0;
    for (const v of panel.vertices) { cx += rest[3 * v]; cy += rest[3 * v + 1]; cz += rest[3 * v + 2]; }
    cx /= L; cy /= L; cz /= L;
    let best = -1, ref = panel.vertices[0];
    for (const v of panel.vertices) {
      const d = Math.hypot(rest[3 * v] - cx, rest[3 * v + 1] - cy, rest[3 * v + 2] - cz);
      if (d > best) { best = d; ref = v; }
    }
    refs[p] = ref;
    const f: Frame = new Float64Array(12);
    if (!fitFrame(rest, panel.vertices, ref, f)) throw new Error(`panel ${p} is degenerate`);
    restFrames.push(f);
    const x: number[] = [], y: number[] = [];
    for (const v of panel.vertices) {
      const dx = rest[3 * v] - f[0], dy = rest[3 * v + 1] - f[1], dz = rest[3 * v + 2] - f[2];
      x.push(dx * f[3] + dy * f[4] + dz * f[5]);
      y.push(dx * f[6] + dy * f[7] + dz * f[8]);
    }
    outlines.push({ x, y, crease: panel.edges.map(e => uses[e] >= 2), extent: best });
  });

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, roughness: 0.82, metalness: 0, side: THREE.FrontSide,
  });
  let geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
  const object = new THREE.Mesh(geometry, material);
  object.name = 'fold-solids';

  // Built by configure().
  let local = new Float32Array(0); // rest-frame xyz per vertex
  let drawn: Int32Array = new Int32Array(0); // panel index per drawn range
  let ranges: Int32Array = new Int32Array(1); // vertex range starts, length drawn.length + 1
  const frames: Frame[] = restFrames.map(f => Float64Array.from(f)); // last good frames
  const frame = new Float64Array(12);

  function configure(thickness: number, gap: number, bevel: number): number {
    const clean = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
    const h = clean(thickness) / 2, g = clean(gap) / 2, b = clean(bevel);
    const xyz: number[] = [];
    const rgb: number[] = [];
    const used: number[] = [];
    const starts: number[] = [0];
    let consumed = 0;

    for (let p = 0; p < P; p++) {
      const { x, y, crease, extent } = outlines[p];
      const eps = 1e-9 * extent, minA = 1e-14 * extent * extent;
      const outer = offsetSides(x, y, crease.map(c => (c ? g + b : 0)), eps, minA);
      const mid = b > 0 ? offsetSides(x, y, crease.map(c => (c ? g : 0)), eps, minA) : outer;
      if (!outer || !mid) { consumed++; continue; }
      const L = x.length;
      const tri = (
        ax: number, ay: number, az: number, bx: number, by: number, bz: number,
        cx: number, cy: number, cz: number, c: THREE.Color,
      ) => {
        // Skip slivers from collapsed sides or collinear fan points.
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
        const n = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
        if (!(n > minA)) return;
        xyz.push(ax, ay, az, bx, by, bz, cx, cy, cz);
        for (let k = 0; k < 3; k++) rgb.push(c.r, c.g, c.b);
      };
      // Faces: convex fans (no visible diagonals under flat shading); top CCW
      // about +z, bottom reversed. Fan from the centroid when collinear points
      // exist, so every face edge matches a wall edge (no T-junctions).
      const fx: number[] = [], fy: number[] = [];
      for (let i = 0; i < L; i++) {
        if (Math.abs(outer.ex[i] - outer.sx[i]) > eps || Math.abs(outer.ey[i] - outer.sy[i]) > eps) {
          fx.push(outer.sx[i]); fy.push(outer.sy[i]);
        }
      }
      const F = fx.length;
      let straight = false;
      for (let k = 0; k < F && !straight; k++) {
        const i = (k + 1) % F, j = (k + 2) % F;
        const turn = (fx[i] - fx[k]) * (fy[j] - fy[i]) - (fy[i] - fy[k]) * (fx[j] - fx[i]);
        straight = turn <= minA;
      }
      if (straight) {
        let ox = 0, oy = 0;
        for (let k = 0; k < F; k++) { ox += fx[k]; oy += fy[k]; }
        ox /= F; oy /= F;
        for (let k = 0; k < F; k++) {
          const j = (k + 1) % F;
          tri(ox, oy, h, fx[k], fy[k], h, fx[j], fy[j], h, PAPER);
          tri(ox, oy, -h, fx[j], fy[j], -h, fx[k], fy[k], -h, UNDER);
        }
      } else {
        for (let k = 1; k + 1 < F; k++) {
          tri(fx[0], fy[0], h, fx[k], fy[k], h, fx[k + 1], fy[k + 1], h, PAPER);
          tri(fx[0], fy[0], -h, fx[k + 1], fy[k + 1], -h, fx[k], fy[k], -h, UNDER);
        }
      }
      // Walls: one planar trapezoid per side and level band.
      const levels: [typeof outer, number][] = b > 0 ? [[outer, h], [mid, 0], [outer, -h]] : [[outer, h], [outer, -h]];
      for (let s = 0; s + 1 < levels.length; s++) {
        const [U, zu] = levels[s], [D, zd] = levels[s + 1];
        for (let i = 0; i < L; i++) {
          tri(U.sx[i], U.sy[i], zu, D.sx[i], D.sy[i], zd, D.ex[i], D.ey[i], zd, WALL);
          tri(U.sx[i], U.sy[i], zu, D.ex[i], D.ey[i], zd, U.ex[i], U.ey[i], zu, WALL);
        }
      }
      if (xyz.length / 3 === starts[starts.length - 1]) { consumed++; continue; }
      used.push(p);
      starts.push(xyz.length / 3);
    }

    local = new Float32Array(xyz);
    drawn = Int32Array.from(used);
    ranges = Int32Array.from(starts);
    geometry.dispose();
    geometry = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(local.length), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', pos);
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(rgb), 3));
    object.geometry = geometry;
    update();
    return consumed;
  }

  function update(): void {
    const src = mesh.positions;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) return;
    const out = pos.array as Float32Array;
    for (let r = 0; r < drawn.length; r++) {
      const p = drawn[r];
      // Keep the last good frame if the solver produces junk.
      const f = frames[p];
      if (fitFrame(src, panels[p].vertices, refs[p], frame)) f.set(frame);
      const cx = f[0], cy = f[1], cz = f[2], ax = f[3], ay = f[4], az = f[5];
      const bx = f[6], by = f[7], bz = f[8], nx = f[9], ny = f[10], nz = f[11];
      for (let i = ranges[r] * 3, end = ranges[r + 1] * 3; i < end; i += 3) {
        const u = local[i], v = local[i + 1], w = local[i + 2];
        out[i] = cx + u * ax + v * bx + w * nx;
        out[i + 1] = cy + u * ay + v * by + w * ny;
        out[i + 2] = cz + u * az + v * bz + w * nz;
      }
    }
    pos.needsUpdate = true;
    geometry.computeBoundingSphere();
  }

  return {
    object,
    configure,
    update,
    dispose() {
      geometry.dispose();
      material.dispose();
      object.removeFromParent();
    },
  };
}
