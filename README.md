# STEPsculpt

An offline finishing editor for **STEP CAD solids**. Download
[stepsculpt.html](dist/stepsculpt.html) with GitHub's **Download raw file**
button, then open it in a current WebGL 2 browser. No server or installation.

## Work with a part

1. Open or drop a `.step`/`.stp` file, or load **Test plate** to try the
   angled rim and circular hole.
2. Pick CAD **Edges**, **Vertices** or inspect **Faces** in the view or the list. Click replaces
   the selection; Ctrl/Cmd+click adds; Shift+click removes; Alt+click traces
   a chain. **Extend chain** also works from list selections. Set the
   minimum crease, maximum turn, edge count, reach, branch handling and
   one-way/two-way tracing as needed. Vertex reach starts at the selected
   vertex (whole native edges only), and both directions share one edge
   limit. X-ray can pick edges/vertices through the
   solid; face picks are always the frontmost visible face.
   **Faces** shows actual surface type, area and native boundary wires. Select
   several adjoining faces and choose **Patch perimeter** to select exposed
   outer and hole edges, omitting internal shared edges and parametric seams;
   preview a finish before committing. For a single top face around a bore,
   choose **Inner rims** to select only its hole
   edges, or **Outer boundary** to select its perimeter. Face mode never
   edits a solid directly. The selection inspector displays analytic edge
   lengths and circle radii/diameters, exact vertex-to-vertex distances, and
   acute line or oriented planar-normal angles for matching pairs. Matching
   parallel planes report supporting-plane separation; parallel lines report
   supporting-line offset; pairs of circular edges report center spacing and,
   for parallel axes, axial separation, axis offset and coaxiality. These
   are analytic measurements of supporting geometry, not finite-face clearance.
   Select exactly two faces, edges or vertices, or select one entity and
   **Pin first**, then choose a second entity (any kind). Choose **Measure clearance**
   to query the native minimum distance between the actual trimmed entities,
   with a closest-point pair in model coordinates and a violet witness line,
   endpoint markers and gap label in the viewport. The markers are display-only
   and disappear when selection, scope, preview or model changes. A zero gap includes contact or intersection;
   a witness pair is not a unique solution. Global selection can span bodies.
   For multi-solid STEP files choose a **Selection scope** by native body
   volume. Click, All, boundary transfer and chain extension then target only
   that body's exclusive edges, vertices and faces. By default all parts remain visible;
   other bodies still occlude ordinary picks. **Isolate scoped body** hides other
   bodies and fits the selected body's view, preserving native picks, full CAD
   and STL exports, and the geometry itself. Requires complete exclusive display
   ownership. Remesh retains isolation by native identity; preview temporarily
   shows all bodies, and section inspection or committed geometry changes clear
   isolation. The scoped kernel checks that
   all other solids retain native identity before accepting a candidate.
   Chain diagnostics state why tracing stopped (branch, tangent tie, seam,
   closed ring/loop, angle, crease or configured limit).
   Remeshing retains selection and body scope using unchanged native topology.
   Applying or undoing a geometry edit intentionally clears selection and body scope.
3. Choose a finish and enter millimeters. **Preview** shows the actual
   resulting solid and volume change without committing or changing the STEP
   export. **Apply** commits a single undoable operation.
4. **Export STEP** writes the edited boundary representation (B-rep).
   For printing, the separate **Export preview mesh (STL)** choice writes a
   tessellated binary or ASCII copy. Display detail sets STL tessellation;
   it does not change exported STEP geometry.
   To take one part from an edited multi-solid assembly, select its body
   under **Selection scope** and click **Export scoped body STEP**. This writes
   one native solid in model coordinates (analytic faces and holes retained),
   without removing other bodies, changing history, or changing ordinary
   all-body **Export STEP**. Scoped export is disabled in preview and section
   inspection; exit those views before exporting.

| Finish | Edges | Vertices |
| --- | --- | --- |
| Chamfer | Symmetric bevel or angle bevel with reference face A/B | Flat cutoff across a three-edge straight corner |
| Fillet | Native rolling-ball radius | Rounds the selected corner's incident edges together |
| Flatillet | Not offered | Flat corner cut with a rounded rim |
| Chamfillet | Bevel with rounds on its new shoulders, with independent bevel and radius | Chamfillet on the selected corner's incident edges |

Vertex finishes are CAD operations, not EdgeCraft's literal mesh profiles.
For angled bevels, preview because the reference face depends on the contour.
Use **Fit**, solid/edge display, X-ray, theme, and adjustable picking to inspect
small features. The view selector offers six fixed orthographic axes with
right-drag pan and wheel zoom. **Normal to face** aligns a parallel view to
one selected native planar face (not a curved face or mesh triangle); the
orientation is retained as a view snapshot, rather than tracking later
selections. **Perspective** returns to free orbit. Views, pan, zoom and
Fit are inspection-only; they never change STEP geometry, export or undo.
Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z undo/redo, O opens, F frames.
Open **Native finish history** below Undo/Redo to inspect the recorded
parameters, requested/effective dimensions, selection count and analytic
volume before/after each operation. Choose a retained checkpoint and press
**Restore checkpoint** to move directly to the exact earlier or later
native solid, without rerunning topology-sensitive finishing. Later edits
stay redoable until a new edit. The existing 20-edit capacity bounds both
snapshots and receipts; reopening STEP starts fresh session history.
Selecting a receipt is inspection only and cannot edit CAD geometry.
**Save app** downloads a clean offline copy without the current part.
**Appearance** sets independent interface and viewport palettes. Hover or focus
the question marks for parameter explanations.

**Section inspection** draws a native committed-solid intersection at the chosen X, Y or Z model coordinate (mm). For an inclined part, select exactly one planar CAD face and choose **Use selected planar face**. Enter a signed offset in mm along the native face normal (negative normally moves into an exterior face); the plane is a reference snapshot, not a selection filter, and intersects all bodies. Approximate display bounds help choose the offset. Choosing another face does not silently change the reference; remeshing, editing or opening another model invalidates it. Choose Inspect section to clip one visual half and show the native section curves in cyan; flip the kept side without recomputing. Native curve count and total length are reported; cyan display curves are sampled, and the clipped view is uncapped and is not an edited solid. The native intersection area is reported separately when available. Selection and finishing are disabled until Exit section or a model/plane change. STEP/STL exports still contain the complete solid. The separate **Export section curves STEP** writes the actual native section edges (including analytic circles and straight edges) in model coordinates, not the clipped solid or display polylines. The written curve-only STEP is reimported and checked against the native section before download. Empty, stale, overly complex (>1024 edges) or changed roundtrips are refused. Import it into a CAD tool that accepts STEP curves; STEPsculpt itself requires solid STEP input. Export does not change the history or full-solid STEP.

### Limits

Plain STEP Part 21 files up to 32 MiB. STEP is the only input; use EdgeCraft
when the input is STL or needs mesh welding/repair. Standalone STEP surfaces
and wires are not editable. Product hierarchy, colors, source metadata and
parametric history are not preserved. Complex trims, concave vertex cuts,
and tight blends can fail: an unsuccessful operation does not alter the
committed solid. Mesh segment count is replaced with CAD display detail;
curved STEP surfaces remain analytic where the kernel generates them.

### Rectangular, circular, rounded-rectangle and convex polygon face recess

Choose **Faces**, select one face labelled rectangular, circular, rounded-rectangle or convex polygon recess, enter the
retained border and inward depth, then Preview. The operation leaves a
uniform border and a native flat-bottomed pocket; Apply is one undoable edit.
Works on rotated or opposite-facing hole-free rectangular planar faces or planar disks with a single closed native circular edge, and convex planar rounded rectangles with four equal native quarter-arc corners. The retained border must be smaller than the original rounded corner radius. Also works on single-wire strictly convex polygons with 3–16 straight native sides, such as a clipped-corner enclosure. Every corner must survive the equal-distance support-line inset.
Refuses unsupported curved, concave, irregular, unequal-radius, split-arc or already holed faces, zero-width borders,
breakthrough and hidden void intersections. Other solids stay untouched.
This is not a general offset/shell or arbitrary pocket modeller.

### Split a native body for separate printing

Open **Split native body**, choose the model X, Y or Z normal and an interior
coordinate in millimeters. For more than one solid, first choose the exact
body under Selection scope. **Preview split** checks the native two-component
partition and reports each volume plus the matching planar interface area.
**Apply split** commits only that previewed operation as one undoable history
step. Afterward choose either new body to isolate or export its own STEP/STL
in model coordinates. The full STEP contains both original-material halves;
do not use the full touching-body STL when you intend to print them separately.
No kerf, clearance gap, locating features, or inferred print orientation are
added. One connected native solid on each side and one complete coincident
trimmed planar interface per half are required; tangent, empty, disconnected
or ambiguous cases fail without editing the committed model. Other bodies
remain unchanged. This mode is intentionally not a reusable finish preset.

## Build and test

Run `npm ci && npm run build` with Node.js 24. Output: `dist/stepsculpt.html`.
See [third-party notices](THIRD-PARTY.md).
For embedding in a CAD tool, see the [DOM-free session API](API.md).

- `node tests/split-body.mjs` checks true native axis-plane partition, matching trimmed annular faces, independent exports, history, sibling identity and disconnected refusal. Supply a fixture path to write the assembly for `tests/split-body-browser.cjs <playwright-core directory> <fixture> <Chromium executable>`.
- `node tests/kernel.mjs` checks native geometry, chain tracing, angled
  hole chamfer, corner cutoff, and Flatillet.
- `node tests/bore-match.mjs` checks native same-face bore-pattern extraction, opposite/other body/blind/different diameter exclusion, selection-only behavior and batch finishing. Set `STEP_MATCH_FILE` to create its fixture for `tests/bore-match-browser.cjs`.
- `node tests/bore-batch.mjs` verifies atomic native bolt-pattern finishing, late overlap refusal, single undo and STEP roundtrip.
- `node tests/bore-batch-browser.cjs <playwright-core directory> <Chromium executable> <fixture>` exercises the offline multi-select pattern, preview, undo, redo and export. Generate the fixture with `STEP_BATCH_FILE` while running the native test.
- `node tests/section-face.mjs` verifies the exact tilted and translated bored-section plane, opposite signed native faces, stale/curved/unknown refusals and STEP reimport.
- `node tests/section-face-browser.cjs <playwright-core directory> <Chromium executable>` tests physical planar-face picking, reference snapshot, signed offset, visual flip, unchanged STEP export and remesh invalidation offline.
- `node tests/section.mjs` verifies actual OCCT section curve lengths, bored plate and compound sections, stale/invalid requests, empty section, remesh invariance and STEP reimport.
- `node tests/section-browser.cjs <playwright-core directory> <Chromium executable>` exercises clipped halves, native contour display, editing guards, export, remesh and restored picking offline.
- `node tests/export-section.mjs` checks actual analytic curve-only STEP reimport, model coordinate placement on axis/face/custom planes, compound contours, history and empty/stale refusal.
- `node tests/section-area.mjs` checks true native per-body sectional area, voids, tangent and coplanar cases, inclined planes, overlapping-body sum, bounded refusal and STEP/history immutability.
- `node tests/clearance.mjs` checks native trimmed distances, witness coordinates, scope/revision guards, and untouched history/export.
- `node tests/mixed-clearance.mjs` checks mixed vertex/edge/face extrema, ordered endpoint witnesses, queued-reference copying, refusal and unchanged STEP/history. Set STEP_MIXED_FILE to export the synthetic fixture for tests/mixed-clearance-browser.cjs.
- `node tests/clearance-display.mjs` checks actual OCCT witness presentation, contact semantics, stale revisions and malformed receipts.
- `node tests/orthographic-browser.cjs <playwright-core directory> <Chromium executable>` exercises all axis views, physical edge/vertex picking, native chamfer and an inclined planar normal in the offline application.
- `node tests/clearance-browser.cjs <playwright-core directory> <Chromium executable>` checks native viewport witness, scope, patch perimeter and invalidation in the offline application.
- `node tests/inspection.mjs` checks native analytic face/rim selection, dimensions, revision guards and synthetic printable tray/compound-solid round trips.
- `node tests/polygon-recess.mjs` verifies a clipped-corner native polygon pocket, exact equal-distance border/floor, reimport, rotated/opposite faces, invalid corners and hidden voids.
- `node tests/rounded-recess.mjs` verifies native equal-radius rounded-rectangle pocket, complete analytic border and floor, unequal-radius/void/refusal, rotated/opposite faces and STEP history/export.
- `node tests/circular-recess.mjs` tests native circular pockets, annular border and floor, rejected voids/holes, opposite/rotated faces, scope, and STEP history/export.
- `node tests/thickness.mjs` tests native material-length intervals along a
  line, multiple walls/voids, boundary and stale-input refusals, rotated and
  overlapping separate bodies, read-only history and STEP round trips. Run
  `node tests/thickness-browser.cjs <playwright directory> <Chromium executable>`
  for the offline inspector. Open a section, open **Material thickness along
  normal**, and enter model XYZ (mm). The orange intervals are native material
  along that direction; air gaps stay open. This is not minimum wall thickness
  or the material union of overlapping bodies.
- `node tests/recess.mjs` tests native rectangular pocket, complete border and floor, wrong scope, voids, opposite/rotated faces, and STEP history/export.
- `node tests/history.mjs` checks native complex finishing, direct history restoration, requested/effective clamp, invalid and stale requests, branch behavior, preview isolation, and the 20-edit retention bound. Set STEP_HISTORY_FILE for the synthetic two-body browser fixture; run `node tests/history-browser.cjs <playwright-core directory> <Chrome executable> <fixture>` to qualify the offline UI.
- `node tests/session.mjs` checks independent documents, API lifecycle
  and parallel imports/exports in Node.
- `node tests/browser.cjs <playwright-core directory> <10 mm cube.step> <Chromium executable>`
  exercises the offline app, STEP reimports, selection, preview, history,
  failed-edit recovery and exports. A matching cube is in the
  occt-import-js test package at `test/testfiles/cube-fcstd/cube.step`.

## Development roadmap

See [CAD finishing roadmap](docs/FINISHING-ROADMAP.md) and [qualification journal](docs/FINISHING-WIP.md).

### Bore finishing

Pick 1–16 matching bore edges of equal diameter on one body (one opening
per original bore; each selected end sets direction).
For repeated bolt holes, select one recognized opening and press **Match bores
on face**. It expands to same-diameter and same blind/through-kind openings
on that exact native planar entrance face, not opposite rims, different
faces or other solids. Review and deselect unwanted holes; if more than 16
match, reduce the selection before attempting a batch finish. Selection
alone never edits the solid. Use Ctrl-click or multi-select to adjust
the bolt pattern. Preview shows all cuts at once; Apply
commits one edit and Undo restores all. If a cut interferes with another
finish, void or exterior wall, the entire batch is refused.
**Counterbore** takes outside diameter and local axial depth. **Countersink**
takes outside diameter and full included cone angle, displaying the derived
depth on Preview. **Counterseat** takes outside diameter, straight recess depth
and included angle, cutting both features at once and reporting total axial
depth. All three keep a length of the original straight bore and
refuse invalid stock or interference. Fresh unstepped through bores and
flat-bottom blind holes are supported. Blind holes are recognized only at
their opening, never at their bottom; irregular, intersecting or previously
stepped bores remain unsupported.
**Enlarge bore** is a straight reaming operation: enter the final bore diameter.
The original through-hole exit or flat blind floor depth is preserved. The
batch may include different depths; preview reports a common depth only
when they match. The exact resulting bore is recognized again and can receive a
subsequent native counterseat.
**Reduce bore** is the additive counterpart: enter a smaller, nonzero final
diameter to fuse an exact native annulus into the original open cavity, useful
for resizing an oversize mounting hole before printing. Both straight
through-holes and flat-bottom blind holes keep their original depth. One
solid or a flat compound of solids is supported; the whole batch is refused
if a fill merges or changes another body or the resized lip/depth cannot be
verified. This is an actual solid edit, not a slicer compensation, thread,
or surface coating. New drilling and previously stepped holes remain
unsupported. The operations use native analytic CAD booleans and preserve
unselected solids.

**Shallow blind bore** uses an absolute smaller positive final depth (mm) and retains the native circular diameter and flat floor. It adds precisely the formerly empty bottom interval, not a mesh fill. Select one or more matching straight flat-bottom blind openings of one solid, preview the added volume, then Apply once. Through bores, blocked fills, nested or connected assemblies and non-reducing depths are refused atomically. The resulting native bore can be finished further.

### Centered blind bore

Choose Faces, select one hole-free rectangular, circular or equal-radius rounded-rectangle planar face, then Centered blind bore. Enter final diameter and inward depth in mm. The analytic face center and normal place a native cylindrical blind cut with a flat floor, useful for a centered pilot hole in a boss or enclosure. Preview, apply, undo or save dimension-only presets as usual. A newly drilled rim can be selected for subsequent counterbore, countersink or other supported bore finishing. Breakthrough, hidden voids, nonexclusive bodies, other face shapes and arbitrary placement are deliberately refused.

Run `node tests/center-drill.mjs [fixture.step]` for native checks and `node tests/center-drill-browser.cjs <playwright-core dir> <fixture.step> <Chromium executable>` for offline UI qualification.

### Placed circular pocket

For an offset round seat on a rectangular enclosure panel, choose Faces, select one hole-free rectangular planar face, then **Placed circular pocket**. Use the displayed native face-local U/V axes and center; enter diameter, depth, and signed U/V offsets in millimetres. Hold a positive border. Preview and Apply use the exact native cylinder, independently require a complete flat-bottom floor and a small positive material margin beneath it, and reject hidden voids, other-body contact, and breakthrough. The margin is a numerical geometry witness, not a physical print-strength recommendation. The existing centered mode is unchanged. Run `node tests/placed-drill.mjs [fixture.step]`; optional browser test `tests/placed-drill-browser.cjs` uses the same offline evaluator workflow.

### Native mating-face contact

In **All bodies** view, select **Faces**, then Ctrl-select two planar faces on different bodies in the face list. Body IDs and native normal vectors distinguish even coincident faces. Choose **Measure mating contact**. The tool reports exact trimmed common area, percentage of each selected face covered, and the count of finite contact patches. A complete matching annular split reports full coverage without filling its bore; a partial overlap reports only the shared region. Edge-only or disjoint contact reports zero positive area. A gap, nonopposed face normals, shared ownership, or any positive solid overlap is refused. This is read-only nominal model geometry, not a print-tolerance, minimum wall, clearance, or mechanical fit certificate.

Native focused checks: `node tests/mating-contact.mjs`. This is a verification aid before adding separately designed registration or fastening features; it creates no locating sockets or pins.
