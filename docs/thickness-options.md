# Thickness options for ORI-KIN

**Recommendation:** keep the ideal motion as a reference. Start with a local clearance check, then compare square edges and bevels at a chosen deployment angle. If flat packing is essential, test shifted hinges and offset panels separately. Do not infer a whole mechanism’s feasibility from one hinge. This is a research note, not a change to the simulator.

## Scope

- **Question.** What changes if ORI-KIN's three patterns (single-center vault, double-center vault, pseudo-dome) get panels of finite thickness, and which assumptions does each modelling option need?
- **Baseline.** The current previews assume zero thickness. They do not model contact, thickness, tearing or material properties, and they do not show physical deployability [REPO].
- **Out of scope.** Feasibility claims, structural or material analysis, joint hardware, and choosing a fabrication method. The thesis also leaves these open: it calls for "more detailed research with different thickness options" and says the joints have not been studied in detail [K17, p. 202].

## What the thesis says about thickness

- The thesis analysis assumes zero thickness and perfect hinges, as most engineering studies of rigid origami do [K17, p. 17, p. 42].
- Fig. 2.33 groups joint options as: zero thickness, axis shift, tapered panels, membrane folds, offset panels and rolling joints. It credits Tachi 2011, Edmondson et al. 2014 and Cai 2016c [K17, pp. 42–43]. Tachi coined the term "axis-shift" but credits the thick degree-4 axis-shift vertex to Hoberman's 1988 patent [T11, pp. 1–3].
- **Single-center vault.** Cardboard models were built with the axis-shift method. Triangular patterns folded. Trapezoidal patterns tore at degree-4 vertices, "where when flat folded one side's thickness was more than the other side's" [K17, p. 199]. An earlier passage says the v4 vertices tear and the v6 vertices fold flat under axis shift [K17, p. 57]. Removing the torn joints left the mobility unchanged but changed the loop type: 6-bar spherical became 6-bar double spherical [K17, p. 199]. (p. 84 describes the change differently, as 4-bar to 6-bar loops.)
- **Double-center vault.** In thick models, both triangular and trapezoidal patterns tore at the degree-4 vertices around the apex, where the two folding angles meet. Removing those joints again left the mobility unchanged [K17, p. 200].
- **Pseudo-dome.** The paper model did not tear. The thick model tore at degree-4 vertices around the centre [K17, p. 201]. In RigidOrigami the centre sank. The fix was to turn the offending mountain folds into cut lines. An oculus is suggested as an alternative [K17, p. 141]. Mobility grows with every row, and grows further when the tearing joints are removed [K17, pp. 170, 201].
- The thesis attributes the tears to material thickness, not to a change in mobility [K17, pp. 84, 122].

**Inference:** Tachi notes that axis-shifting an interior vertex usually gives 6 constraints rather than 3, which over-constrains it [T11, pp. 2–3]. That fits the observed tearing but does not prove the cause.

## Options

The columns of the comparison table come from Lang et al.'s Table 1 [L18]. The rows below add what ORI-KIN would need for each option.

| Option | Same kinematics as zero-thickness? | Reaches flat fold (ORI-KIN 100%)? | Any pattern? | Source |
|---|---|---|---|---|
| A. Centred extrusion, untrimmed | Yes (hinges on mid-surface) | No: adjacent solids collide | n/a | [T11, p. 5] |
| B. Bevel / tapered panels | Yes | No: max fold `π − δ` | Yes | [T11, pp. 5–7]; [L18, Table 1] |
| C. Gaps: membrane, offset crease, smooth folds | No (extra hinges / DOF) | Yes | Yes (offset crease: conditions apply) | [Z13]; [KD16]; [L18] |
| D. Axis shift / hinge shift | No (spatial linkage replaces spherical) | Yes | No | [T11, pp. 2–3]; [C15]; [L18] |
| E. Offset panels | Yes | Yes (panels stack) | Yes | [E14]; [E15]; [L18] |
| F. Compliant hinges: strained joint, LET | No (distributed fold, extra DOF) | Yes | Yes | [L18]; [J09] |

### A. Centred extrusion (mid-surface hinges, no trimming)

- **What it is.** Offset the zero-thickness surface by a constant distance on both sides. The hinges stay on the original creases. This is the first step of Tachi's method. Without trimming, "the solids of adjacent facets collide when the origami tries to fold" [T11, p. 5].
- **Assumptions.** The kinematics come straight from the zero-thickness model. Interpenetration is accepted or flagged, not prevented.
- **ORI-KIN fit.** Visual only. All three existing analytical paths [REPO] can be reused. It shows nothing about foldability.

### B. Bevels: tapered panels trimmed by bisecting planes

- **What it is.** Trim each solid by the bisecting planes of the dihedral angles at its edges, sized for each edge's chosen min/max fold angle. Max fold is `π − δ`, never `π`. Projected onto the panel plane, a top-face edge sits `t·cot(δ/2)` from the original edge, so `tan(δ/2) ∝ t`, and packing efficiency drops as `t` grows [T11, pp. 5–7].
- **Assumptions.**
  - Collisions happen only at fold lines. Global collisions between non-adjacent panels need extra cuts along swept planes [T11, p. 7].
  - Panels must be large enough that adjacent offset corners do not merge [T11, p. 7].
  - Vertices that need folds at exactly `π` (singular motions) are excluded [T11, pp. 7–8].
  - Two-ply constant-thickness panels can replace tapered ones when `t`/width is small. Corners are then left open [T11, p. 7].
- **ORI-KIN fit.** The existing solvers can be reused, but 100% (flat-folded) is out of reach. Progress would need a thickness-dependent cap.
- **Pseudo-dome inference:** the segments shrink toward the centre [K17, p. 200], so the smallest central panels probably bound the usable `t`.
- **Convention.** Use total panel thickness `T` in ORI-KIN. The distance to each face of a centred panel is `T/2`. Specify the reference plane before comparing setbacks with [T11]; the two-panel calculation below does not depend on interpreting that paper’s `t`.

### C. Gaps at the fold: membrane, offset crease, smooth folds

- **Membrane.** Panels are joined by a thin membrane. Widening the spacing at valley folds absorbs the thickness. This adds hinge lines and degrees of freedom, and may need edge tension when unfolded [Z13]; [L18, "Membrane Technique"].
- **Offset crease (doubled hinge).** Split each crease in two. Ku and Demaine give conditions on the input pattern for avoiding local self-intersection, and bounds on the maximum thickness [KD16]. Lang et al. rate doubled hinges as not preserving motion [L18, Table 1].
- **Smooth folds.** Folds of nonzero area need a different kinematic model from creased rigid origami [PH16].
- **Assumptions.** The extra DOF must be controlled or accepted. ORI-KIN's triangular vault already has more than one DOF [REPO], and so does the pseudo-dome [K17, p. 201].
- **ORI-KIN fit.** Needs a new mesh with fold strips and a solver that can handle the extra DOF. The analytical paths no longer apply directly.

### D. Axis shift (hinge shift)

- **What it is.** Move the hinge to a panel face: the valley side for a single fold. A single fold or a corrugation without interior vertices then folds from 0 to `π` [T11, p. 2].
- **Interior vertices.**
  - The axes no longer meet at one point, so a vertex is generally over-constrained [T11, pp. 2–3].
  - Hoberman's thick vertex works only for the symmetric (Miura) bird's-foot vertex [T11, p. 3]; [L18].
  - A degree-6 Yoshimura vertex has been thickened in a similar way. De Temmerman, reported in [L18, "Hinge Shift Technique"], is secondary for us.
  - Chen et al. replace spherical vertices with spatial linkages to reproduce the zero-thickness motion [C15]. In Lang et al.'s summary, this generalises the approach to non-symmetric vertices through 4R (Bennett), 5R and 6R linkages [L18].
  - Linkage permutations can avoid self-intersection in networks of such vertices [Y18].
- **Assumptions.** Each vertex type must map to a known mobile spatial linkage, and loop closure must hold across the whole pattern. Lang et al. note that patterns where thickness accumulates, such as Miura-ori, "continue to pose challenges" [L18, Conclusions].
- **ORI-KIN fit.** This is the method the thesis models used [K17, p. 199]. The triangular single-center pattern is Yoshimura-like [K17, p. 56]. ORI-KIN's analytical paths would not carry over; a new linkage solver would be needed.

### E. Offset panels

- **What it is.** All joints stay on one joint plane, the zero-thickness surface, so the kinematics match. Panels are stacked in their stowed order. Each panel gets extensions to the joint plane, with height equal to the summed thickness of the panels in between. Any thickness can be handled, including mixed thicknesses [E14]; [E15].
- **Trade-offs.** It keeps both kinematics and range of motion [M16]. The unfolded state has no flat surface because the offsets protrude [L18, Table 1].
- **Assumptions.** The layer order of the flat-folded state must be known. ORI-KIN does not compute this, and its previews do no collision checks [REPO].
- **ORI-KIN fit.** The existing paths can be reused for motion. A layer-ordering step and per-panel extension geometry would be new.

### F. Compliant hinges

- **What it is.** The strained-joint technique uses the panel material itself as a distributed hinge ("surrogate folds"). The result is monolithic, but rigid single-DOF motion is lost [L18, "Strained Joint Technique"]. LET joints are one planar compliant joint for large rotations, with lower off-axis stiffness [J09]. The thesis also cites rolling joints. They match revolute joints only when link lengths are equal, and the mismatch grows with joint size [CAI16].
- **Simulation.** Bar-and-hinge models put stiffness on fold lines and panels to simulate thin-sheet origami [F17]; [LP17]. They model thin sheets, not thick-panel geometry or contact.
- **ORI-KIN fit.** The XPBD experiment already has compliant signed hinges [REPO]. That compliance is numerical, not calibrated to any material.

## Two-panel example

For two square-ended panels of total thickness `T = 10 mm` rotating about a shared mid-plane axis, a 90° rotation brings the inside corners into contact when each edge is cut back 5 mm. This leaves a 10 mm total gap in the flat sheet. Without the gap, interference starts as soon as the panels move. With a bevel, the same 5 mm setback can be applied only at the inside face, tapering to zero at the axis. Neither treatment allows a finite-width centred panel to fold through 180° without additional changes.

See the [derivation and measured ratios for all three generators](folding-simulation.md#thickness-study-square-edges-and-a-centered-hinge). At 65% progress, the default dome needs more than twice its thickness in local gap. Test whether that would remove the small central panels before designing a membrane to bridge it.

## Validation ladder

Each rung assumes the one before has passed. None of them shows structural adequacy.

| Rung | Check | Shows | Does not show |
|---|---|---|---|
| L0 | Zero-thickness reference paths and existing tests [REPO] | Baseline geometry | Anything about thickness |
| L1 | Two-panel hinge in closed form (section above) | Sign conventions, trim offsets, fold-angle caps | Vertex behaviour |
| L2 | Single vertex: one degree-4 and one degree-6 per pattern; loop closure for option D [C15]; [L18] | Local mobility and local intersection | Global collision, accumulation |
| L3 | Whole pattern, sampled states: pairwise solid intersection | Static clearance at samples | Clearance between samples |
| L4 | Swept or continuous collision along the path [T11, p. 7] | Path clearance for one chosen motion | Other motions of multi-DOF patterns |
| L5 | Compliant model, e.g. bar-and-hinge [F17]; [LP17] | Sensitivity to hinge stiffness | Thick contact; material failure |
| L6 | Physical model, as in the thesis [K17, pp. 199–201] | Observed tearing / binding | Scale effects, loads |

## Assumptions by pattern

### Single-center vault

- Triangular when `h = h_max`, trapezoidal when `h < h_max` [K17, p. 56]. The web generator clamps `h` to `h_max` [REPO: `web-app/src/utils/barrel_vault.ts`].
- **Triangular.** Yoshimura-like [K17, p. 56]. Folded flat in axis-shift cardboard [K17, pp. 57, 199]. More than one DOF; ORI-KIN drives one symmetric path [REPO].
- **Trapezoidal.** Its degree-4 vertices tore under axis shift [K17, p. 199]. A Hoberman-type vertex needs a symmetric bird's foot [T11, p. 3]. **Unchecked:** whether ORI-KIN's trapezoidal vertices are symmetric.
- **Key assumptions.** For B: a per-edge `δ` and a progress cap. For D: a linkage type for each vertex. For E: the stacking order at 100%.

### Double-center vault

- Each arc has `n` segments. The apex uses `α₂` instead of `α₁`, so the apex creases differ from the rest [REPO]; [K17, p. 199].
- In thick models, both pattern types tore at the degree-4 apex vertices [K17, p. 200].
- **Key assumptions.**
  - The apex vertices are not symmetric copies of the others, so symmetric-vertex axis shift [T11, p. 3] does not transfer directly.
  - **Unverified:** whether a non-symmetric linkage synthesis [C15] closes around the apex row.
  - Option B needs separate `δ` caps for apex and non-apex creases.

### Pseudo-dome

- One radial cut plus P0–P1 slits, following thesis Figs. 4.10–4.11 [REPO]; [K17, p. 141]. ORI-KIN shows one symmetric motion of a cut sheet, not all motions [REPO].
- The degree-4 vertices near the centre tore in thick models [K17, pp. 141, 201]. Mobility grows with each row [K17, p. 201].
- **Key assumptions.**
  - Panel size limits the trim for option B [T11, p. 7], and the central panels are smallest [K17, p. 200].
  - Options C, F and the cuts add DOF to a pattern that already has several.
  - An oculus [K17, p. 141] would change the pattern, not just its thickness model.

## Open questions

1. Which option should the next preview prototype? B reuses the solvers but cannot reach 100%. E reaches 100% but needs the stacking order.
2. Are the trapezoidal and apex degree-4 vertices symmetric bird's-foot vertices?

## References

- **[K17]** Karaveli Kartal, A. S. (2017). *Kinematic Design and Analysis of Deployable Vault and Pseudo-Dome Structures Based on Origami Techniques*. PhD thesis, İzmir Institute of Technology. Local copy: [`docs/T001638.pdf`](T001638.pdf). Page numbers are the printed ones.
- **[T11]** Tachi, T. (2011). Rigid-Foldable Thick Origami. In *Origami 5*, pp. 253–263. A K Peters/CRC Press. doi:[10.1201/b10971-24](https://doi.org/10.1201/b10971-24). Author PDF (11 pp.; page numbers above refer to it): <https://origami.c.u-tokyo.ac.jp/~tachi/cg/ThickRigidOrigami_tachi_5OSME.pdf>. The thesis gives pp. 253–264. Crossref also lists a duplicate record, 10.1201/b10971-25, with pp. 267–278 and no author; use -24. Tachi's own citation of Hoberman is US Patent 4,780,344, "Reversibly expandable three-dimensional structure" (1988).
- **[E14]** Edmondson, B. J., Lang, R. J., Magleby, S. P., Howell, L. L. (2014). An Offset Panel Technique for Thick Rigidily [sic] Foldable Origami. *ASME IDETC/CIE 2014*, Vol. 5B, V05BT08A054. doi:[10.1115/DETC2014-35606](https://doi.org/10.1115/DETC2014-35606).
- **[E15]** Edmondson, B. J., Lang, R. J., Morgan, M. R., Magleby, S. P., Howell, L. L. (2015). Thick rigidly foldable structures realized by an offset panel technique. In *Origami⁶*, pp. 149–161. AMS. doi:[10.1090/mbk/095.1/15](https://doi.org/10.1090/mbk/095.1/15). The thesis cites this as 2014.
- **[M16]** Morgan, M. R., Lang, R. J., Magleby, S. P., Howell, L. L. (2016). Towards developing product applications of thick origami using the offset panel technique. *Mechanical Sciences* 7(1), 69–77. doi:[10.5194/ms-7-69-2016](https://doi.org/10.5194/ms-7-69-2016).
- **[C15]** Chen, Y., Peng, R., You, Z. (2015). Origami of thick panels. *Science* 349(6246), 396–400. doi:[10.1126/science.aab2870](https://doi.org/10.1126/science.aab2870).
- **[L18]** Lang, R. J., Tolman, K. A., Crampton, E. B., Magleby, S. P., Howell, L. L. (2018). A Review of Thickness-Accommodation Techniques in Origami-Inspired Engineering. *Applied Mechanics Reviews* 70(1), 010805. doi:[10.1115/1.4039314](https://doi.org/10.1115/1.4039314).
- **[Z13]** Zirbel, S. A., Lang, R. J., Thomson, M. W., Sigel, D. A., Walkemeyer, P. E., Trease, B. P., Magleby, S. P., Howell, L. L. (2013). Accommodating Thickness in Origami-Based Deployable Arrays. *J. Mechanical Design* 135(11), 111005. doi:[10.1115/1.4025372](https://doi.org/10.1115/1.4025372).
- **[KD16]** Ku, J. S., Demaine, E. D. (2016). Folding Flat Crease Patterns With Thick Materials. *J. Mechanisms and Robotics* 8(3), 031003. doi:[10.1115/1.4031954](https://doi.org/10.1115/1.4031954).
- **[PH16]** Peraza Hernandez, E. A., Hartl, D. J., Lagoudas, D. C. (2016). Kinematics of Origami Structures With Smooth Folds. *J. Mechanisms and Robotics* 8(6), 061019. doi:[10.1115/1.4034299](https://doi.org/10.1115/1.4034299).
- **[Y18]** Yellowhorse, A. D., Lang, R. J., Tolman, K. A., Howell, L. L. (2018). Creating Linkage Permutations to Prevent Self-Intersection and Enable Deployable Networks of Thick-Origami. *Scientific Reports* 8, 12936. doi:[10.1038/s41598-018-31180-4](https://doi.org/10.1038/s41598-018-31180-4).
- **[CAI16]** Cai, J. (2016). Kinematic Analysis of Foldable Plate Structures With Rolling Joints. *J. Mechanisms and Robotics* 8(3), 034502. doi:[10.1115/1.4032269](https://doi.org/10.1115/1.4032269).
- **[J09]** Jacobsen, J. O., Chen, G., Howell, L. L., Magleby, S. P. (2009). Lamina Emergent Torsional (LET) Joint. *Mechanism and Machine Theory* 44(11), 2098–2109. doi:[10.1016/j.mechmachtheory.2009.05.015](https://doi.org/10.1016/j.mechmachtheory.2009.05.015).
- **[F17]** Filipov, E. T., Liu, K., Tachi, T., Schenk, M., Paulino, G. H. (2017). Bar and hinge models for scalable analysis of origami. *Int. J. Solids and Structures* 124, 26–45. doi:[10.1016/j.ijsolstr.2017.05.028](https://doi.org/10.1016/j.ijsolstr.2017.05.028).
- **[LP17]** Liu, K., Paulino, G. H. (2017). Nonlinear mechanics of non-rigid origami: an efficient computational approach. *Proc. R. Soc. A* 473(2206), 20170348. doi:[10.1098/rspa.2017.0348](https://doi.org/10.1098/rspa.2017.0348).
- **[REPO]** [`docs/folding-simulation.md`](folding-simulation.md) (Decisions, Limits) and the `web-app/src` files named above.

DOIs, titles, pages and author lists were checked against Crossref. Claims from [T11] were checked against the author PDF. Claims from [L18] come from the ASME full text and the Crossref abstract. Claims from [C15], [E14], [KD16], [Z13], [CAI16], [LP17] and [M16] come from their abstracts only.
