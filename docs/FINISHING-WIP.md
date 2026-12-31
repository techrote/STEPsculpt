# CAD finishing WIP journal

## 2026-12-31 03:01 UTC lane — Stage A checkpoint

Baseline: `896c314303599d0ff6562aafe9ae3b3a03cacc11`, STEPsculpt 0.2.1.
The baseline had an actual native STEP session, edge/vertex selection, geometric
bevels, rolling fillets, corner finishes, greedy tangent/turn chain traversal,
native validation and undo. It had no face selection, actual per-face inspection,
per-hole boundary transfer, pair measurements or revision guarding. Remesh
cleared selection even though native shape geometry was unchanged.

Implementation:
- Face picking maps a frontmost rendered triangle to the native face group.
  Highlight includes its actual face and CAD wire edges; never derive area
  or radius from the mesh. Exact OCCT surface area, plane normals, cylindrical
  radii, circular-edge radius/center and separate outer/inner wire membership.
  Wire edge keys are unordered sets; incomplete wires are not selected.
- Transfer selected face's outer perimeter or all its inner rims to edge
  selection directly, including a single analytic closed-circle rim. Face mode
  is inspection only. The exact native B-rep operation remains unchanged.
- Show selected curve length, diameter, vertex distance, acute straight-edge
  angle, oriented planar-normal angle, selected area and wire count.
- Remesh retains selected native identities from the same unchanged shape.
  Shape-changing operations intentionally clear selection; opt-in revision
  guarding rejects stale or preview keys, rejects any unknown key rather than
  silently editing only a subset. Existing callers may omit the revision.
- Synthetic tray plus a disconnected box proves a local native bore rim can
  be measured and chamfered without selecting unrelated bodies; no user CAD
  data used. No persistent face naming across edits is claimed.

Native verification on Cloud Node 24 + pinned lockfile OCCT WASM:
existing `tests/kernel.mjs` and `tests/session.mjs` PASS; new
`tests/inspection.mjs`: 139 explicit checks plus analytic dimensions and
STEP round trips. Verified cube face groups cover every index exactly once;
plate top cap 1 outer six-edge wire, 1 inner radius-3 circle; tray bore radius
2 at center (10,12,2), two native solids retained after chamfer and independent stock volume exactly preserved;
native chamfer produces a conic surface retaining exact reimport volume.
Preview/stale revisions/invalid selection rejected; committed undo/redo
restored exact volume. Native circle/cylinder data survives tessellation
detail changes. This is a targeted native proof, not arbitrary imported
assemblies or per-body UI qualification.

Next: implement actual body membership and filters, explicit chain ambiguity
readout, and practical per-bore native countersink/counterbore candidates.
Keep exact source boundaries and current owner controls; do not treat measured
diameter as enough information to infer a safe depth or choose a CAD face.

Browser verification: exact rebuilt offline HTML (10,860,498 bytes), Chromium
158.0.8127.0 in independent Cloud headless SwiftShader context. Entire
`tests/browser.cjs` suite passed, including real viewport face click (top
plate surface area 705.7257 mm², one outer and one inner wire), inner rim
transfer (exact diameter 6 mm), preserved selection after remesh, preview
then apply a 0.4-mm chamfer and restore the original volume with Undo. Prior
fixture workflows also passed: import/export and reimport, bevel/fillet/
Chamfillet/Flatillet, chain picking, invalid-import and failed-edit recovery,
STL and saved offline app. Offline request and page-error lists empty. Actual
face-highlight screenshot inspected; rendering shows the selected amber top
surface and both real boundaries. Not a foreground human/DevRig GPU test.

## 2026-12-31 04:01 UTC lane — Stage A body scope and chain diagnostics

Baseline: exact published `9a0e66f187dcecafe90eba9e9d9563cb384b0772`,
tree `39bfd8afb3fb91dff5a633511a0440dbc61ae503`. Native solid topology (not
bounding boxes or tessellation) assigns every rendered edge, face and
vertex all owner keys, and reports per-body exact volume. Single-body
scope excludes shared/unclassified topology from list, viewport picks, All,
boundary transfer and chain tracing. All solids remain visible/exported.
A scoped preview or edit requires the exact committed revision, exclusive
selected keys and a native `IsSame` preservation check for each other
solid. This refuses cases where a builder recreates an otherwise unchanged
solid; no silently approximate reassociation. Remesh retains native body
and selection IDs, shape changes deliberately clear both.

True cylindrical parametric seams use the native two-pcurve test,
not a geometric guess from endpoint coincidence. Seams are diagnostic
stops, while closed analytic rims remain whole-edge selections. Trace
helpers return reasons and actual eligible continuations for branch/tie,
endpoint, angle/crease, reach, limit or closed loop. Vertex forks and
one-way vertex traces without a unique direction do not arbitrarily choose
an edge. Existing array-returning APIs remain available.

Synthetic native fixture: pierced 20×16×5 mm stock plus disconnected
radius-4, height-7 mm cylinder. OCCT extracts two solids, exact volume and
complete exclusive membership on faces/edges/vertices, distinguishes the
real radius-3 bore rims (two faces) from cylindrical seams (one face),
rejects wrong/shared-scope requests and missing/stale scope revision,
preserves the independent cylinder's exact native identity through
scoped preview/apply, commits one undo entry, restores volume and preserves
body IDs across remesh. Abstract controls establish branch, tie, unique
straightest continuation, closed loop and whole ring, seam-blocked, reach,
limit and vertex ambiguity. These are deterministic native/kernel and
pure topology controls, not arbitrary STEP assembly product-tree proof.

Next: practical bore operations (countersink and counterbore), independent
face/rim depth or direction validation and conservative interference
checking. Retain the whole-document guard rather than guessing from mesh.
Browser-specific controls have a separate reproducible body-scope test;
GUI evidence is distinguished from native test evidence.

Additional negative control: an overlapping compound has a separate
0.216 mm³ body intersecting the large cube's corner cutoff. Global preview
actually changes that second body; exclusive-scope preview and edit both
reject and retain two bodies, exact original volume and empty undo history.

Qualification: `tests/body-scope.mjs` PASS (65 explicit checks), existing
`tests/kernel.mjs`, `tests/session.mjs` and `tests/inspection.mjs`
(139 explicit native inspection checks) PASS. Locked standalone rebuild
PASS, 10,866,966 bytes, SHA-256
`614bc8175ca9245871157ca720457d914d97ade4f3c6505fdf36b666c86b5986`.
Source parsing and Git whitespace check PASS. No browser test claim:
Cloud Chromium executable was absent after the workspace reset, standard
browser installation did not complete (HTTP 403), and the independent
DevRig transfer did not complete. The new offline Playwright test is
committed but has not run; first next browser qualification should run
it using the synthetic STEP fixture written with
`STEP_BODY_FILE=body-scope.step node tests/body-scope.mjs`.
