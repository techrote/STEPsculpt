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

## 2026-12-31 05:01 UTC lane — Stage C native through-bore finishing

Baseline `e268327b2f37cc4390df1a556ee8e51463d7b35a`, tree
`0f95333e9117da6f430f3fb8664410ee3bcdeb63`. Added dedicated per-rim
counterbore and countersink preview/apply using a native cylinder or a
native revolved planar profile and OCCT boolean cut, not triangles.
The selected circular inside wire must meet a same-radius cylindrical face
with an opposite complete coaxial planar inner rim. Its oriented planar
normal determines inward direction, and the native rim centers provide
bore length. Detection uses adjacent faces and their native edge sets,
not a scan of unrelated faces for every rim. One rim and current revision
are mandatory, so bosses, seams, blind holes, previously stepped bores,
unknown keys and ambiguous multiple selections cannot silently qualify.
Diameter is the actual outside diameter (not a radial chamfer distance).
Counterbore specifies axial depth; countersink specifies full cone angle,
with derived depth shown in Preview. Native validity, analytic annular
removed volume, exact circular lip, unchanged body count and native IsSame
identity of all unselected solids are required. This is a deliberately
conservative first implementation: combined/stacked stepped bores, arbitrary
blind/multi-contour holes, threaded holes and face-local recesses remain open.

51 new explicit native checks PASS: exact volume of counterbore and
countersink (8 mm plate, 6 mm original bore, 10 mm lip), both selected ends,
90° and 82° included cone angles, a 31° rotated native part, exact independent
body identity, one history entry, undo, preview-only volume, real cylindrical
and conical faces, STEP conical surface and reimport, rejection of stale and
multi-rim selections, wrong body, oversized/deep cutters, exterior-wall
and adjacent-hole interference, blind hole, and unchanged committed model
on failure. Existing 65 body-scope and 139 inspection explicit checks,
legacy kernel and session tests PASS. Locked build and Git whitespace PASS.
Exact standalone 10,873,337 bytes SHA-256
`2da109e4438b17340ef0e91d190b5427441d8d14e240c3e0f23b6d7688b9432a`.

Browser qualification remains OPEN, not a PASS: system Chromium launcher
has no actual executable since cloud reset; normal supported Playwright
pinned shell installation was rejected by provider gateways (403/400).
Extended `tests/body-scope-browser.cjs` with genuine offline control flow,
both distinct bore modes, preview depth, undo, analytic STEP download,
existing native body-scope GUI regression. Syntax check PASS, execution
unrun. Re-run on an authorized installed browser before admission.

## 2026-12-31 06:01 UTC lane - Stage C flat-bottom blind bores

Exact prior draft head b62ee832e9cbecb378619c1e9a234a084a8ea511.
First ran its previously unexecuted offline browser proof on DevRig with the
existing installed Chrome and Playwright. The actual face pick, body scope,
seams, remesh, two-body export/reopen, through-bore counterbore and countersink
passed with no HTTP requests or page errors. No foreground browser used.

Native topology now distinguishes straight through and flat-bottom blind
openings; blind depth is the axial distance between selected opening and a
coaxial native planar disk. The floor must have exactly one complete circular
outer wire, matching disk area, compatible oriented normal, and exclusive
ownership in the same native solid. Floor edges are never opening candidates.
An internal annular shoulder on a stepped bore is refused rather than casually
recognized as a fresh bore: at its outer circular boundary the neighboring
cylindrical/conical wall has an inward radial normal. An exterior round
stock wall has an outward normal and remains eligible. No triangle-based
geometry or world-axis assumptions. Existing conservative volume, lip,
connectivity, original depth and untouched-body checks retained for both
native cutters. Selection facts explicitly show blind versus through.

98 native bore checks PASS (47 additional to prior 51). Actual 6 mm blind
bore with 3 mm original depth: a 10 mm diameter x 1 mm counterbore removes
16*pi mm3, exactly; 90 degree 10 mm countersink uses 2 mm depth and analytically
matching volume. Original floor and separate 8 mm boss retained; preview
does not commit, undo/redo works, exported analytic cone survives STEP
reimport. Rotated 31-degree blind and circular stock positives; wrong
body, floor selection, bottom breakthrough, oversize/wall, drill-point
cone, stepped opening and shoulder controls. Existing 65 body scope and
139 inspection checks and native session/kernel suites PASS. Initial
fixture ownership and literal diameter-sign test errors corrected; these
were test harness problems, not hidden native failures.

Exact rebuilt offline standalone 10,874,852 bytes; two consecutive builds
byte-identical SHA256 0be76699284bc58c0e86c76e47367185c45a3f6d6443dcc9918c331ff43b5335.
DevRig existing installed headless Chrome WebGL software renderer with
network disabled: combined actual prior and new browser regression PASS.
Only the blind opening appears as eligible; oversized depth refused with
stock and empty history unchanged, valid preview reports 1.000 mm and
-50.2655 mm3, apply/undo, then 2.000 mm countersink and analytic STEP
export/reimport. 1250x900 preview visually inspected; both solids retained
and labels/controls legible. Zero page errors and HTTP requests. No actual
human/physical GPU qualification claimed. Raw generated fixture and image
are local reproducibility outputs, not product assets or committed files.

Next: deliberate combined cylindrical recess plus conical seat in one
guarded transaction, with exact retained straight-bore depth and volume,
or face-local recess/offset. Non-flat-bottom, interrupted, pre-stepped and
threaded holes remain unsupported.


### 2026-12-31 07:01 UTC - Combined cylindrical recess + conical seat
Exact predecessor: 2dd6529e3e77bcf2e63896abe5ad353e7e96aca5.
Counterseat now measures straight recess depth and included angle in one edit;
a native revolved polygon cutter keeps the original cylindrical bore below the
seat. Native shape validity, component count, untouched independent body
identity, the analytic removed volume and shared full circular boundaries
between the cylindrical recess, cone and retained bore are required.
An important kernel detail: a transition circle may be split at mismatched
surface seams; require shared circular arcs whose lengths sum to a complete
circumference, with closed native endpoint incidence, rather than rejecting
a legitimate analytic transition merely because it has two edge IDs.

Native bore suite: 135 checks (previous 98), including through and flat-bottom
blind, rotated blind, wrong body, stale revision, neighbor interference, invalid
size/angle/depth, preview and atomic undo/redo with STEP export/reimport.
Inspection 139 and body scope 65 checks, kernel and session suites also PASS.
DevRig isolated installed Chrome headless offline: existing scope/through/blind
tests and combined counterseat PASS; zero HTTP requests and page errors.
Real UI preview of diameter 10 mm, 0.4 mm cylindrical recess and 90 degree
included angle on diameter 6 mm, 3 mm deep blind hole reports total 2.400 mm
and -66.1829 mm3. Screenshot inspected, both solids retained. Single undo
restores stock, exported STEP reopens with identical reported volume. No
human/GPU or arbitrary threaded, pre-stepped or irregular bore qualification.
Two exact offline builds were byte-identical: 10,876,833 bytes, SHA256
7651bf0e1eeb4edb85d17f06e28bd9486d811ce3e608bffad56030fe52e263a9.

Next: guarded face-local recess / offset with select-and-preview controls.

### 2026-12-31 08:01 UTC - Guarded rectangular face recess
Exact predecessor: 36d0b0173c7db2b11fc08cc557ee998b1d849192.

Native rectangular-face recess adds a meaningful wall relief/pocket step for
printable cases. Eligibility comes from four complete connected native
straight edges, orthogonality, coplanarity, analytic area, a hole-free
single outer boundary, and exclusive solid ownership. The retained border
is equal on all sides; depth follows the native inward face normal.
Builds a B-rep prism cutter, not a display mesh. Every candidate must have a
valid solid, unchanged other-solid identity and body count, exactly the
expected removal volume, and native complete outer/inner border plus flat
bottom at the requested depth on the same body. A through cut that removes
exact expected volume still refuses because there is no retained floor.
This is not a general face offset, arbitrary pocket, shell or threaded tool.

44 new native checks PASS: 30×22×8 mm stock with 3 mm border and 2 mm
depth removes exactly 768 mm³; separate cylinder retained. Preview is
noncommitting, single undo/redo and analytic STEP reimport reproduce geometry.
Rotated and opposite-facing native planes pass. Wrong scope, stale revision,
multiple faces, oversize/zero/negative inputs, holed face, hidden internal
bore intersection and breakthrough refused. Existing kernel, session,
139 inspection, 65 body-scope and 135 bore checks PASS.

Actual installed DevRig Chrome (isolated headless offline software WebGL)
passed the normal visible top-face selection/eligibility, exact-depth
preview, breakthrough refusal, preview cancellation, apply, one undo/redo,
STEP reimport and return to edge finishing; zero external HTTP requests
or page errors. Native 1250×900 preview inspected: a visible flat-bottomed
pocket with surrounding border and retained independent round solid. Not
human testing or physical GPU performance. Cloud Chromium wrapper missing
its binary, so DevRig was used instead. Linux standalone rebuilt byte
identically twice: 10,881,960 bytes, SHA256
3bbb810738698fa9f550bd5280aa92c321d27e7d81a707bb6d641b9d5ec2037d.
DevRig Windows same-source build differs in compressed WASM stream; exact
decoded WASM (a9335919fa64bfeaee3e241d3139ad134022682429c6688e20d8ca12093d33d9),
worker JS and UI module hashes match Linux. Browser proves those runtime
bytes, not a byte-identical cross-platform HTML. Synthetic test fixture
and screenshot intentionally not distributed as product sources.

Next: a useful bounded additional face shape (e.g. native circular
flat-disk recess), or editable rounded pocket corners; retain conservative
boundary/depth/void and independent-solid checks. General arbitrary trims,
preexisting holed faces and nonrectangular pockets remain unsupported.

## 2026-12-31 09:01 — native circular planar face recess

Parent: d40df97f5229968157fc19f3a1f60d32457945dc.
The existing rectangular operation is unchanged. Faces with one complete
native closed CIRCLE wire, exclusive body membership and consistent disk
area now expose circularRecess (center and radius); UI labels the shape
explicitly. The same retained-border and inward-depth controls build a
native cylinder, not displaced display vertices. A result must preserve
other solid identities, body count and exact removed volume, and prove
concentric outer/inner rim circles and a native planar circular floor
on the same body, at the intended depth. Preview is non-mutating; failed
operations do not enter history. No arbitrary face offsets, rounded
rectangles, split-circle arcs, ellipses, pre-holed or curved surfaces.

Native qualification: 53 circular checks including rotated/opposite
faces, invalid revision/scope/border/depth, independent solids, hidden
void, hole, cylindrical side, elliptical and two-edge split-circle
refusal; exact expected volume, retained rim and floor, preview, undo,
redo and STEP reimport. Existing kernel/session, 139 inspection, 65 body
scope/chain, 135 bore and 44 rectangular recess controls passed.
Two independent builds yielded byte-identical standalone HTML,
10,884,249 bytes SHA256
849044992fc75ff0be85a380c735e652b10f40cd468de40d2c8c6a8c68408cd8.

Actual DevRig installed Chrome headless offline tested those exact HTML
bytes (SHA checked after transfer), rejecting curved face/breakthrough,
previewing a 3 mm retained border and 2 mm inward depth with
-508.9380 mm³ volume change, cancelling, applying atomically, undo/redo,
STEP download/reimport and returning to edge selection. No HTTP requests
or page errors. Inspected 1250x900 capture: continuous annular border,
visible flat floor, untouched separate box. Synthetic test fixture and
capture remain receipts, not product assets. This is not human or GPU
performance qualification.

Next options: independently prove native rounded-rectangle inset with
strict equal radial corner reduction if analytically bounded, or improve
edge-chain selection/diagnostics on compound imported bodies. No general
arbitrary-face claim.

## 2026-12-31 10:01 — native equal-radius rounded-rectangle face recess

Parent: 0def8a0d79f22b4b38dfd05cd9e5d66b0fbf533d.
The existing rectangular and circular operations remain intact. A new
`roundedRecess` inspection record recognizes only one complete, convex
planar rounded-rectangle boundary: four LINE sides and four native CIRCLE
quarter arcs of one positive radius, connected alternating at eight native
junctions. Each native endpoint, arc center, edge length and analytic face
area must agree with the recovered local rectangle. No mesh bounds or
triangle deformation. The cutter is a native closed wire of lines and
three-point circular arcs extruded inward. Its radius is reduced by the
positive retained border, which must remain smaller than the original
corner radius. The resulting solid must preserve other body identities and
body count, exact expected removed volume, both complete analytic rounded
wires of the retained border, and an eligible planar floor at the requested
depth on the same body.

Native qualification: 77 new assertions with a 30 × 22 × 8 mm filleted
stock fixture made independently using native edge fillets, radius 5 mm,
plus independent box. A 2 mm border and 2 mm inward cut produces
26 × 18 mm floor, radius 3 mm, volume loss 920.5487 mm³. Rotated and
opposite-facing cases, malformed/stale/wrong-scope/depth/oversize requests,
hidden void, hole, curved side and unequal-radius same-edge-count refusal,
exact rounded rim/floor, preview nonmutation, undo/redo and STEP roundtrip.
Relevant earlier suites passed: rectangular 44, circular 53, bore 135,
inspection 139 plus analytic dimensions and STEP roundtrips, body-scope
65, independent session lifecycle and native kernel tests. Two
independent builds yielded identical standalone HTML, 10,889,855 bytes,
SHA256 6f048c40e5357adeafd23316832d44667dfc810e4d10ad859d2baeb1b5c9156b.

Actual DevRig installed Chrome headless with software WebGL and offline
mode exercised those exact HTML bytes (digest independently verified):
rounded face eligibility, curved-face and breakthrough refusal, Preview
showed -920.5487 mm³ at 2 mm depth; preview cancel, apply, atomic undo/redo,
STEP download/reimport and return to edge selection. No HTTP requests or
page errors. Inspected the 1250 × 900 capture: dark native side edge lines,
even continuous rounded border, flat floor and visually unchanged separate
box. Native volume and topology checks are independent of rendered
appearance. This is a synthetic source-matched test, not physical human
input, hardware FPS, or a general face offset implementation.

Next: practical compound-body chain diagnostics or selection/usability
improvements. Unequal/split corner radii, arbitrary irregular boundaries,
existing holes or radius-consuming insets remain deliberately unsupported.

## Supporting-geometry inspection

Added analytic comparisons useful when inspecting wall thickness, parallel
rails and bore alignment. OCCT plane origins and circle axis directions
are exported with current native topology. Selection pair calculations
report supporting-plane separation and coplanarity, supporting-line offset
and collinearity, plus circle center distance, axial separation and axis
offset when circle axes are parallel (coaxiality where applicable). These
statements describe infinite supporting geometry, not finite clearance,
material thickness or mating interference. Nonparallel pairs do not invent
a separation. All inspection reads remain non-mutating; body scope,
revision guards, native edits and history are unchanged.

Native inspection passed 156 explicit checks plus analytic dimensions and
STEP roundtrips, including 15 mm plane separation, 22 mm line offset,
8 mm coaxial bore spacing, coplanar faces in distinct bodies, 10 mm plane
separation across bodies, remesh retention and STEP reimport. Existing
body-scope/chain suite passed 65 checks and session tests verified two
independent sessions, distinct vertex finishes and concurrent STEP
roundtrips. Two builds produced identical 10,891,199-byte standalone HTML,
SHA256 0b2c7d8b7abb805bc3625ff06e15573ea3b0c8856dbddf7a333b19ce7edfa37e.
Cloud Chromium launcher was present but its executable was absent, so
qualification ran on DevRig installed Chrome instead (independent digest
verification, headless offline, software WebGL). The complete
tests/browser.cjs regression passed: two-face 15 mm supporting-plane
measurement, two bore rims measuring 8 mm axial separation/zero axis
offset, persistent pair selection after remesh, viewport picking, chain,
chamfer/fillet/chamfillet/Flatillet, revision-safe preview and history,
failure rollback, analytic STEP download/reimport, STL and Save App. No
HTTP requests or page errors were recorded. This is automated browser
qualification with synthetic stock, not human manual play.

## 2026-12-31 13:01 — exact vertex-chain reach and shared edge budget

Base 73312cb1ab39a791eecd8566057eafe29cb8f033. Vertex extension previously
delegated each direction to the edge-seeded tracer: the first whole edge
was automatically included and its length was halved for reach, with each
arm receiving a separate edge limit and the selected vertex count capped
after traversal. Reproduced on the stock helper: a 6 mm first edge with
reach 5.99 mm erroneously selects its far vertex. This can unintentionally
extend a subsequent vertex finish to another corner.

Vertex tracing now starts accumulated native path length at the selected
vertex, tests the whole first/next edge before admitting its far endpoint,
and shares a single visited-edge budget across both directions. Cycles stop
when they return to an already selected vertex; a closing edge counts
toward the budget without duplicating a vertex. Branch and equal-tangent
refusals, seam and crease exclusions retain the same candidate ranking;
invalid/unmapped endpoints refuse rather than jumping across topology.
Edge-seeded selection retains its existing midpoint convention and seed.
The existing UI chain-diagnostic display uses the same reasons.

34 pure controls passed (including existing edge convention; exact stock
failure reproduced). The native body-scope suite passed 77 assertions
(previously 65): synthetic bored solid with separate boss, actual B-rep
line and vertex IDs, explicitly isolated one-edge graph for threshold
proof, denied reach selects only original vertex; native preview, commit,
undo, supported remesh and identity retention agree. The native kernel
and concurrent two-session/STEP-roundtrip suites also passed. This is
actual OCCT WASM under Node 24.24.0, not a Windows/Desktop or human GUI
claim. Cloud Chromium launcher is present but its actual executable is
absent; no DevRig foreground/GPU access or browser qualification was
attempted.

Two independent builds using the exact npm lockfile produced identical
standalone output. The digest and file size are recorded below after the
final build. No engine geometry changes or new dependencies.

Final standalone: 10891993 bytes; SHA256 eb70f7890b7341dc904b366a3c695bc543a16ae0e815389f5a63ea7bf0819781; duplicate build identical.

### 2026-12-31 — finite native clearance

Existing inspection measured supporting planes/lines and circle axes, not the
actual trimmed distances. Two coplanar but disjoint box faces therefore gave
zero plane separation although their finite edges are 3 mm apart. Added a
guarded read-only OCCT BRepExtrema_DistShapeShape query with one closest-point
pair, native returned witness count, current revision and optional exclusive
body scope. The UI has an explicit Measure clearance button for two same-kind
entities; results clear on selection/preview/model change. No mesh approximation
or history entry; zero represents contact, not penetration depth. Mixed
selection kinds and stale/unknown/duplicate/out-of-scope selections are refused.

27 focused actual OCCT WASM assertions passed: disjoint coplanar faces, collinear
finite edges and vertices with 3 mm gap, touching adjacent faces (zero), two
circular rims 8 mm apart, witness coordinates, scope/revision guards, quality
remesh, zero undo/redo entries and exported/reloaded compound geometry.
All ten DOM-free native/pure test files passed, including 170 retained native
inspection controls, 135 bore, 77 body-scope, 77 rounded recess, 53 circular
recess, 44 recess, 34 vertex chain, native kernel and concurrent sessions.
Both exact locked offline builds yielded 10,896,126 bytes, SHA-256
05dee72f9b627913f77504e33b17e2c65076f32fd261cca382597d171694cbd7.
No added dependency. Browser GUI/Windows qualification not performed; cloud
native-WASM checks do not certify the interactive UI.

### 2026-12-31 — visible native clearance witness

On parent 81275615f34dc74924423b551498cfdfbf9adaa6, actual finite
clearance is now visible directly on the object: violet point markers,
a segment and viewport distance label, derived only from the native
closest-point pair. Zero distance displays contact/intersection rather
than falsely showing penetration depth; multiple solutions remain explicit.
Stale receipts, invalid coordinates and selection/scope/preview/model changes
remove the witness. Rendering is separate from model geometry, picking,
export and undo history; no geometry or dependency changes.

Native tests: 27/27 clearance, 170/170 inspection, 26/26 witness
presentation (actual OCCT disjoint and touching-box receipts, malformed
controls, revision/remesh and history). The targeted offline browser
regression was authored and syntax-checked; launch failed before any UI
interaction because the cloud Chromium executable was missing
(/usr/lib/chromium/chromium, exit 127). Two DevRig attachment attempts
also returned not_found. Browser qualification remains outstanding.

Two locked standalone builds produced identical 10,897,776-byte HTML,
SHA256 b001322f52670ebcb53c68529f12fdcddaab2d47360411353d88b6e9057d9819.

### 2026-12-31 — offline browser qualification: measured patch to exported solid

Exact parent c00b20dee1944b5d67d5f8713063a806ca759b81, standalone
SHA256 b001322f52670ebcb53c68529f12fdcddaab2d47360411353d88b6e9057d9819.
Pinned Playwright Core 1.56.1 and its official Chromium 141.0.7390.37
headless shell (build 1194) successfully ran the extended
`tests/clearance-browser.cjs` on the actual standalone file, offline at
1250 × 900. The full Chromium binary's process-singleton socket is denied
by this CloudPC; the official headless shell is supported and worked.

Two independent 4 mm cubes with a 3 mm separation: coplanar supporting
planes read zero, but finite clearance correctly reads 3 mm and shows
the violet witness segment and distance. Actual viewport clicks,
including Ctrl-click, selected the first cube's adjacent top/front faces;
contact read zero (not penetration); patch perimeter selected exactly six
edges, excluding the shared seam. The 0.25 mm chamfer preview removed
0.7187 mm³ in its prediction while retaining the 128 mm³ stock metric
and empty undo history. Dismissal left the solid untouched. Applying
produced 36 CAD edges, two bodies, 127.2813 mm³ displayed. Exported STEP
reimported as 127.2812 mm³ (one last displayed digit at a rounding tie);
an independent direct OCCT session verified that the untouched second
body retained 64 mm³ within 1e-6 mm³. Undo restored exact stock; redo
restored the edited metric. Export/reopen preserved topology and volume
to one displayed unit. Closed-shell perimeter was disabled; remeshing,
selection changes, and model replacement invalidated prior witnesses.
The complete augmented browser regression passed without page errors or
HTTP requests. Both gap and chamfer-preview screenshots were inspected.

No production source, dependency, licence, or standalone change. This is
actual Chromium headless UI qualification, not Windows/device qualification.

### 2026-12-31 — fixed orthographic and analytic face-normal inspection

Parent `e3df7f041c17ccf54cfe4711903e18ad435ac46c`. Parallel camera views
(+/- model axes and one selected native planar normal) keep their exact
orientation during pan and zoom; the latter remains a snapshot after a
selection change. Fit uses the shorter viewport dimension, clears residual
OrbitControls damping, and preserves the chosen orthographic direction.
Orthographic picking compares depths along the actual ray, rather than
Euclidean distance from the central camera (which can incorrectly reject
visible off-axis vertices). Perspective orbit remains unchanged. View-only
state never travels to the native CAD session or alters an export/history.

Pinned existing Playwright Core 1.56.1 and Chromium 141.0.7390.37 headless
shell (1194), offline `file:` page, 1250x900 and 780x720: the new test
clicked the physical center of all six exterior faces of a 12x8x4 mm box,
selected a visible off-axis vertex and edge via actual viewport input,
previewed/applied a native 0.25 mm chamfer and undid it, then selected and
looked perpendicular to a 35-degree tilted plane (normal approximately
[0.5736,0,0.8192]). Ordinary right-drag and wheel zoom followed by Fit
restored the center pick; export directly reimported with one body, six
faces and 384 mm³ within 1e-6. The tilted-face screenshot was visually
inspected. No page errors or HTTP requests. Existing clearance/perimeter
browser regression passed again on the exact final standalone (including
perspective physical picks, native witnesses, edit history and STEP
roundtrip). Native inspection (170 checks plus round trips), clearance
(27), and clearance-presentation (26) passed. Full Chromium binary launch
failed on the existing CloudPC process-singleton socket restriction;
the pinned official headless shell succeeded without external access.
Two independent `npm run build` outputs compared byte-for-byte identical:
10,899,836 bytes, SHA256 `8e5da258f21c9928f641bc7ebbc5fbbae064297b5039a5ba2d0b0222b0c6e5d8`.
No CAD kernel/dependency/license change. Section slicing and Windows
interactive qualification are still open; no claim of native sectioning.

### 2026-12-31 — native axis-plane section inspection

Parent `21dd13cd72dfb70a4dc1163715cc9c64c5c0709b`, tree
`548530f21a30b44200f991598f769c386f0cf859`. Instead of treating triangles
as CAD, `BRepAlgoAPI_Section` intersects the committed native shape with
an analytic infinite axis plane. Native edge kinds and lengths are
reported; paired sampled curve segments supply a cyan display overlay.
The X/Y/Z coordinate, default midpoint, flip and uncapped one-sided
visual clipping support inspection of bore interiors. No face cap,
enclosed section area, arbitrary inclined plane, measurement of thickness,
new selectable edge or model edit is claimed. Picking and finishing are
disabled while sectioned; exiting, changing plane or replacing the
model clears the slice. STEP/STL keep full committed geometry; scope and
revision remain conservative. No dependencies or licensing changed.

Native WASM fixture **25/25**: 12×8×4 plate with Ø4 through bore,
Z=0 section five analytic edges including one native circle, total
52.5663706 mm; X=0 eight edges, total 24 mm; separate two-box section
eight edges, 32 mm; empty section, nonfinite/stale refusals, exact
native curve coordinates, no history events, remesh invariant, STEP
round-trip. Retained native inspection **170**, finite clearance **27**
and witness presentation **26** checks passed.

Actual offline Chromium 141.0.7390.0 headless with Playwright Core 1.57.0:
native bored-plate upload, Z/X section, opposite visible halves (both
screenshots inspected), actual viewport clicks refused during inspection,
ordinary selection/finish controls disabled, stock volume/history
unchanged, exported complete STEP independently reimported to identical
volume and face count, empty section, remesh invalidation, exit and
physical viewport face picking restored. Zero page errors and HTTP
requests. Two exact locked standalone builds identical, 10,904,882 bytes;
SHA256 `5b792b2fbf0b712bfeb6f79b00e6ed75e819a2c8fc33e64c40d4006383760783`.
Cloud-native WASM and real headless browser qualification; Windows
interactive qualification remains separate.

### 2026-12-31 — native signed offset from a selected planar face

Parent `67158e60b4d52500eda417248264363f72411dcb`, tree
`848bece29f5c6548a732e928dec89f9a3f9be6e0`. Inspect an inclined
or translated part without rotating or editing it into a world-axis
orientation. Selected planar face key plus committed revision defines
the exact analytic supporting plane. Offset is signed millimeters along
the face's native normal; the returned normalized normal and signed
coordinate define the clipping plane in actual model coordinates.
The face key is a reference, not a body restriction: full-model native
section curves remain useful across adjacent parts. Reject unknown,
non-planar, mixed axis/face requests, nonfinite, stale or unsupported
coordinates. The reference is an explicit snapshot, not implicitly
replaced by subsequent selection. Any new model revision, including
display remesh, clears the face reference before it can be used again;
ordinary X/Y/Z inspection remains. Approximate projected display bounds
are guidance only, not a CAD measurement. No cap, thickness, area,
arbitrarily parameterized plane, geometry mutation or persistent topology
identity claim.

Native OCCT WASM **163/163** tilted/translated section checks: 12×8×4
plate with Ø4 through bore, rotated 35 degrees about Y and translated
[14,-7,9]. Offset -2 from native exterior inclined plane produces five
actual edges with total length 52.5663706 mm, circle length 4π, all rendered
segment endpoints lie on the signed analytic plane within 1e-5 mm.
Opposite support has reversed normal and same midsection; outside plane
empty; curved, unknown, stale and mixed-axis/face requests refused.
Native remesh and full STEP export/reimport retain volume and faces.
Retained axis section 25/25, native inspection 170, clearance 27 and
witness presentation 26 passed.

Actual offline Chromium 141.0.7390.0 / Playwright Core 1.57.0:
physical viewport selection of the synthetic inclined planar face,
explicit native reference snapshot, subsequent curved-face selection
does not change the reference, signed -2 offset returns five native
curves and 52.5664 mm, ordinary selection/finishing guards, both actual
clipped half screenshots visually inspected, outside section empty,
axis switches preserve the revision-local reference, export independent
native reimport retains full solid, remesh clears face reference and
restores axis/picking, curved face refuses a new reference. Zero page
errors and HTTP requests. Retained axes section browser workflow also
passed. Two locked source builds byte-identical, 10,907,876 bytes;
SHA256 `e91ba1168be6403557b987e706447888558f82a0c1fbd9f3a6edc5f4d3ef0199`.
No dependencies, licensing, actual private CAD, or Windows interactive
qualification.

### 2026-12-31 — native sectional region area

Parent `d4d27d195eb8a0c2251e189ca6c7d9fb9fdd5cd4`, tree
`97bd32e90413428c75deee2117f8cf96099330b4`. The original section
returned native curve lengths but did not measure enclosed material.
An independent non-destructive OCCT BRepAlgoAPI_Common against a
bounded analytic planar face returns the actual trimmed sectional
faces of each native solid. The face's conservative square covers
the projected exact native B-rep bounding box, not the display mesh;
its origin is at the projected model center. Native result topology,
plane, finite positive surface area, current body IDs and summed area
are verified. Holes and multiple disjoint sectional faces are native,
not inferred from tessellated curve samples. Each body is measured
separately: sum counts overlapping bodies separately, not a union.
A tangent line/point can have zero area; coplanar exterior surface
contact can have area but not thickness. The native face count is
not a connected-component count. Bound area operation to 32 bodies /
4096 native region faces. If any member fails, refuse the area receipt
and retain prior ordinary curve-only inspection, never report a
partial sum. No display cap, thickness, selection key, edit, history
entry, or alteration of retained full STEP/STL is introduced.

Native OCCT WASM, Node24.24.0, exact locked npm dependencies:
**72/72** region checks. The 12×8×4 bored plate with Ø4 through hole
has Z=0 area 83.43362938564 mm², X=0 two native faces totaling 16 mm²;
coplanar exterior area 83.43362938564 mm²; outside 0 and cylindrical
tangency 0 with native curves retained. Tilted translated specimen
(1400,-700,900) and remesh preserve the area; complete STEP roundtrip
preserves original body, volume and face count, and no undo entry.
Compound separate intersected bodies 16+16 with third off-plane 0;
overlapping bodies intentionally sum to 32 rather than union 24.
33-body area refusal retains 132 native edges and length 132.
Retained native axis 25, inclined 163, inspection 170, clearance 27,
witness presentation 26, and independent sessions/STEP roundtrips passed.

Two independent cloud source builds byte-identical: 10,912,443
bytes, SHA256 `01bca65f432f903ac30ea4178c276d06cf161687fcd9196d07a02733d7ecef4b`.
The cloud official browser-shell download was unavailable (HTTP 403/400);
the prior independently installed DevRig Chrome enabled a private
Windows qualification instead. Source checkout exact parent, source
patch and locked packages independently verified. Its HTML template
used checkout CRLF; after LF normalization, generated artifact had
equal length but a different gzip platform byte (0x0a Windows vs
0x03 Linux). Changing **only** that gzip metadata byte in the isolated
test artifact reproduced the exact cloud SHA256. No production build
script changes; cross-platform fresh builds without normalization
are not claimed to be byte-identical.

Actual DevRig Chrome 159.0.8154.113, Playwright Core 1.66.1, headless
offline file, 1250×900. The exact-hash HTML passed ordinary section
controls on bored stock: 83.4336 mm² Z, 16.0000 X, outside 0.0000,
flipped halves visually distinct, editing/picking guards, full
independently reimported STEP, remesh invalidation, restored viewport
selection. Separate two-box STEP uploaded through ordinary UI:
32.0000 mm² total, explicit overlap caveat and Body 1/2 each 16.0000.
Both full screenshots reviewed; the cyan contours and native area
label are clear without a display cap. Zero page errors or HTTP
requests. Private software-rendered browser only, no human manual UI,
owner foreground or hardware FPS claim. Screenshot SHA256:
bored `710c9e94dc7d0abb56b4f7fd5f32f620369bc68e5dc0523a727d07619b7a1454`,
compound `c1891b637ed930af195f3a4253bb767a177b87828ada1bd97b0c3002a57b10f7`.
No dependency, kernel package or license change. Next: section
thickness remains separate, or scoped region selection/measurement
workflow with explicit native ownership.


### 2026-12-31 — atomic matching bore pattern finishing

Parent `cb9491c430f65adc10543d0b7e518edb7114d461`, tree `ba700927a9efe9d517cdf89f8ab1ae5a5dabb059`. Native Counterbore, Countersink and
Counterseat now accept 1–16 distinct opening rims of equal original
shaft diameter, belonging exclusively to one body, with one opening
per original bore. The selected end defines each inward native axis.
The 16-opening cap bounds a single edit. Mixed diameter, mixed body,
duplicate, unknown, opposite end of the same shaft, stale revision and
invalid depths are refused. This is explicit selection, not automatic
fastener recognition or a thread catalogue.

All plans reference the original committed revision. Successive native
cuts are staged on an isolated candidate, each checked for native B-rep
validity, unchanged original unselected bodies, same body count and
expected analytic removed volume. Final native lip circles (and both
Counterseat shoulder rings) are verified for every opening. A late
overlap, nearby void or exterior wall breach discards all staged cuts;
no partial commit or history entry is added. One successful preview,
apply, undo or redo covers the entire chosen pattern. UI disables
mixed diameters/bodies and reports the selected bore count in preview
and commit. The kernel is authoritative for geometric refusal.

Native OCCT WASM (Node 24.21.0; locked dependency manifest unchanged)
passed **73/73** new batch assertions and **135/135** retained bore
assertions in 6.685 seconds combined. Four Ø4 shafts in 6 mm stock,
Ø8.2 Counterseat, 0.4 mm cylindrical recess + 90° included cone,
2.5 mm total depth: 214.0179 mm³ removed, all four lip/shoulder/lower
rings measured; independent second solid and mismatched central bore
preserved. Both simple batch modes pass. Each of two neighboring lips
passes separately; the overlapping pair refuses both preview and commit,
with original shape, undo/redo and full STEP retained. A 17-opening
pattern refuses; the 16-opening subset correctly commits in one
transaction with a spare unmodified opening and exact undo. Successful
edit/redo and full native STEP reimport preserve analytic geometry and
volume. No pre-stepped or irregular hole support added.

Actual DevRig Chrome 159.0.8154.113 and Playwright Core 1.66.1,
offline file, headless software rendering, 1250×900: ordinary list
multi-selection refused mismatched diameter and body, displayed four
native seats on one preview, canceled unchanged, applied, undid/redid
as one edit, exported and independently reimported full STEP to exact
volume and unchanged independent body. Screenshot reviewed:
`f639477db01245e01fc64980c6419a2ff51f7b8a78968c04f5b31b1f3fbe8ae0`. Zero page errors or HTTP requests. No human foreground
or physical fitting claim.

The build now canonicalizes template LF and gzip OS metadata (only the
header byte; payload unchanged), addressing the earlier known Windows
versus Linux metadata discrepancy. Two independent exact local builds
were byte-identical, 10,914,497 bytes, SHA256 `ebfdd6591a2e07ebd11443892044a1075d46e5dfc79f12f29c1814603c8fad8a`.
Actual cross-OS build equality has not been independently tested; no
dependency/kernel/license change or unrelated project alteration.


### 2027-01-01 - mixed native topology clearance

Exact parent 289b4a00acb884fe3de2a50c71fdb304e1ab113d. For practical
enclosure fit, take a native trimmed vertex, edge or face as the first
reference, then compare it with any different or same entity kind.
Previously two same-kind selections were required. Each endpoint resolves
in its own CAD topology collection, not the viewport mesh. The new
revision-scoped Pin first / Unpin controls retain the first reference while
switching target kind or selecting another endpoint. Duplicate, unknown,
stale, ambiguous dual syntax and out-of-scope requests fail without a
history event. Remesh, document replacement, undo/redo and body-scope
changes discard the reference. Native extrema returns ordered points and
the existing purple witness; no approximate supporting-plane measurement.

Actual locked OCCT WASM: 30 native mixed assertions plus 27 retained
same-kind clearance assertions passed. Two disjoint synthetic boxes:
vertex-to-face finite distance sqrt(14) mm (3.7416574 mm in display;
not supporting-plane gap of 3 mm), vertex-to-edge 4 mm, edge-to-face
3 mm. Reversed ordered endpoints, contact/scope guards, valid queued
reference copy, stale remesh, no history and exact exported STEP body
count/volume tested.

Actual offline DevRig Chrome 159.0.8154.113 headless software rendering
with Playwright Core 1.66.1: ordinary Pin first, target change, selection
and Measure clearance produced the three exact displayed results;
scope/model replacement discarded pin and witness, metrics/history
unchanged, zero HTTP requests and page errors. No foreground manual
play or hardware GPU performance claim. Two exact deterministic builds:
10,916,283 bytes, SHA256
87e7e9481fa52f672f2e890d4b3cbc89ded1233c872358493a80148fa1d61774.
No dependency, engine, license or unrelated changes. Next phase: true
native arbitrary-plane inspection or operation-history replay safeguards,
rather than repeating this clearance witness.

## 2027-01-01 01:01 — retained native operation history

Exact source baseline: d23dd1acd68032e0edc67b21f618baa1a34788f8.
Stage D: native snapshot receipts stay paired with the existing bounded
20-step undo/redo shape memory. The browser exposes a retained checkpoint
selector, requested/effective finish dimensions, selected entity count,
historical scope, and native volume before/after. Inspecting a receipt
cannot alter geometry; restoring a revision-guarded step moves the exact
native snapshot stacks after successfully reading the destination. No stale
edge keys, speculative reassociation, or replay across altered topology.
A fresh commit invalidates only the redo branch; preview, rejection and
remesh retain it. Reopen clears session history, not parametric STEP data.

93 focused native OCCT WASM checks passed. Synthetic two-body example:
two matching counterseats (8.2 mm, straight recess 0.4 mm, total 2.5 mm),
separate 20 x 16 x 1 mm pocket (320 mm3 removed), and separate 0.4 mm edge
chamfer. Jump directly from step 3 to original, forward to step 2, redo,
undo, remesh, refuse an invalid selection, branch with a 0.2 mm bevel,
then STEP reimport exactly matching volume and two bodies. The clamp
records a requested 20 mm versus effective 6.75 mm. A distinct 21-hole
fixture verifies actual 21 commits, retention of exactly 20 snapshots,
retired checkpoint refusal and direct restore in both directions.
Existing independent session lifecycle, 73 native batch bore checks and
44 native recess checks pass. No geometry algorithm was replaced.

Actual offline Chrome headless software rendering verified the two-bore
pattern and pocket, preview isolation, non-mutating parameter inspection,
backward/forward direct restores, STEP download and native reimport,
ordinary undo/redo, new-document reset, no HTTP requests or page errors.
Screenshot visually reviewed: both bodies and their actual finished
geometry plus the history panel are visible and readable. Two standalone
builds are byte-identical, 10,921,053 bytes, SHA256
72200a7fd4f7f72203564f2879f0c0da75985dff9433bed6a8895cabc03dda0b.
No foreground manual/hardware GPU performance claim. Reused locked local
dependencies through a read-only link, no duplicate engine/package clone.
Next: explicitly safe reusable finish presets with fresh selection,
rather than blindly replaying old native shape keys.

## 2027-01-01 02:01 - Full-depth native bore enlargement

Enlarge bore (session mode `ream`) is now a distinct practical tool rather
than a deeper counterbore. It cuts a larger straight cylinder exactly to
each recognized bore's original depth, and independently verifies both
resulting analytic rings and the re-recognized through/flat-bottom blind
termination. Atomic mixed-depth patterns preserve unrelated solids and
reject interference; no shrink, guessed topology, new holes or thread
creation. Mixed depths omit the shared depth receipt rather than reporting
a misleading common value. The enlarged bore remains eligible for
counterseat finishing.

45 focused native checks pass, including two 6 mm through bores and one
3 mm blind bore enlarged from diameter 4 to 6 mm in one edit, exact
235.619449 mm³ removed, unchanged second solid, retained smaller hole,
preserved termination, stale/wrong diameter/other body/opposite end and
wall breach refusal, separately valid overlapping cutters refused together,
undo/redo, STEP export/reimport, and subsequent counterseat. Retained
73 batch-bore, 135 bore and 93 history native checks also pass.

Actual offline Chromium 159.0.8154.113 (headless software rendering) used
the three-bore fixture through the visible Enlarge bore controls, refused
mixed diameter, previewed exact results without commit, applied one edit,
restored via undo/redo and downloaded a native STEP file that passed
independent OCCT reimport, with zero HTTP requests or page errors.
Screenshot reviewed: three enlarged rims, smaller original rim and
unchanged spare body visible. Two standalone builds byte-identical:
10,922,207 bytes, SHA256
32b0274203bb7d8d57f7e43b2315a6c308957732371a6277bf5069af27d4be21.

## 2027-01-01 03:01 - Explicit oblique section inspection

Exact source baseline: f7d44e0115c4e929f467ad29d3a2a973fc19e9c5.

Stage A: inspect any model plane using a custom normal vector and signed
distance from the origin, without requiring an existing planar face. Native
session normalizes finite, bounded nonzero vectors independently. Positive
scaled normals give the same plane; reversed normal plus reversed distance
gives the same intersection with opposite positive side. Invalid, stale,
ambiguous or mixed-key references are rejected before native work. Existing
axis and face modes are unchanged. The viewport estimates the range from
display geometry only; section edges and independently computed per-body
intersection areas are actual native OCCT, never used as edit geometry.
Changing normal clears the old receipt and resets distance to the midpoint
of projected display bounds. Set signed distance after selecting the normal.

Native baseline rejected custom mode. 42 focused native tests now pass,
including independent analytical diagonal section (13.254833996 mm2 area,
35.313708499 mm perimeter), equivalence under normal scaling and signed
reversal, axis equivalence, outside plane, eight invalid normals, stale
revision, mixed reference, unchanged export/reimport, separate-body diagonal
intersection. First test expected two section faces in one solid; actual
bore tangent to top/bottom separated the specimen into two native solids.
Corrected the oracle to verify both body identities and one face each; no
relaxation of measured geometry. Retained 25 native axis, 163 shifted
inclined face, 72 area, 45 bore enlargement and 93 history checks pass.

Actual offline Chrome software-rendering browser exercised explicit XYZ
input, zero-vector refusal, measured eight section edges / 42.5945 mm
total length / 27.4833 mm2 area on a separate vertically bored plate,
both clip sides, rescaled vector equivalence, read-only selection refusal,
native STEP download/reimport unchanged, and exit. Both captures inspected:
opposite native half silhouettes and cyan contour are visible, with numerical
inputs and area receipt. Retained selected-face actual canvas-pick workflow
also passes. No network requests or page errors; no owner desktop, physical
part or GPU performance claim. Two standalone builds byte-identical,
10,924,717 bytes SHA256 1a56d2f4ee308429fb4d9b1e0df90777a3449f4527167e7bdb3335b14fad61fe.
Reused existing exact dependencies through a junction; browser harness from
already cached Playwright 1.64.1, no network/package scripts. Next: reusable
parameter presets with fresh explicit selection or selected section thickness
analysis, not another oblique-plane witness.


## 2027-01-01 04:01 UTC — strict convex polygon face recess

Exact source parent 99afed6dec4b959c190eaa8ce2b0b992d3c34c07. Added
a genuinely new native finishing family for clipped-corner enclosures and
strict straight-sided planar convex faces (3–16 edges). Existing rectangular,
circular and equal-radius rounded-rectangle recesses remain unchanged.
No tessellation-derived outline or approximate inset: recover a complete
connected oriented native outline; reject curved, concave, crossing,
redundant collinear or multiple-wire faces. Verify area against native face
area; derive inward parallel support lines and exact adjacent intersections.
Retain every corner, reject collapse/side disappearance. Cut true polygon
prism against committed native solid; require unchanged other bodies,
unchanged solid count, expected removed volume and matching analytic rim
and flat bottom on that same body. Commit remains atomic and revision scoped.

Native 63 focused checks PASS: pentagonal clipped enclosure (initial face
550 mm², inset area 377.0294372515 mm², 2 mm depth, removed
754.0588745030 mm³), exact independent inset coordinates, retained 5-edge
outer/inner rim and floor, other body preserved, preview nonmutating,
commit/undo/redo/STEP reimport. Actual rotated/opposite faces; hidden
void/breakthrough, wrong target/body, stale selection, invalid depth,
collapsed border, narrow side disappearance, concave and holed controls
refused. Independent right triangle 96 mm² at a 1 mm inset gives 54 mm²
floor, exactly 108 mm³ cut. Retained 601 counted checks across rectangle,
circle, rounded pocket, history, oblique section, ream, body scope and
inspection; independent concurrent DOM-free sessions also pass. No
kernel change or shape-based guess.

Actual offline headless Chrome exercised face-list selection (two eligible
polygon faces, previous rectangle still eligible), 8 mm breakthrough and
11 mm collapsed-border refusal, preview 2 mm × 2 mm with exact displayed
-754.0589 mm³, cancel, apply, native STEP download, atomic undo/redo,
reimport and edge mode. No external requests or page errors. Actual preview
capture inspected: visible inset pentagonal pocket and separate untouched
body, correct retained border and floor; software rendering only, no
owner foreground, human test or GPU performance claim. Two deterministic
standalone builds: 10,929,441 bytes, SHA256
c7d999491304075a7d4455c6d169d38d4baaab7d8044d4a6bf7ec164f21d9928.
Capture SHA256 c00cb3fe0a13f203aa9b91e23c3d1259730f83227c5193d284a637f3920860e5.
Shared pinned read-only dependencies reused; no additional package install.
Next meaningful lane: section thickness or reusable guarded preset workflow,
not another polygon recess reproduction. General concave offset, topology
changing border and mixed curved polygons remain explicitly unsupported.

## 2027-01-02 04:01 — scoped native axis split

Base `7348f62210d5ac0dcaccc1bd172df3a1f3a312b6`. Real OCCT non-destructive intersections of explicitly
selected native solid with two bounding boxes sharing the exact interior
plane; one closed positive-volume solid each, one complete trimmed plane
interface per half, actual native face common equal to both interface areas,
native validity, volume closure and unchanged sibling TShape identity. No
mesh-derived CAD, healing guesses or silent clamping. Preview only; Apply
commits a separate splitbody history receipt, undo restores exact original.
Model-axis only, deliberately conservative one-interface limit; no kerf,
joints or repositioning. Both halves touch, individually scoped STEP/STL
export is the intended printing path.

Cloud Node 24.24.0, Replicad 1.2.2 / OCCT WASM 1.2.1: **113/113** native
split checks; 30×22×8 plate with through Ø6 hole, split Z=3:
631.7256661176918 mm² exact annular interface; 1895.1769983530755 and
3158.628330588459 mm³ halves, 800 mm³ sibling unchanged. Native zero positive
common volume; through-hole retained on both individual STEP reimports,
three-body full reimport, intact separate material intervals and open bore.
Translated negative-X cut, rotated body and 1 mm plate passed. Tangent,
outside, stale, ambiguous/missing scope and unsupported axis refused.
Connected fork cut Z=6 refused disconnected upper half; instead X=15
succeeds with 66 mm² interface. Preview/export does not commit; history
receipt array cannot be mutated through external copies; exact undo/redo.
History direct regression 93/93 and concurrent session/STEP roundtrip
regression passed; fixture transform ownership fixed using clone before
Replicad's consuming transform. UI source and test syntax checked, portable
built from this source. The system Chromium shell wrapper exists, but its
actual /usr/lib/chromium/chromium is absent; no browser executable or
Playwright available, no install attempt repeated. Browser acceptance test
prepared but **not executed**. No merge/release or tracked dist overwrite.
