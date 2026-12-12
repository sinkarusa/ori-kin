# Barrel-vault end boundaries (λ)

This note covers the open item in `TODO.md` and the "Vault geometry" row in `folding-simulation.md`. Page numbers refer to printed pages of [T001638.pdf](T001638.pdf). To get the PDF page, add 19.

## Verdict

- **In the thesis, each row ends on a sloped edge line, not a perpendicular one.** The line crosses the row's pattern generator (centre line) at the generator's endpoint and makes the edge angle λ with it. Rows are mirrored about line B, so the full pattern's end outline is a zigzag.
- **The λ edge is not a trim of the current rectangle.** Pivoting about the generator endpoint removes a triangle from one half-row and adds an equal triangle outside x = 0 (or x = n·s) on the other half-row. Do not implement it as an inward cut. That would shorten the generator and move the foot.
- **What λ means:** it is the angle between the first generator chord and the ground line in the *final folded state* (σ = π/2), Fig. 3.5 p. 50. At that state the λ edge lies on the ground. At an intermediate stop the angle has to be recalculated (p. 56, p. 98). The thesis gives no formula for this.
- **Current code:** the single generator (`web-app/src/utils/barrel_vault.ts`, `vl_pos = [0, n·s]`), the double generator (`double_barrel_vault.ts`) and the legacy Python generators (`app/utils/barrel_vault_*.py`) all draw vertical ends. This matches the schematic in Fig. 3.4(b) and nothing else in the thesis.
- **Kinematics:** the end outline changes only the polygon of the end panel. Hinge lines stay the same, so rigid foldability and the analytical path are unaffected. The outline does decide whether the feet sit flat on the ground.

## Evidence

| Source | What it shows |
|---|---|
| Eqs. 3.4–3.8, p. 47–48 | λ = Â + Ĉ, "the value of the edge angle at its final folded state". |
| Fig. 3.3, p. 48 | Single row. The end lines are visibly sloped at λ from the dashed generator, and the λ dimension is drawn at the left end. |
| Fig. 3.5, p. 50 | Folded elevation. λ is the angle between the first generator chord and the ground. |
| p. 54 + Fig. 3.8 | "Lines 6 and 7 are placed based on the edge angle λ. Both … same direction with the adjacent lines if the structure needs to touch the ground from the edges." For n = 6, both ends lean the same way, so the row is a parallelogram. |
| p. 54, Figs. 3.9, 3.10 (p. 55–56) | "Reflection by the line B, then … translated." The triangular (h_max) and trapezoidal (h = 0.104) patterns both have zigzag ends. On the left end, the outline sticks out at the solid (mountain) row lines. |
| Figs. 3.11–3.13, p. 57–58 | The Freeform Origami tests (horseshoe, n = 5) have zigzag ends that mirror each other, as expected for odd n. The rigid-foldability tests therefore used λ edges. |
| Fig. 3.4(b), p. 49 | The double-row CP is drawn with rectangular ends. This is the only exception. Fig. 3.4(a) on the same page still shows the strip ends resting on the ground, which a rectangular end cannot do. Treat 3.4(b) as schematic. |
| Eq. 3.61, p. 95; p. 96 + Figs. 3.45–3.47 | Double-centred vaults: λ = Ĉ, edge diagonals "placed using the edge angle λ". Zigzag ends. |
| p. 176, Fig. 5.2 | Case study: "edge angle λ placed on the same direction as the last diagonals … the final folded state value … has been used". |
| p. 56, p. 98 | λ "needs to be recalculated so that the edges touch the ground" if a stop at some σ is specified. There is no formula. |
| Ch. 4 (dome) | No edge angle and no analogous end edge. The dome is not affected. |

I measured Fig. 3.9 at 400 dpi. The drawn slope is about 79°, not the 75° from eq. 3.8. That is about 1 cm at model scale (r = 2 m), so read the figures as qualitative only.

## Geometry

I derived this from the closed-form path in `folding/analytical.ts`, which matches the thesis tables.

- The first chord's heading is φ(σ) = (n−1)·atan(sin σ·tan α). For double vaults it is (n_T−2)·δ1 + δ2.
- At σ = π/2 this gives φ = (n−1)α = (Ω−θ)/2 = Â + Ĉ, which is eq. 3.8. It matches every λ in the thesis tables:
  - Table 3.2: 75° and 80°.
  - Table 3.10: (n_T−2)α1 + α2 = 78.24°, 80° and 81.96°, equal to Ĉ.
- **End corners:** each end corner lies on a row boundary y = k·2h. Shift it along x by ±c, where c = h / tan λ. The final-state value is h / tan((n−1)α).
  - Left end: the corner moves out (−c) when k is even and in (+c) when k is odd. y = 0 is a mountain row line.
  - Right end: the corner moves out (+c) when (n−1+k) is even and in (−c) when it is odd.
  - Result: for even n the row is a parallelogram (Fig. 3.8). For odd n the two ends mirror each other (Figs. 3.11–3.13).
- **Recalculated λ at a stop σ:** tan λ_σ = tan φ(σ) / sin σ, with c = h·sin σ / tan φ(σ). This is my derivation, not the thesis's. It reduces to eq. 3.8 at σ = π/2.

## Validation

I wrote a throwaway script, `/tmp/orib/v/check.mts`, and made no app changes. It builds real meshes with the generators and `buildMesh` (m = 2, h = h_max), moves the end corners as described above, and runs `createAnalyticalSolver`. "endZ" is the range of heights of the end-boundary vertices. z = 0 is the generator endpoint.

| Case | t (σ = t·90°) | λ_σ | c | Rectangular endZ | λ-edge endZ |
|---|---|---|---|---|---|
| Single r 2, n 6, Ω 180 | 1 | 75.000° | 37.2 mm | ±35.9 mm | 0.0 |
|  | 0.5 | 62.50° | 72.2 mm | ±58.1 mm | 0.0 |
| Single r 2, n 5, Ω 200 | 1 | 80.000° | 43.9 mm | ±43.2 mm | 0.0 |
|  | 0.5 | 65.94° | 111.2 mm | ±94.0 mm | 0.0 |
| Double r 3, a 2, n 3 (obtuse) | 1 | 78.245° | 26.5 mm | ±25.9 mm | 0.0 |
|  | 0.5 | 65.07° | 59.1 mm | ±49.4 mm | 0.0 |

- Triangle edge lengths were preserved to ≤ 1.1e-15 in every case, so the λ outline stays rigidly foldable on the closed-form path.
- The computed α1 and α2 for the obtuse case reproduce Table 3.10 (11.75°, 31.22°, λ = 78.24°).
- **The final-state λ held fixed while the vault moves** (n 6, Ω 180): corner error is 28.2 mm at t 0.5, 10.0 mm at t 0.75, 1.7 mm at t 0.9 and 0 at t 1. Rectangular ends give 58.1, 44.8, 37.5 and 35.9 mm. A fixed λ is only exact at its design σ, but it is always better than a rectangle.
- With rectangular ends, half the foot corners end up below the generator endpoint, so the feet rock or dig into the ground. Nothing in the 3D view shows this because there is no ground plane.

## Risks and caveats

- **Design σ:** the thesis fixes λ only at σ = π/2, a state with zero depth that cannot be used as a structure. A deployed vault needs a chosen σ. The thesis gives no formula for λ_σ, and mine comes from this repo's model.
- **Double-vault validator:** `folding/doubleVault.ts` rejects vertices with x < 0 or x > n·s. λ corners at ±c would fail it, so it must allow c.
- **Fabrication:** the outline gains up to c per end. Area is unchanged, but the bounding width grows to n·s + 2c. SVG and export change. The thickness lab trims panels only at hinges, so the small triangles at the ends stay as they are.
- **Degenerate cases:** the recessed corner must stay short of the first row-line vertex, at s − s_angled/2. At σ → 0 the offset c → h/((n−1)tan α), which reaches s/2 only when n = 2 at h_max. Guard or clamp for small n.
- **Figures:** the drawn slopes are approximate (≈79° measured against 75°), and Fig. 3.4(b) is rectangular. Validate against the equations, not the pixels.

## Next steps

1. Choose the policy: rectangular (current), λ at the final state (as in the thesis), or λ at a user-chosen foot σ. Keep rectangular as the default until this is decided.
2. If λ is adopted, both generators move the end corners by ±c using the parity rule above. Do not trim inside the rectangle.
3. Relax the x-range check in `doubleVault.ts` by c.
4. Add tests:
   - edge lengths are preserved
   - end corners are at z = 0 at the design σ
   - parallelogram shape for even n and mirrored ends for odd n
   - the trapezoidal case (h < h_max)
5. Check SVG export and the thickness lab with the new outline.
