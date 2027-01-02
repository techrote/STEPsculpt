# STEPsculpt finishing roadmap

Retain the existing offline AGPL distribution and true OCCT B-rep editing. Do
not use preview meshes as the source for CAD geometry; every admitted operation
must produce a validated CAD solid and a usable STEP round trip.

- **A — Inspection and selection.** First checkpoint: analytic face/edge
  inspection, native boundary wires, exact simple dimensional measurements,
  guarded selections and remesh preservation. Second checkpoint: native solid
  membership, exclusive scoped selection and guarded scoped operations,
  explicit branch/tie/parametric seam/closed loop diagnostics.
  Finite native mixed face/edge/vertex pair clearance with a revision-scoped
  pin-first reference and orthographic axis/planar
  normal views are implemented and browser-qualified. Axis-plane and native selected-planar-face offset section inspection with
  flip/uncapped clipped viewport and native per-body plane intersection area are implemented. Explicit arbitrary-plane inspection using a normalized custom normal and signed distance
  is implemented. Native read-only directional material interval probe along a line is implemented;
  not a minimum-wall-thickness map. Native-owned body viewport isolation, exact
  scoped picking and display fit are implemented; full STEP/STL exports remain
  complete, and topology-changing edit/section boundaries are explicit. Native pairwise body interference measure now reports positive shared material volume and intersection solid count, separately from clearance. Still
  open: broader large assembly navigation and minimum wall-thickness search.
- **B — Native finishing.** Expand chain/corner coverage, robust rolling-ball
  blends, asymmetric/angled bevels and compound chamfillets/flatillets.
  Preserve committed geometry on failure; define exact failure and fallback
  behavior without silent clamping. Qualify realistically tight concave
  corners and multi-edge closed loops, not just cubes.
- **C — Practical enclosure finishing.** Analytic bore recognition, face/rim
  selection, countersink/counterbore (native straight through and
  flat-bottom blind bores, actual offline UI qualified), combined stepped
  finishing (cylindrical recess plus conical seat), full-depth straight bore
  enlargement preserving through/blind termination (implemented),
  centered blind drilling on rectangular, circular and equal-radius rounded-rectangle faces (implemented), absolute-depth blind bore deepening and shallowing with unchanged diameter/flat floor
  (implemented), atomic matching bolt-pattern
  bore finishing, face-local recess (rectangular, circular, rounded-rectangle and strict straight-edged convex polygon implemented), offset, outer seam
  shadow-lines. Native model-axis split of one scoped body for separate
  printing is implemented with explicit preview, matched interface and volume
  closure; browser acceptance remains outstanding. Native validity, exact dimensions and containment; clearly
  reject unsupported curved/multi-body cases rather than approximating.
- **D — Workflow.** Session finish receipts with requested/effective parameters and
  direct retained native checkpoint restoration are implemented and browser-qualified.
  Versioned parameter-only finish presets, with import/export and fresh
  explicit geometry selection, are implemented and browser-qualified.
  Still open: explicit, safely replayable operations,
  reference reassociation after topology
  changes, import/export handling, tool shortcuts and efficient selection.
  Native curve-only section STEP export (axis, face and custom planes), with
  checked STEP reimport, now supports cross-section reuse in external CAD.
- **E — Fixture and independent qualification.** Original synthetic tray,
  enclosure halves, stepped bosses, planar and curved cutouts, compound
  bodies, difficult corners and sequential changes. Measure dimensions,
  volumes, native validity, components, reimport and failures; record exact
  operator actions, screenshots and source identity.
- **F — Delivery.** Source-built single-file offline evaluator, real browser
  workflow and applicable CI, practical author instructions and limitations.
  No external connection or paid usage required. Hold merge/release until
  separately reviewed and authorized.

Scope tests to the changed use case and retain existing meaningful regressions.
Use analytic shape identity only within the current native document; never
guess a correspondence after split, merge or other topology-changing edits.
