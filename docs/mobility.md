# Thesis mobility counts

`web-app/src/folding/thesisMobility.ts` reproduces the mobility counts in [Karaveli Kartal’s thesis](T001638.pdf): §3.1.3 (printed pp. 70–86), §3.2.3 (pp. 109–121) and §4.4 (pp. 157–170). It evaluates the thesis formula on the app’s actual hinge graph and compares the result with the matching table entry. The note it returns appears in the kinematics panel.

## Method

The thesis treats panels as links (`l`) and creases as revolute joints (`j`). It assumes every loop is spherical (`λ = 3`) and that the mechanism has no excess links or passive joints:

- independent loops `L = j − l + 1` (eqs. 3.47, 4.76)
- mobility `M = Σfᵢ − Σλₖ = j − 3L` (eqs. 3.50, 4.77)

`graphCount(model)` takes `l` from `model.panels` and `j` from distinct panel pairs. Collinear pieces of a split crease count as one joint. The UI reports “not applicable” when:

- the hinge graph is not a single connected sheet (`model.loops.length ≠ H − P + 1`), so eq. 3.47 does not hold;
- some independent loop does not go around a single vertex, for example a loop around a hole. Such a loop is not spherical, so `λ = 3` is wrong for it.

Otherwise `value` is `j − 3L` for the graph actually built. The app never uses the λ = 5 loops of the “modified” tables.

## Mapping app parameters to thesis tables

| App | Thesis rows `R` | Panels | Comparable table |
|---|---|---|---|
| Single vault, `n`, `m`, `h = hmax` | `2(2m − 1)` | `nR` | 3.6 (triangular) |
| Single vault, `h < hmax` | `2(2m − 1)` | `nR` | 3.7 (trapezoidal) |
| Double vault, `n` per arc, `m` | `2(2m − 1)` | `2nR` | 3.13 / 3.15 |
| Pseudo-dome, `n` | `2n(n + 1)` wedges | `nR` | 4.5 (P0–P1 creases cut) |

Each thesis table has a column for every row count from 2 to 6. The app can only produce 2, 6, 10, … rows. Beyond 6 rows, `thesisCount` continues each column by its two-row increment, `x(R) = x(R − 2) + x(6) − x(4)` (matching parity), which is what the thesis “increased by” column describes. The note then says “extended past 6”. Tests check the actual graphs against the tables:

- single vault: Tables 3.6/3.7 for `n` 3–7 and `m` 1–3 (2, 6 and extrapolated 10 rows), with exact counts of links, joints and loops, and `M`;
- double vault: Tables 3.13/3.15 for `n` 2–5 and `m` 1–2;
- dome: Table 4.5 for `n` 3–6, extrapolated to 24, 40, 60 and 84 wedges.

The pseudo-dome generator cuts every P0–P1 crease, so its graph matches the modified Table 4.5, not Table 4.4. Its rows are wedges, and the app always builds the full fan of `2n(n + 1)` wedges, so no dome count can be compared with a printed entry directly. For a segment count missing from a table (single `n` outside 3–7, double `n` outside 2–5, dome `n = 7`), the note gives the graph count only. The table parameters (`r 3`, `Ω 180°`; `r 5`, `a 2`) do not affect the counts, because they depend only on `n`, the rows and the panel shape.

## Not comparable

- **Tables 3.8, 3.14 and 3.16** (torn vault joints, λ = 5 loops). No app pattern removes those joints. Their joint counts equal those of the triangular tables, because removing the short creases of a trapezoidal pattern gives the triangular topology. They differ from Table 3.6 only in the λ assigned to merged loops: λ = 5 between two vertices, versus λ = 3 around one degree-6 vertex.
- **Table 4.4** (uncut dome). The app always cuts the P0–P1 slits.
- **Rows 3, 4 and 5** of the vault tables. The generator repeats a two-row cell symmetrically, so these row counts cannot be produced.
- **Complementary dome patterns**. The thesis does not analyse them.

## Audit of the thesis

Every table entry satisfies eqs. 3.47 and 3.50 internally (tested). Problems found:

- **Table 3.8, `n 5`, 3 rows:** `19 − (3·3 + 2·5) = 0`, but Table 3.7 gives −2. This contradicts the thesis’s claim that removing torn joints leaves `M` unchanged. One of the λ split counts is wrong: (2, 3) would give −2.
- **Typos in the text, where the tables are right:** §3.1.3.1.2 prints `M52 = 12 − (3·3) = 5`, which evaluates to 3. §3.2.3.1 prints `M64M = 14 − …` where `j` is 32. §3.2.3.2 prints `M64TM = 32 − 39 = −3`, which should be −7. §4.4.4 labels `M35M` as `M44M`. For n 5 it says the joints drop “to 25”, but the formula and the table use 30.
- **Increment columns:** Table 4.5 `n 4` lists joint increments as “+5 to odd, +6 to even”, but the data increase by +4, +5, +5, +5. Table 3.16 is captioned “triangular” but contains the trapezoidal data.
- Under eq. 3.48, removing a joint shared by two λ = 3 loops lowers `j` by 1 and `Σλ` by 1 (3 + 3 → 5). An unchanged `M` therefore follows from the counting rule itself and says nothing about why the models tore. That λ = 5 is the dimension of the screw system of two spherical loops that share one axis.

## What the count means

Eq. 3.50 is a generic Grübler–Kutzbach count. It ignores the special geometry that makes these patterns fold, so it is not the number of degrees of freedom of the motion:

- **Trapezoidal vaults** (Tables 3.7, 3.15) count `M ≤ 0` from 3 rows up (−15 for n 6, 6 rows). Yet the app’s analytical solver folds them with rigid panels: tests show that triangle edge lengths are preserved along the symmetric path. A negative count marks an overconstrained mechanism. It does not show that the pattern cannot move.
- **A positive count** (for example 5 for Table 3.6 n 6, or 47 for the n 3 dome) is not a set of independent motions either. The previews follow one symmetric path. The dome module’s symmetric model has two parameters, which it fixes. No other modes are checked.
- **First-order mobility** comes from `mobility.ts`, which computes `H − rank(J)` of the screw loop Jacobian at a pose. It is a different quantity, and it can exceed the finite mobility at singular poses such as the flat state.

## Physical observations in the thesis

The thesis distinguishes paper from thick cardboard in its conclusion (printed pp. 199–201). It reports tearing in thick models at:

- the short creases of trapezoidal vaults, single and double;
- some joints of double triangular vaults;
- creases near the dome centre, which became cut lines.

Those observations do not follow from the count alone. For example, replacing two spherical loops by one λ = 5 loop after removing a joint can leave the vault count unchanged. Removing a dome crease that eliminates a whole spherical loop raises the count by two. Neither calculation models failure.

## Axis-shift experiment

In **Analyze → Kinematics**, the slider sets a reference configuration, not a unique actuation law. We assume equal thickness `T` in metres, a valley axis at `+T/2` and mountain at `−T/2` in the flat sheet. Each axis moves rigidly with its panel. A panel tree places independent solids. Pink marks disagreement of the two axis copies, not the location of a tear. The largest endpoint mismatch depends on the chosen tree.

**Solve at this pose** fixes one selected angle and fits the others by damped least squares. The objective combines the RMS displacements of each loop's base-panel vertices in quadrature. It can decrease even as the maximum tree mismatch increases. Failed attempts are available for inspection but do not replace the requested pose automatically. A closed candidate must satisfy the loop tolerance (1e−10 times sheet diagonal) and a maximum endpoint mismatch below 1e−7 m. The worker computes instantaneous mobility by column-pivoted QR at a relative threshold of 1e−8; the driver is not locked for this count. No shifted-pose rank is reported for an open candidate. Near singularities both coordinate noise and the rank threshold matter.

Run `npx tsx scripts/mechanism-study.ts` from `web-app/` for the following comparison. These are illustrative calculations at 35% progress with 10 mm panels and driver 1, not reconstructed dimensions or measurements of the author's models.

| Example | Ideal pose DOF | Shifted flat DOF | Loop error before → after (mm) |
|---|---:|---:|---:|
| Single, r=2, n=6, m=1, 180°, maximum h | 5 | 5 | 10.4500 → 9.7963 |
| Same, h=0.104 | 1 | 3 | 23.3668 → 17.2101 |
| Double, r=3, n=3, m=1, a=3 | 3 | 4 | 18.0999 → 14.0973 |
| Cut dome, r=5, n=4 | 81 | 81 | 11.3301 → below 0.0001 |

The reported triangular single vault folded successfully, but this solver did not close it at the sampled targets. That discrepancy remains unresolved. The dome already has the central slits; closing it at one pose does not reproduce the failure of an uncut prototype. The samples do not validate the physical models. To compare directly we need the prototype dimensions, exact joint placements, removed joints and actuation sequence. No stress, contact, hardware, hinge stops or continuous path is tested. The selected axis shift is only one construction; it is distinct from the centered-hinge clearance study under Fabricate.

## API and limits

- `thesisMobility(model, geometry) → { value: number | null; note: string }`: the thesis count on the actual graph, plus a short note for the UI.
- `graphCount(model)`: `{ links, joints, loops, M }`, or `{ error }` when the thesis method does not apply.
- `thesisCount(table, n, rows)`: a table entry, extended past 6 rows by the two-row increments. `M` is recomputed for extended rows.
- `THESIS_TABLES`: Tables 3.6–3.8, 3.13–3.16, 4.4 and 4.5 as printed. Links are not stored: they are always `perRow · n · rows`.
- Limits: counting only, with no geometry, pose or rank. λ = 3 is assumed for every loop of the app graph. Extended values rely on the tables’ increments continuing linearly; tests confirm this for vaults at 10 rows and domes up to 84 wedges.
