/**
 * Mobility as counted in thesis T001638 (§3.1.3, §3.2.3, §4.4).
 *
 * Panels are links, creases revolute joints. Independent loops follow Euler,
 * L = j − l + 1 (eqs. 3.47, 4.76), and the Freudenstein–Alizade formula with
 * no excess links or passive joints, M = Σ f − Σ λ (eqs. 3.50, 4.77), with
 * every loop spherical (λ = 3). The thesis "modified" tables merge pairs of
 * loops across removed (torn or cut) joints into λ = 5 loops (eq. 3.48).
 *
 * This is a generic count on the hinge graph. It ignores the special geometry
 * that makes these patterns fold, so it is not the number of degrees of
 * freedom of the actual motion: Table 3.7 gives −15 for a pattern that folds
 * rigidly along the preview's symmetric path. See docs/mobility.md.
 */
import type { Mechanism } from './mechanism';
import type { Geometry } from './preview';

/** Values for 2, 3, 4, 5 and 6 rows (the columns of every thesis table). */
type Rows = readonly [number, number, number, number, number];

export interface ThesisEntry {
  joints: Rows;
  /** Total independent loops T. */
  loops: Rows;
  /** Loops with λ = 5; the rest have λ = 3. Omitted means none. */
  lambda5?: Rows;
  M: Rows;
}

export interface ThesisTable {
  id: string;
  family: Geometry['kind'];
  /** Panels per row as a function of the generator's n (double: nT = 2n). */
  perRow: number;
  /** Joints removed where the physical model tore or was cut. */
  modified: boolean;
  /** n → transcribed entry. Links are always perRow · n · rows. */
  entries: Readonly<Record<number, ThesisEntry>>;
}

const r5 = (a: number, b: number, c: number, d: number, e: number): Rows => [a, b, c, d, e];
const step = (first: number, inc: number): Rows => r5(first, first + inc, first + 2 * inc, first + 3 * inc, first + 4 * inc);

/** Thesis Tables 3.6–3.8, 3.13–3.16, 4.4 and 4.5, transcribed as printed. */
export const THESIS_TABLES: readonly ThesisTable[] = [
  { id: '3.6', family: 'single', perRow: 1, modified: false, entries: { // triangular, r 3, Ω 180°
    3: { joints: r5(7, 11, 16, 20, 25), loops: r5(2, 3, 5, 6, 8), M: r5(1, 2, 1, 2, 1) },
    4: { joints: step(9, 6), loops: step(2, 2), M: step(3, 0) },
    5: { joints: r5(12, 19, 27, 34, 42), loops: r5(3, 5, 8, 10, 13), M: r5(3, 4, 3, 4, 3) },
    6: { joints: step(14, 9), loops: step(3, 3), M: step(5, 0) },
    7: { joints: r5(17, 27, 38, 48, 59), loops: r5(4, 7, 11, 14, 18), M: r5(5, 6, 5, 6, 5) },
  } },
  { id: '3.7', family: 'single', perRow: 1, modified: false, entries: { // trapezoidal
    3: { joints: step(7, 5), loops: step(2, 2), M: step(1, -1) },
    4: { joints: step(10, 7), loops: step(3, 3), M: step(1, -2) },
    5: { joints: step(13, 9), loops: step(4, 4), M: step(1, -3) },
    6: { joints: step(16, 11), loops: step(5, 5), M: step(1, -4) },
    7: { joints: step(19, 13), loops: step(6, 6), M: step(1, -5) },
  } },
  { id: '3.8', family: 'single', perRow: 1, modified: true, entries: { // trapezoidal, short creases torn
    3: { joints: r5(7, 11, 16, 20, 25), loops: r5(2, 3, 5, 6, 8), lambda5: r5(0, 1, 1, 2, 2), M: step(1, -1) },
    4: { joints: step(9, 6), loops: step(2, 2), lambda5: step(1, 1), M: step(1, -2) },
    5: { joints: r5(12, 19, 27, 34, 42), loops: r5(3, 5, 8, 10, 13), lambda5: r5(1, 2, 4, 6, 7), M: r5(1, 0, -5, -8, -11) },
    6: { joints: step(14, 9), loops: step(3, 3), lambda5: step(2, 2), M: step(1, -4) },
    7: { joints: r5(17, 27, 38, 48, 59), loops: r5(4, 7, 11, 14, 18), lambda5: r5(2, 5, 7, 10, 12), M: step(1, -5) },
  } },
  { id: '3.13', family: 'double', perRow: 2, modified: false, entries: { // triangular, r 5, a 2 (obtuse)
    2: { joints: step(10, 7), loops: step(3, 3), M: step(1, -2) },
    3: { joints: step(15, 10), loops: step(4, 4), M: step(3, -2) },
    4: { joints: step(20, 13), loops: step(5, 5), M: step(5, -2) },
    5: { joints: step(25, 16), loops: step(6, 6), M: step(7, -2) },
  } },
  { id: '3.14', family: 'double', perRow: 2, modified: true, entries: {
    2: { joints: step(9, 6), loops: step(2, 2), lambda5: step(1, 1), M: step(1, -2) },
    3: { joints: step(14, 9), loops: step(3, 3), lambda5: step(1, 1), M: step(3, -2) },
    4: { joints: step(19, 12), loops: step(4, 4), lambda5: step(1, 1), M: step(5, -2) },
    5: { joints: step(24, 15), loops: step(5, 5), lambda5: step(1, 1), M: step(7, -2) },
  } },
  { id: '3.15', family: 'double', perRow: 2, modified: false, entries: { // trapezoidal
    2: { joints: step(10, 7), loops: step(3, 3), M: step(1, -2) },
    3: { joints: step(16, 11), loops: step(5, 5), M: step(1, -4) },
    4: { joints: step(22, 15), loops: step(7, 7), M: step(1, -6) },
    5: { joints: step(28, 19), loops: step(9, 9), M: step(1, -8) },
  } },
  { id: '3.16', family: 'double', perRow: 2, modified: true, entries: {
    2: { joints: step(9, 6), loops: step(2, 2), lambda5: step(1, 1), M: step(1, -2) },
    3: { joints: step(14, 9), loops: step(3, 3), lambda5: step(2, 2), M: step(1, -4) },
    4: { joints: step(19, 12), loops: step(4, 4), lambda5: step(3, 3), M: step(1, -6) },
    5: { joints: step(24, 15), loops: step(5, 5), lambda5: step(4, 4), M: step(1, -8) },
  } },
  { id: '4.4', family: 'dome', perRow: 1, modified: false, entries: { // rows = wedges
    3: { joints: step(6, 4), loops: step(1, 1), M: step(3, 1) },
    4: { joints: r5(9, 14, 20, 25, 31), loops: r5(2, 3, 5, 6, 8), M: r5(3, 5, 5, 7, 7) },
    5: { joints: step(11, 7), loops: step(2, 2), M: step(5, 1) },
    6: { joints: r5(14, 22, 31, 39, 48), loops: r5(3, 5, 8, 10, 13), M: r5(5, 7, 7, 9, 9) },
  } },
  { id: '4.5', family: 'dome', perRow: 1, modified: true, entries: { // P0–P1 creases cut
    3: { joints: r5(6, 9, 13, 16, 20), loops: r5(1, 1, 2, 2, 3), M: r5(3, 6, 7, 10, 11) },
    4: { joints: r5(9, 13, 18, 23, 28), loops: r5(2, 2, 3, 4, 5), M: r5(3, 7, 9, 11, 13) },
    5: { joints: r5(11, 17, 24, 30, 37), loops: r5(2, 3, 5, 6, 8), M: r5(5, 8, 9, 12, 13) },
    6: { joints: r5(14, 21, 29, 37, 45), loops: r5(3, 4, 6, 8, 10), M: r5(5, 9, 11, 13, 15) },
  } },
];

/**
 * Tables the app's patterns can be compared with. The vault generators keep
 * every crease (no torn joints) and the dome generator cuts every P0–P1
 * crease, as in Table 4.5. Tables 3.8, 3.14, 3.16 and 4.4 have no app pattern.
 */
const COMPARABLE: Record<Geometry['kind'], string[]> = { single: ['3.6', '3.7'], double: ['3.13', '3.15'], dome: ['4.5'] };

export interface ThesisCount {
  links: number;
  joints: number;
  loops: number;
  lambda5: number;
  M: number;
  /** True when rows > 6 and the value continues the table's two-row increments. */
  extrapolated: boolean;
}

/**
 * Table entry for n and rows ≥ 2. Beyond six rows each column continues its
 * two-row increment (x(R) = x(R − 2) + x(6) − x(4), parity-matched), as the
 * thesis' "increased by" column describes. M is recomputed from eq. 3.50.
 */
export function thesisCount(table: ThesisTable, n: number, rows: number): ThesisCount | null {
  const e = table.entries[n];
  if (!e || !Number.isInteger(rows) || rows < 2) return null;
  const at = (x: Rows) => {
    if (rows <= 6) return x[rows - 2];
    const base = rows % 2 === 0 ? 6 : 5;
    return x[base - 2] + ((rows - base) / 2) * (x[base - 2] - x[base - 4]);
  };
  const joints = at(e.joints), loops = at(e.loops), lambda5 = e.lambda5 ? at(e.lambda5) : 0;
  const M = rows <= 6 ? e.M[rows - 2] : joints - 3 * (loops - lambda5) - 5 * lambda5;
  return { links: table.perRow * n * rows, joints, loops, lambda5, M, extrapolated: rows > 6 };
}

/** Thesis counts on the actual hinge graph; null when the graph has none. */
export interface GraphCount {
  links: number;
  /** Distinct panel pairs: collinear pieces of one split crease are one joint. */
  joints: number;
  loops: number;
  M: number;
}

export function graphCount(model: Mechanism): GraphCount | { error: string } {
  const links = model.panels.length;
  if (links === 0) return { error: 'no panels' };
  if (model.loops.length !== model.hinges.length - links + 1) return { error: 'hinge graph is not one connected sheet' };
  const pairs = new Set(model.hinges.map(({ left, right }) => left < right ? `${left},${right}` : `${right},${left}`));
  const joints = pairs.size;
  const loops = joints - links + 1;
  // A degree-2 star joins the two pieces of a split crease; it is not a loop.
  let stars = 0;
  for (const d of model.degrees.values()) if (d >= 3) stars++;
  if (stars !== loops) return { error: `${loops - stars} loop(s) do not circle a single vertex, so λ = 3 does not hold` };
  return { links, joints, loops, M: joints - 3 * loops };
}

const minus = (x: number) => (x < 0 ? `−${-x}` : String(x));

/**
 * Thesis mobility of the app's pattern: eq. 3.50 / 4.77 evaluated on the
 * actual hinge graph, compared with the matching thesis table entry.
 * value is null when the thesis method does not apply to the graph.
 */
export function thesisMobility(model: Mechanism, geometry: Geometry): { value: number | null; note: string } {
  const g = graphCount(model);
  if ('error' in g) return { value: null, note: `Thesis count not applicable: ${g.error}.` };
  const formula = `Thesis count M = j − 3L = ${g.joints} − 3·${g.loops} = ${minus(g.M)}`;

  const perRow = geometry.kind === 'double' ? 2 : 1;
  const rows = g.links / (perRow * geometry.n);
  const unit = geometry.kind === 'dome' ? 'wedge rows' : 'rows';
  const tables = THESIS_TABLES.filter(t => COMPARABLE[geometry.kind].includes(t.id));
  let compare: string;
  if (!Number.isInteger(rows) || rows < 2) {
    compare = 'no thesis table row matches this panel count';
  } else if (!tables.some(t => t.entries[geometry.n])) {
    const ns = Object.keys(tables[0].entries);
    compare = `thesis tabulates n ${ns[0]}–${ns[ns.length - 1]} only`;
  } else {
    const counts = tables.map(t => ({ t, c: thesisCount(t, geometry.n, rows)! }));
    const hit = counts.filter(({ c }) => c.joints === g.joints && c.loops === g.loops);
    const where = (ids: string[], c: ThesisCount) =>
      `Table ${ids.join('/')} n ${geometry.n}, ${rows} ${unit}${c.extrapolated ? ' (extended past 6)' : ''}`;
    if (hit.length) {
      compare = `${where(hit.map(h => h.t.id), hit[0].c)} gives ${minus(hit[0].c.M)}`;
    } else {
      const { t, c } = counts[0];
      compare = `differs from ${where([t.id], c)}: j ${c.joints}, L ${c.loops}, M ${minus(c.M)}`;
    }
  }
  const caveat = g.M <= 0
    ? 'A generic count, not this fold’s DOF: the panels still fold rigidly on the preview path.'
    : 'A generic count, not this fold’s DOF.';
  return { value: g.M, note: `${formula}; ${compare}. ${caveat}` };
}
