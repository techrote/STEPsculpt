# STEPsculpt session API

The standalone HTML and other callers use the same DOM-free [session module](src/session.js).
Its inputs, display geometry and return types are defined in [session.d.ts](src/session.d.ts).
Use an ES module bundler in the browser, or import it directly with Node.js 24.
This repository is not published to npm.

```js
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createStepSession } from "./src/session.js";

const require = createRequire(import.meta.url);
const wasm = await readFile(require.resolve("replicad-opencascadejs/wasm"));
const cad = await createStepSession(wasm);
try {
  const { model } = await cad.execute("open", { file: await readFile("part.step") });
  const edge = model.edges.find(e => e.kind === "CIRCLE");
  if (!edge) throw new Error("No circular edge to finish");
  const finish = { mode: "chamfer", target: "edge", edges: [edge.key], revision: model.revision, size: 0.5 };
  await cad.execute("preview", finish);
  await cad.execute("edit", finish);
  const { file } = await cad.execute("export");
  await writeFile("finished.step", new Uint8Array(await file.arrayBuffer()));
} finally {
  await cad.dispose();
}
```

Pass the raw, uncompressed OCCT WASM bytes or a compiled WebAssembly module.
The first session shares its loaded engine with other sessions in the same realm.
Each session owns its committed solid, tessellation options, commands and
undo/redo stacks. Commands queue in call order for that session. For a
responsive browser, run heavy session operations in a Worker; see the
[standalone worker adapter](src/kernel.js) for a minimal example.

| Command | Input | Result |
| --- | --- | --- |
| `open` | `{file}`: ArrayBuffer or Uint8Array containing STEP | Model; replaces the document and clears history on success |
| `demo` / `sample` | None | Opens a rectangular block or test plate |
| `preview` | FinishRequest | Candidate model and effective size, no commit |
| `edit` | FinishRequest | Committed model and effective size; one undo entry |
| `measure` | `{revision, target, keys: [keyA,keyB], bodyKey?}` (see below) | Native trimmed minimum distance and witness points |
| `remesh` | `{tolerance: 0.01 | 0.04 | 0.15}`, in mm | New display geometry, unchanged analytic solid |
| `undo` / `redo` | None | Restored model, or no model when history is empty |
| `history` | None | Current revision and retained finish receipts, read-only |
| `restore` | `{revision,step}` | Restore retained native snapshot, or no model for the current step |
| `export` | None | Blob of the committed STEP document |
| `exportBody` | `{revision,bodyKey}` | Blob, revision, body key and native volume of exactly one committed solid |

Scoped export requires an explicit current committed revision and one valid
body key. It preserves the solid's existing placement and native geometry,
rejects missing, stale or ambiguous references, and never changes document
geometry or history. Ordinary export remains all-body regardless of UI
selection. The standalone UI disables scoped export during preview/section.

Lengths are normalized to millimeters, areas to square millimeters, volumes
to cubic millimeters and angles to degrees. `positions` and `normals` are XYZ
triples; `triangles` stores indexed faces. `lines` stores XYZ pairs of endpoints;
each edge's `start` and `count` are vertex offsets into that array. Edge and
vertex and face keys are scoped to a single returned model. The optional
`FinishRequest.revision` should be supplied by new callers; a stale revision
or unknown key rejects the entire request without changing the document.
Preview models have `revision: null` so cannot be used for guarded edits.
Existing callers omitting the revision retain their prior key contract.
Revisions are session-local, not identifiers across documents/sessions.
Refresh your selection after geometry changes, and do not use preview
keys for committed edits. The `faces` array maps each rendered face to its native topology:
`start/count` are offsets/counts of index elements in `triangles`, not faces
or vertex indices. Each face has a geometric type, analytic area, optional
native planar normal and supporting-plane origin (`planeOrigin`) or cylindrical radius, and separate outer/inner wire
edge-key sets. Wire membership is not promised in contour traversal order;
incomplete wires are marked and not offered for boundary selection. Closed
circular edges expose exact analytic radius, center and supporting-axis direction (`axis`), not an estimated
circle from tessellation. Unknown/singular metadata can be omitted. Face
selection supports guarded rectangular, circular, equal-radius rounded-rectangle and strict convex polygonal Recess; other finishes use complete wire edges.
The `bodies` array records each native solid's model-local key, same-shape ID
and exact volume. Each face, edge and vertex has a `bodyKeys` array of all
solid owners; missing ownership is empty, and shared topology has multiple
keys. Browser selection scopes require exactly one owner; global selection
still includes all entities. Supply `FinishRequest.bodyKey` with the current
revision to require exclusive ownership. A scoped candidate is rejected
if any other native solid is not retained by OCCT's `IsSame` equality. This is
conservative: a builder that recreates an untouched solid will be refused,
even if it preserves its dimensions. The full model remains visible and
exported; this does not preserve arbitrary STEP assembly product names or
define persistent part identifiers. Edge `seam` is detected using the
native two-pcurve seam test on adjacent faces; a `closed` circular rim is
different and has its own analytic radius. The UI patch-perimeter helper in src/inspection.js uses only complete native wire incidence: one selected incident face exposes an edge, two cancel it, and single-face parametric seams are omitted. Shared solid ownership, unsupported/non-manifold incidence, incomplete wires or unknown face keys refuse the entire selection. The whole closed shell has no exposed perimeter. It never welds coincident but independent native edges.
The guarded read-only `measure` command requires exactly two distinct current
committed keys of the same kind. It returns `{revision,distance,points,solutions}`
where distance is in mm, points is a pair of model-coordinate XYZ triples in
selection order, and solutions is the number of witnesses reported by OCCT.
It uses BRepExtrema_DistShapeShape on the actual finite topology with the native
default tolerance; it does not measure supporting planes, infinite lines, or
display triangles. A zero distance indicates contact/intersection, not penetration
depth. The returned pair is a witness, not a promise of uniqueness. You can select
across bodies without bodyKey, or demand exclusive ownership with bodyKey.
Unknown, duplicate, stale, wrong-scope or unresolved requests fail without
changing geometry or undo/redo. Mixed selection kinds are not supported.

Each committed or preview Model exposes `history` with `origin`, `firstStep`, 
`currentStep` and chronologically ordered `operations`. Preview shows the 
committed history only. Each operation has the step, mode, target type,
distinct selection count, requested/effective size and any relevant radius,
angle, scope/depth, and before/after native volume. A compound bore batch is
one receipt and one snapshot. The current step splits applied versus redo
operations. `history` returns the same copied receipts without changing
model revision, topology, or export. Historical body keys are labels only,
not reusable topology references. 

`restore` takes an exact current committed revision and an integer step in
the retained inclusive range; a stale or retired step refuses without
mutation. It restores the existing native snapshot directly, reading the
destination before moving history stacks. New edits discard the redo branch
(and reuse its step numbers under a new revision); failures, previews and
remesh do not discard it. The oldest snapshot and operation receipt retire
together when the 20 undo-step cap is exceeded. A new open resets both.
This is session history, not saved parametric CAD feature history, automatic
reassociation, or a replayable macro embedded in STEP.

The remesh operation changes revision but retains native shape identities
for the unchanged geometry; edits and STEP reload may not. Render data is
not a substitute for the B-rep: the geometry in an exported STEP file comes
from the session's CAD solid, not these arrays.

`traceChain` and `traceVertexChain` in [chains.js](src/chains.js) are pure helpers.
They take the model's topology and a selected key, with optional maximum
`turn` (degrees), `limit` (edges), `reach` (mm), minimum `crease` (degrees),
`both` (two directions) and `branch` (stop on a fork).
`traceChainDetailed` and `traceVertexChainDetailed` return `{keys,stops}`
with stop reasons, optional vertex/edge keys and candidate continuations.
Branches may follow the unique straightest edge if the branch option is off,
but equal tangents, parametric seams, and undirected vertex forks never pick
an arbitrary continuation. A vertex with two possible directions and
one-direction mode must be resolved by choosing a seed edge. Closed analytic
rings do not need to extend; a detected closed loop stops when a selected
vertex is reached again. For vertex tracing, reach is the accumulated
native edge length from the selected vertex in each direction, including
the whole first edge. The edge limit is shared across both directions,
including any closing edge. A limit or reach refusal does not add the
rejected edge's far vertex. For edge tracing, the selected seed edge is
retained and reach starts at its midpoint.
The original array-returning helpers remain available.

An invalid import or edit rejects without replacing the current solid or
clearing history. Call `dispose()` to release a document, including its
history. It waits for queued operations and rejects new ones. The shared
WASM engine remains loaded for subsequent documents.

### Read-only section inspection

`execute("section", {revision, axis: "x" | "y" | "z", offset})` intersects the
current committed B-rep with the infinite analytic plane at the given model
coordinate (mm) using OCCT. Alternatively, `axis: "face"` requires a current
native planar `faceKey`; the offset is signed millimeters along that face's
normal from its analytic supporting plane. The native session resolves the
plane from the key (never a display normal), and rejects curved, unknown or stale
references. Alternatively, `axis: "custom"` accepts an explicit numeric
`normal: [nx, ny, nz]` and finite signed distance `offset` in mm from model
origin along that normal. The normal is normalized natively; equivalent
positive-scaled vectors define the same plane, and reversing both the vector
and distance defines the same plane with opposite positive side. Magnitude
must be between 1e-12 and 1e9; mixed face/normal references are refused. The reference defines a plane through
all bodies rather than an exclusive body filter. Returns
`{revision, axis, offset, normal, coordinate, faceKey?, edges, length, segments, region}`,
where the normalized XYZ vector and signed coordinate define
`dot(normal, point) = coordinate` in model space. `faceKey` is present only for
face-reference requests. Each edge includes native curve kind and length;
total length sums the native section edges (not necessarily a single connected loop).
`segments` holds paired XYZ points in a Float32Array for display only.
An empty intersection reports zero section edges, length and segments.
The read-only `region` receipt is either
`{status:"measured", total, parts:[{bodyKey, area, faces}]}` or
`{status:"unavailable", reason}`. Area is native mm² from independent
non-destructive OCCT solid/plane-face common operations, including voids,
disjoint regions and coplanar face intersection. `faces` is a native face
count, not a connected-component count. Body identities are current-revision
only; the total sums their individual areas (overlap counts separately),
not the assembly union. A tangent edge/point may have zero area; an exterior
coplanar face has area but no thickness. Invalid native region or more than
32 bodies / 4096 region faces refuses the whole area calculation while
preserving the ordinary curve inspection. No triangle-derived area.
Stale revisions, invalid/nonfinite offsets, excessive complexity and
unresolved native intersections are refused. No edits, history event,
selection keys, cap, thickness calculation or clipping geometry in STEP export.


`execute("exportSection", request)` accepts the same current revision and plane request as `section`. It recomputes the native OCCT section and returns a curve-only STEP `file`, `revision`, `axis`, `offset`, unit `normal`, `coordinate`, optional `faceKey`, `edgeCount` and native `length`. Model coordinates and analytic curves are retained. It rejects empty sections and sections above 1024 edges and validates the written STEP by reimport against curve kinds, lengths and model-space sample points (allowing reversed parameter orientation). This conservative verification may refuse otherwise useful reparameterized curves. It does not export a clipped solid, sampled mesh, or faces, and never edits the model or history. The regular `export` still exports the full committed solid. STEPsculpt's own open requires material solids; use a receiving CAD tool that accepts STEP curves.

### Native pairwise body interference
`execute("bodyOverlap", {revision, keys:[bodyA,bodyB]})` measures actual native
positive-volume material shared by two different committed solids. Returns
`{revision,keys,volume,components,status}` in mm3; components counts validated
native intersection solids. `status` is `"positive"` or `"no-positive-volume"`.
The latter can include surface contact or a gap, and does not establish
positive clearance or collision depth. A small nonzero solid at or below
1e-9 mm3, unresolved identity, invalid topology, stale or repeated keys, over
4096 model faces, or over 128 common solids is refused. The operation uses
non-destructive OCCT solid/solid Common, not bounding box intersection or
render triangles; it retains document/history unchanged. It checks only the
chosen pair, never a blanket assembly fit or manufacturing clearance warranty.

### Native material interval (directional thickness) probe

`execute("thickness", {revision, origin:[x,y,z], direction:[nx,ny,nz]})`
intersects a line with the current committed native B-rep separately for each
solid. Output `parts` contains `{bodyKey,total,intervals:[{start,end,length}]}`;
start/end are signed distances in mm from the chosen point along the normalized
direction. `total` sums material lengths, never open-air gaps. Multiple separated
walls appear as separate intervals; overlapping bodies remain separate and
count twice in the sum. This is a directional probe at one line, **not** a
minimum wall-thickness map or assembly-union thickness. The line is bounded
from native model bounds, not display triangles. A second native common
against solid boundary shells refuses positive intervals coincident with an
outer or cavity face; point-only tangency has zero material length. Invalid
or stale inputs, ambiguous native topology, more than 32 bodies, more than
4096 intervals, or nonzero sub-resolution intervals fail closed. Reads are
nonmutating and do not create undo history. In the offline UI, inspect a
section first, open Material thickness along normal, then set XYZ and measure.
Orange interval segments are display-only and never selectable/exported.

### Native bore finishes

A recognized `Edge.bore` describes a single complete circular rim shared by
a planar inner wire and a native cylindrical face with an opposite coaxial
planar inner rim (through) or single full planar floor disk (flat-bottom
blind). Its `diameter`, `depth`, inward unit `axis` and `kind` are calculated
from CAD topology. The direction is chosen by selecting an opening rim,
not by world Z or display-mesh normals. A blind floor cannot be selected
as an opening. `counterbore`, `countersink` and `counterseat` require 1–16 distinct
opening edge keys of equal original diameter on one exclusive native body,
with one opening per original bore, and the exact current revision. `size` is the outside diameter;
`counterbore` requires `depth` in mm; `countersink` takes the full included
`angle` in degrees (90 by default), computes `(D-d)/2/tan(angle/2)` and returns
`usedDepth` for either mode. `counterseat` uses both the straight recess
`depth` and included `angle`, returning their combined axial depth. It
cuts a straight cylindrical wall followed by a conical seat in one
transaction, with exact verified joint and lower circles. Other bodies must retain native identity even
without explicit body scope. A batch is one atomic preview/commit/undo—not
a succession of committed edits. Each isolated candidate cut is checked for
its expected removal and every requested lip is verified on the final solid.
A failed member leaves the original geometry/history intact. Native validity,
component count, analytic
removed volume and exact circular lip are verified before preview/apply;
wall/void interference or removal through the opposite rim or blind floor
is rejected. Partial/noncylindrical/non-flat-bottom/previously stepped bores
are intentionally not recognized, and this is not a thread/fastener
standard library.

`ream` uses the same revision-guarded batch selection; its `size` is the
final larger diameter. No axial depth parameter is used: each cutter extends
exactly to its original through exit or flat-bottom blind floor. Expected
removed volume is pi * originalDepth * (finalRadius² - originalRadius²).
The final native cylindrical bore must be recognized again with the same
termination and depth, with both new analytic rings at their expected centers.
Mixed-depth batches return no shared `usedDepth`. Any member intersecting a
wall, neighboring void or overlapping cut rejects the whole batch. The
result remains eligible for a subsequent ordinary bore finish.

`reduce` accepts the same revision-guarded straight bore selection as
`ream`, with one or more distinct equal-diameter openings of one
exclusive body. Its size is the final smaller positive diameter; the
native inward axis and full original depth are retained. It constructs
an exact analytic annulus between the two radii and performs a
non-destructive native fuse, not a tessellated patch. The expected
**added** volume is pi * originalDepth * (originalRadius² - finalRadius²).
Both analytic rings, re-recognized bore kind/depth, body count, and
unselected native solid identities must survive. One solid or a flat
compound of unambiguous solids is supported; nested/connected assemblies,
prior fills, interference with another body and unsupported stepped
bores are refused. Mixed-depth batches report no common usedDepth.
All members must qualify before committing one history transaction; a
parameter-only preset records size without topology keys. The resulting
straight bore remains usable for a subsequent ordinary finish.

`shallow` accepts recognized straight flat-bottom blind-bore openings and uses `size` as the absolute positive final depth, strictly smaller than every selected original depth. It fills the exact cylindrical bottom interval using a native non-destructive fuse and checks volume, remaining analytic bore, unselected solids and unchanged body connectivity. Through bores, blocked fills, invalid depths and ambiguous/nested assemblies are refused atomically.

`deepen` accepts only recognized straight flat-bottom blind-bore openings.
Its `size` is the **absolute final depth** measured from the original rim
along its native inward axis, not an additional increment or a diameter.
All selected openings must be same-diameter on one exclusive body and
strictly shallower than the requested depth; their initial depths can
differ. The candidate keeps the original diameter and analytic rim, and
must re-recognize each bore with a flat blind floor at the new depth.
Expected new removal is pi * originalRadius^2 * (finalDepth - originalDepth).
Breakthrough, neighboring voids, overlapping cuts, non-blind openings,
and body-connectivity changes reject the whole operation. Successful
preview/edit returns the shared final value as both size and usedDepth.
One solid or a flat compound with unambiguous native solid identities is
supported; nested or connected assemblies are refused. Normalization is
limited to the modified solid, preserving all unselected native identities.
A parameter-only preset may record this final depth but never old rims.


### Native rectangular, circular, rounded-rectangle and convex polygon face recess

A hole-free rectangular planar face with four connected straight native
edges, exclusive body ownership, and consistent analytic area exposes
`Face.recess` (center, width, height, orthogonal unit vectors u/v). A hole-free planar disk with a complete, single analytic closed circle and matching area instead exposes `Face.circularRecess` (center, radius). A convex planar rounded rectangle with one complete outer wire comprising four straight sides and four tangent circular quarter-arcs of one radius exposes `Face.roundedRecess` (center, width, height, orthogonal unit vectors u/v, radius). Native edge connectivity, each endpoint, arc center and length, and the analytic face area must agree. Other hole-free planar faces with a single complete strict convex perimeter of 3–16 connected native straight edges expose `Face.polygonRecess` (ordered 3D points, analytic area). Every nonadjacent vertex lies strictly inside all supporting lines; concave, self-intersecting, redundant collinear and curved outlines are not eligible.
Use `target:"face"`, `mode:"recess"`, one face key in `edges`,
the exact current revision, `size` as positive retained border width,
and `depth` as positive inward distance in mm. `usedDepth` reports depth.
The native rectangular prism, circular cylinder, analytic rounded-rectangle prism or convex polygon prism cut must preserve all other solid identities,
solid count, exact expected removed volume and the complete rectangular, annular, rounded-rectangle or polygonal
border and flat floor on the same resulting body. Curved/multiwire or split-arc faces,
oversized borders, unequal/split corner radii, breakthrough and void intersections are refused
atomically. For rounded rectangles the equal-width inset has radius = original radius − border, which must remain positive. Polygonal insets intersect inward-parallel support lines at the requested exact distance; all original corners must survive and every nonadjacent inset vertex must remain strictly inside the shifted lines. A collapsing or topology-changing offset is refused, not clamped. This is a bounded inset pocket, not a general offset,
shell or arbitrary planar-face operation.

### Mixed topology clearance

The existing same-kind measure request is retained. To measure a trimmed face,
edge or vertex against a different kind, use execute("measure", {revision,
refs:[{target:"vertex",key:vertexKey},{target:"face",key:faceKey}]}).
Each key resolves in its own native entity collection. Both endpoints undergo
the existing native shape-extrema, exclusive-body, identity and finite witness
checks; an identical entity, stale revision or unknown key is rejected. The
receipt's points are ordered by the request, and there is no edit or history
entry. In the UI select one entity, Pin first, switch selection kind and select
the second entity, then Measure clearance. Unpin restores two-entity same-kind
selection; model replacement, remesh, undo/redo and body scope changes clear
the pinned reference.

### Centered blind bore

`{mode:"drill",target:"face",edges:[faceKey],revision,size:diameter,depth,bodyKey?}` uses the current native centered rectangular, circular or equal-radius rounded-rectangle face and inward normal, with a native cylindrical flat-bottom blind cut. Requires positive dimensions and retained border, rejects breakthrough or void intersections, requires native analytic blind-rim recognition and retains unrelated solids. Preview and Edit return requested diameter and verified depth; a committed edit is one receipt and undo step. This specific mode remains centered and blind.

### Placed circular blind pocket

`{mode:"placeddrill",target:"face",edges:[faceKey],revision,size:diameter,depth,offsetU,offsetV,bodyKey?}` selects an exclusive hole-free native rectangular planar face. Its deterministic U/V frame supplies signed millimetre offsets from the face center; diameter and depth must be positive, with a positive border on every side. The full native cylinder plus a 0.0001 mm containment witness below the requested floor must lie in the selected solid, with no sibling contact. The actual cut remains exactly the requested depth. The native complete floor disk and newly recognized flat-bottom blind rim, volume and unchanged unrelated solids are verified. Rejects breakthrough, cavities touching the floor, unsupported faces, stale scope and invalid dimensions. Presets store only diameter, depth and offsets; history retains requested/effective dimensions. This is not a print-strength or wall-thickness guarantee.

### Native scoped axis split

`previewSplit` and `split` accept `{revision,bodyKey,axis,offset}` with
an exact current native body key, model-axis `"x"|"y"|"z"`, and signed
model coordinate in mm. Each result returns `{model,splitVolumes,interfaceArea}`
where volumes are negative/positive plane sides, respectively. Preview has
null revision and does not alter history or export; commit is one undoable
`splitbody` receipt (axis, coordinate, both volumes, interface area).
Both halves must be closed connected solids with the same complete native
trimmed interface, and retain the original material volume. The operation
refuses unsupported nested/connected assemblies, stale or ambiguous scope,
tangent/empty space, disconnected or mismatched halves. This creates
touching bodies, not kerf or joints; export each separately by its new
current body key. Other original bodies keep native identity.

### Native mating contact inspection

`execute("matingContact", {revision, keys:[faceA,faceB]})` requires distinct current exclusive planar faces of distinct bodies, opposed unit normals and coplanarity (within 0.000001 mm), plus independently verified zero positive whole-solid common volume. Exact native trimmed face common returns `{revision,keys,bodyKeys,areas,area,coverage,patches,status}`, where coverage is a pair in [0,1] (one per selected face) and status is full, partial, or no-positive-area. A full report means the selected finite faces coincide in area, not a mechanical fit. Empty/edge-only overlap returns zero positive area, not a positive clearance claim. Unsupported or ambiguous geometry and stale selection refuse. No mutation, no history entry, no derived manufacturing tolerance.
