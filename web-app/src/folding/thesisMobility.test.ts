import assert from 'node:assert/strict';
import test from 'node:test';
import { generateBarrelVaultPattern } from '../utils/barrel_vault';
import { calculateFoldingAngle, calculateHeight, calculateSegmentLength } from '../utils/calculations';
import { doubleBarrelVaultGeometry, generateDoubleBarrelVaultPattern } from '../utils/double_barrel_vault';
import { generatePattern } from '../utils/pattern_generator';
import { createDome } from './dome';
import { createDoubleVault } from './doubleVault';
import { buildMechanism, type Mechanism } from './mechanism';
import { buildMesh } from './mesh';
import type { Geometry } from './preview';
import { graphCount, thesisCount, thesisMobility, THESIS_TABLES } from './thesisMobility';

// The browser normally fetches this configuration; use the matching defaults in Node.
const originalFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async () => Response.json({}); });
test.after(() => { globalThis.fetch = originalFetch; });

const table = (id: string) => THESIS_TABLES.find(t => t.id === id)!;

async function single(n: number, m: number, hFrac: number) {
  const r = 3, omega = 180;
  const s = calculateSegmentLength(r, omega / n), alpha = calculateFoldingAngle(omega / n);
  const h = hFrac * calculateHeight(s, alpha);
  const mesh = buildMesh(await generateBarrelVaultPattern(r, n, m, omega, h));
  return { model: buildMechanism(mesh), geometry: { kind: 'single', m, n, s, h, alpha } as Geometry };
}

async function double(n: number, m: number, hFrac: number) {
  const r = 5, a = 2;
  const h = hFrac === 1 ? undefined : hFrac * doubleBarrelVaultGeometry(r, n, a).maxH;
  const traces = await generateDoubleBarrelVaultPattern(r, n, m, 180, a, { h });
  const { mesh } = createDoubleVault(traces, { r, n, m, omega: 180, a, h });
  return { model: buildMechanism(mesh), geometry: { kind: 'double', r, n, m, omega: 180, a, h } as Geometry };
}

async function dome(n: number) {
  const { mesh } = createDome(await generatePattern(5, n), { r: 5, n });
  return { model: buildMechanism(mesh), geometry: { kind: 'dome', r: 5, n } as Geometry };
}

test('thesis tables are internally consistent apart from one known erratum', () => {
  const errata: string[] = [];
  for (const t of THESIS_TABLES) {
    for (const [key, e] of Object.entries(t.entries)) {
      const n = Number(key);
      for (let rows = 2; rows <= 6; rows++) {
        const i = rows - 2, links = t.perRow * n * rows, l5 = e.lambda5?.[i] ?? 0;
        assert.equal(e.loops[i], e.joints[i] - links + 1, `${t.id} n${n} ${rows} rows: Euler eq. 3.47`);
        assert.equal(e.M[i], e.joints[i] - 3 * (e.loops[i] - l5) - 5 * l5, `${t.id} n${n} ${rows} rows: eq. 3.50`);
        // Thesis claim: removing torn joints leaves M unchanged.
        const plain = { '3.8': '3.7', '3.14': '3.13', '3.16': '3.15' }[t.id];
        if (plain && table(plain).entries[n].M[i] !== e.M[i]) errata.push(`${t.id} n${n} ${rows} rows`);
      }
    }
  }
  // Table 3.8 gives 19 − (3·3 + 2·5) = 0 where Table 3.7 gives −2.
  assert.deepEqual(errata, ['3.8 n5 3 rows']);
});

test('modified vault tables keep the triangular joint counts', () => {
  for (const n of [3, 4, 5, 6, 7]) assert.deepEqual(table('3.8').entries[n].joints, table('3.6').entries[n].joints);
  for (const n of [2, 3, 4, 5]) assert.deepEqual(table('3.14').entries[n].joints, table('3.16').entries[n].joints);
});

// App m gives 2(2m − 1) thesis rows: 2 and 6 rows are tabulated, 10 rows is extrapolated.
for (const [hFrac, id] of [[1, '3.6'], [0.5, '3.7']] as const) {
  for (const n of [3, 4, 5, 6, 7]) for (const m of [1, 2, 3]) {
    test(`single vault n ${n}, m ${m} reproduces Table ${id}`, async () => {
      const { model, geometry } = await single(n, m, hFrac);
      const want = thesisCount(table(id), n, 4 * m - 2)!;
      assert.deepEqual(graphCount(model), { links: want.links, joints: want.joints, loops: want.loops, M: want.M });
      const { value, note } = thesisMobility(model, geometry);
      assert.equal(value, want.M);
      assert.match(note, new RegExp(`Table [0-9./]*${id.replace('.', '\\.')}`));
      assert.equal(note.includes('extended past 6'), m === 3);
    });
  }
}

for (const [hFrac, id] of [[1, '3.13'], [0.5, '3.15']] as const) {
  for (const n of [2, 3, 4, 5]) for (const m of [1, 2]) {
    test(`double vault n ${n}, m ${m} reproduces Table ${id}`, async () => {
      const { model, geometry } = await double(n, m, hFrac);
      const want = thesisCount(table(id), n, 4 * m - 2)!;
      assert.deepEqual(graphCount(model), { links: want.links, joints: want.joints, loops: want.loops, M: want.M });
      assert.equal(thesisMobility(model, geometry).value, want.M);
    });
  }
}

// The dome is a fan of 2n(n + 1) wedges with every P0–P1 crease cut, far past the six tabulated rows.
for (const n of [3, 4, 5, 6]) {
  test(`dome n ${n} matches Table 4.5 extended to ${2 * n * (n + 1)} wedge rows`, async () => {
    const { model, geometry } = await dome(n);
    const want = thesisCount(table('4.5'), n, 2 * n * (n + 1))!;
    assert.ok(want.extrapolated);
    assert.deepEqual(graphCount(model), { links: want.links, joints: want.joints, loops: want.loops, M: want.M });
    const { value, note } = thesisMobility(model, geometry);
    assert.equal(value, want.M);
    assert.match(note, /Table 4\.5 .*extended past 6/);
  });
}

test('worked examples in the thesis text', async () => {
  // §3.1.3.1: M62 = 14 − 3·3 = 5 and 32 joints for 4 rows; §3.1.3.2: M64T = 38 − 15·3 = −7.
  assert.equal(thesisCount(table('3.6'), 6, 2)!.M, 5);
  assert.equal(thesisCount(table('3.6'), 6, 4)!.joints, 32);
  assert.deepEqual(thesisCount(table('3.7'), 6, 4), { links: 24, joints: 38, loops: 15, lambda5: 0, M: -7, extrapolated: false });
  // §3.2.3.1: M63 = 25 − 8·3 = 1; §4.4.3: M44 = 20 − 5·3 = 5.
  assert.equal(thesisCount(table('3.13'), 3, 3)!.M, 1);
  assert.equal(thesisCount(table('4.4'), 4, 4)!.M, 5);
  const { model, geometry } = await single(6, 1, 1);
  const { note } = thesisMobility(model, geometry);
  assert.equal(note, 'Thesis count M = j − 3L = 14 − 3·3 = 5; Table 3.6 n 6, 2 rows gives 5. A generic count, not this fold’s DOF.');
});

test('untabulated segment counts report the graph count only', async () => {
  const { model, geometry } = await dome(7);
  const { value, note } = thesisMobility(model, geometry);
  assert.equal(value, (graphCount(model) as { M: number }).M);
  assert.match(note, /tabulates n 3–6 only/);
});

test('graphs outside the thesis assumptions return null', async () => {
  const { model, geometry } = await single(4, 1, 0.5);
  // A loop that circles a hole instead of a vertex: drop one vertex star.
  const holed: Mechanism = { ...model, degrees: new Map([...model.degrees].slice(1)) };
  assert.equal(thesisMobility(holed, geometry).value, null);
  assert.match(thesisMobility(holed, geometry).note, /do not circle a single vertex/);
  // Two sheets: Euler's L = j − l + 1 needs one connected sheet.
  const split: Mechanism = { ...model, loops: model.loops.slice(1) };
  assert.equal(thesisMobility(split, geometry).value, null);
});

test('collinear pieces of one crease count as one joint', async () => {
  const { model } = await single(4, 1, 0.5);
  const h = model.hinges[0];
  const doubled: Mechanism = {
    ...model,
    hinges: [...model.hinges, { ...h, edge: -1 }],
    loops: [...model.loops, [1, -(model.hinges.length + 1)]],
    degrees: new Map([...model.degrees, [-1, 2]]),
  };
  assert.deepEqual(graphCount(doubled), graphCount(model));
});
