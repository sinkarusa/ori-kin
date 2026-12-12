# Folding simulation work log

**Zero-thickness milestone:** all three generators in `web-app/` now have an interactive 3D path. The Python app and SVG exports remain 2D. Choose a 3D mode above the plot. At 0% the sheet is flat; at 100% the panels lie on top of each other. Use an intermediate value to see the structure.

## Decisions

Use the thesis’s symmetric path as the default 3D view. It gives reproducible positions when scrubbing in either direction. Table 3.6 gives a generic mobility count, not a guarantee of a unique path. Driving all creases equally in a numerical simulation need not reproduce that motion. Keep XPBD as a separate experiment. Its percentage is a target, not a measured deployment angle.

### Single-center Barrel Vault

[Karaveli Kartal’s thesis](T001638.pdf), chapter 3, printed pp. 46–52 and 59–66, supplies the geometry. For progress `t`, let `σ = t π/2` be the inclination, and `δ = atan(sin(σ) tan(α))` the projected half-angle (3.17). Each of the `n` segments of length `s` turns by `2δ` relative to the last (3.31). The depth of each row is `2h cos(σ)` (3.29). At 100% the sheet is flat-folded, not at maximum enclosed volume.

Our vertex construction places each row’s centerline on that polygonal arch. At each row boundary, offset by `±h sin(σ)` along the segment normal in the arch plane, alternating sign by segment and row. The two panels agree on their shared diagonal because its horizontal half-run is `h / tan(α)` and `tan(δ) = sin(σ) tan(α)`. This assumes the generator’s row-boundary vertices, not arbitrary interior points.

### Double-center Barrel Vault

Use `2n` segments, since `n` counts segments per arc. At the apex only, replace `α₁` by `α₂` in the turn formula (3.68–3.77). This preserves the different diagonal run at the apex. The generator uses the smaller of the two maximum half-row heights. The separation `a` and radius `r` determine the arch; the single-center angle input does not apply.

### Pseudo-Dome

Build `2n(n+1)` mirrored wedges, keeping separate vertices on the two sides of the radial cut and at the center slits. Check the resulting creases, boundaries and cuts against the generated lines. A cut is a boundary, not a hinge. The opening that appears as the dome rises is intentional.

The chosen motion keeps each radial chain in a vertical plane. The spacing between planes follows `ρ = asin(cos(σ) sin(α₁₁))` (4.60–4.61). Equations 4.21, 4.25 and 4.52 set the first segment’s elevation. Each subsequent vertex is the intersection of two distance constraints in its plane. We choose the intersection that curves the profile down from the apex. This construction preserves triangle lengths rather than imposing a uniform inclination on every panel. It describes one symmetric motion, not all motions of the cut sheet.

### Limits

The single-center XPBD experiment uses triangle edge distances, flat panel diagonals and compliant signed hinges. None of the previews models contact, thickness, tearing or material properties. They do not establish physical deployability or structural safety.

## Plan and progress

- [x] Check the generator and thesis for a symmetric path and numerical references.
- [x] Build a connected mesh from the same traces as the plot, including triangular and trapezoidal panels.
- [x] Connect both solvers to a Three.js viewer with playback, scrubbing, camera controls and cleanup.
- [x] Check triangle lengths, depth, arch angle, reset and solver stability on generated meshes.
- [x] Build and smoke-test in a browser, including view changes and parameter edits.
- [x] Validate the double-center apex and the radial Pseudo-Dome path separately.
- [x] [Compare thickness and hinge assumptions](thickness-options.md) without changing the solvers.
- [ ] Later: constraint-error display, collision handling, export and performance work as needed.

## Validation record

The 62 tests in `web-app/src/folding/` cover mesh topology, signed hinges, panel rigidity, both solvers and generated patterns. For odd and even segment counts with triangular and trapezoidal panels, sampled single-center poses preserved triangle side lengths to within `1e-9` model units. A separate check confirms the fold directions, including the even-segment closing overlap where the mesh keeps the mountain assignment.

For the horseshoe in Table 3.5 (p. 69), use the caption’s six segments, not the four in the paragraph below it. With `r=4`, `Ω=200°`, `m=3` (ten rows), maximum height and `σ=30°`, the reconstructed central angle, radius and depth agree with `102.16°`, `7.75 m` and `5.95 m` respectively within `0.01` of each printed value. This validates one reference pose, not every possible input.

Double-center tests cover obtuse, equilateral and lancet arches, plus the coincident-center limit. They check Table 3.10 geometry, signs, row depth and the folded span `2r − a`. The equilateral chord uses equation 3.2, not the arc length printed in the table.

Dome tests compare the wedge with Table 4.1, check generated meshes for `n=3…8`, and verify the folded quarter-circle profile. Sampled poses preserve edge lengths within `1e-9 r`. Testing a few poses for panel intersections is not a continuous collision check.

On the default vault at 50% target after 120 steps, XPBD stayed finite and each crease and boundary length changed by less than 1%. This is a stability check, not a match to the thesis. XPBD can continue settling while the playback target is paused.

TypeScript and the production build passed. Webpack reported size warnings; Three.js loads on demand. After [PR #2](https://github.com/sinkarusa/ori-kin/pull/2) deployed, headless Chrome checked all three public routes: playback, reversal, reset, scrubbing, invalid-input recovery, 2D switching, SVG downloads and navigation.

## Thickness study: square edges and a centered hinge

**A fixed gap buys a limited rotation, not full flat folding.** Consider two equal rigid panels of thickness `t`, each trimmed back by `g/2` perpendicular to a shared hinge in the original mid-plane. Assume square ends, no hardware, and symmetric rotation through half the relative fold angle `φ` on each side. Here `φ=0` is unfolded. In a cross section normal to the hinge, the inside corners have signed separation `g cos(φ/2) − t sin(φ/2)`. First contact is at `g/t = tan(φ/2)`. For example, a gap equal to the thickness permits a 90° relative rotation before local contact. As `φ` approaches 180°, the required ratio diverges.

The following values are the minimum **total gap divided by thickness** at the most rotated crease in each sampled pose. The slider is not a crease angle. The script reads signed dihedrals from the zero-thickness triangles and uses the largest absolute value, ignoring cuts, boundaries and triangulation diagonals.

| Generator and inputs | 35% | 50% | 65% | 90% |
|---|---:|---:|---:|---:|
| Single center, `r=2, n=6, m=1, Ω=180°`, maximum height | 0.63 | 1.04 | 1.69 | 6.54 |
| Same, `h=0.104` | 0.63 | 1.04 | 1.69 | 6.54 |
| Double center, `r=2, n=6, m=1, a=1` | 0.66 | 1.07 | 1.75 | 6.75 |
| Pseudo-Dome, `r=5, n=5` | 0.87 | 1.45 | 2.42 | 9.64 |

For 10 mm panels at 65%, these ratios imply about 17 mm total gap for the single-center example versus 24 mm for the dome. They describe contact, not running clearance. Both single-center rows give the same peak ratio despite different panel shapes. The thesis reports different tearing behavior for triangular and trapezoidal thick models (p. 199), so this test alone cannot predict joint failure. It omits vertex closure, finite panel widths, layer order, remote collisions, tolerances and hinge forces. A setback can even consume a narrow panel.

Reproduce from `web-app/` with `npx tsx scripts/hinge-clearance.ts` after `npm ci`. The sample is a geometric screen at four poses, not a continuous check or fabrication specification.

## Local thickness lab

Select **3D folding · thickness lab** or use `/?thickness=1#/barrel-vault`. The sliders specify total thickness, total gap and extra bevel setback per edge, all in millimetres, assuming one model unit is one metre. The solids follow the ideal pose. Each panel is trimmed only at hinges, not along cuts or internal triangulation diagonals. **45° bevel** sets each setback to half the current thickness. **Fit gap** rounds the local requirement up to a half millimetre for the current pose. Neither adds hinge hardware. The cross-section shows the most rotated hinge. Pink lines include hidden hinges. Panels whose outer faces disappear are omitted and counted, not considered a successful solution.

The local branch passed 86 tests, TypeScript and a production build. Browser checks covered all three labs, including bevel presets, zero-thickness comparison, gap fitting and the fully folded limit. SVG exports remain untrimmed.

## Thesis coverage beyond the preview

These are research and design capabilities to consider, not all prerequisites for a crease-pattern generator. Page numbers are printed pages in [the thesis](T001638.pdf).

| Area | What remains |
|---|---|
| Workspace analysis (pp. 59–69, 101–108, 144–157) | Local Analyze view reports profile dimensions and volume. Mesh envelopes and usable floor area are separate, not yet reported. |
| Design at a fixed inclination (pp. 198–201) | Local OBJ export captures the posed zero-thickness surface. Dimensioned fabrication drawings remain open. |
| Vault geometry (pp. 53–56, 95–98, 116–121) | Both vaults now accept reduced half-row heights locally. [The end-boundary study](vault-boundaries.md) supports zigzag λ ends for a chosen stop angle; current exports still have rectangular ends. |
| Dome variants (pp. 123–143, Appendix F) | The generator chooses the arithmetic sequence that closes without a complementary angle. It does not expose an independent first angle or the complementary pattern. The radial cut and central slits are implemented. A trapezoidal dome is suggested future work, not a missing completed method. |
| Mobility (pp. 70–86, 109–121, 157–170) | Analyze → Kinematics now compares [thesis counts, instantaneous DOF and shifted-axis closure](mobility.md). A single animated path does not establish uniqueness or mobility. |
| Physical joints (pp. 84, 122, 170, 199–201) | The shifted-axis study fits one pose at a time. Layer order, finite paths, contact, strain and tearing remain open. |
| Case studies (pp. 172–196) | Recreate the archaeological shelter and semi-pseudo-dome concert enclosure as dimensioned examples, then check the chosen deployment against the design requirements. |

## Local design workspace

**Design** sets geometry. Blank half-row height tracks the current maximum. A smaller positive value produces trapezoidal folds. SVG always represents the original flat sheet, without bevels or clearance gaps.

**Analyze** takes inclination σ in degrees and displays measurements at that pose. Select a metric and click the graph to seek. The maximum-volume button samples the range and refines the best interval numerically. For Table 3.5 (`r=4`, `n=6`, `m=3`, `Ω=200°`, automatic height), 35° gives 148.549 m³. Refining between the table's samples gives about 148.848 m³ at 36.671°. This is an ideal-volume optimum, not a clearance-constrained design.

Vault dimensions follow the arch generator rather than the outer panel corners. Area integrates circular segments rather than a triangulated hull. Dome span is radial; coverage uses the swept sector. Dome volume sweeps the folded polygonal profile about its axis instead of assuming the semi-parabola in equation 4.75. The OBJ download, in contrast, uses the actual preview triangles in meters, Z up. It preserves the dome cuts and does not add a floor or material thickness.

**Fabricate** keeps the selected analytical pose when opening the thickness lab. Check the hinge warnings before treating a configuration as a candidate. The selected pose is not proof of ground contact or physical feasibility.

## Reproduce

From `web-app/`, run `npm ci`, `npm test`, `npm run build` and `npm run dev`. Open `http://localhost:8181/#/barrel-vault`, then choose a 3D mode above the plot. Drag to orbit, scroll to zoom, and use the slider to fold. Return to 2D for the original plot. SVG export always uses the flat pattern.
