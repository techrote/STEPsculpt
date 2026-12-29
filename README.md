# STEPsculpt

A standalone editor for finishing **STEP CAD solids**, not triangle meshes.
Download [stepsculpt.html](dist/stepsculpt.html) and open it in a recent WebGL 2
browser. The bundled engine runs offline. Use the demo or open/drop a .step
or .stp solid, select CAD edges in the view or list, enter a distance/radius
in millimeters, and apply a chamfer or fillet. Undo and redo are supported.
**Export STEP** writes the edited B-rep. The display mesh is never exported.

This edition reads plain STEP Part 21 up to 32 MiB. Surface-only and wire-only
files are not editable. Multi-body files are imported as whole geometry; scene
hierarchy, product metadata, source colors and parametric history are not
preserved. For a chamfer with rounded shoulders, chamfer first, then fillet
the new shoulder edges. Vertex-mesh operations remain in EdgeCraft.

## Build

Run npm ci and npm run build with Node.js 24. The result is
dist/stepsculpt.html. See [third-party licenses](THIRD-PARTY.md).

## Verification

The offline Chromium smoke test imports a 10 mm STEP cube, chamfers and fillets
its native edges, verifies undo and redo, re-imports the exported fillet as an
analytic cylindrical face, and checks invalid file/edit recovery and drag and drop.
Run node tests/browser.cjs with the paths to playwright-core, a 10 mm STEP cube
and Chromium. The OCCT Import JS 0.0.23 test package has a suitable fixture in
test/testfiles/cube-10x10mm/Cube 10x10.stp.
