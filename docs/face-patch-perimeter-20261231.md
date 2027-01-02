# Face-patch perimeter qualification — 2026-12-31

Base: d3bd00d575a69cb1b043ba3b7a887460d8e943e5.

For an enclosure corner or local seam, choosing adjacent native CAD faces and
converting their entire individual outer wires includes the common internal
edge, which is not the actual patch perimeter. A separate Patch perimeter
selection now cancels that native edge. Exposed inner and outer edges are
included; singular/incomplete/non-manifold/shared-owner data is refused rather
than guessed. A single-face native parametric seam is excluded, not conflated
with an ordinary closed rim. Disjoint topological contours remain independent;
there is no geometric welding or tessellation-derived boundary.

Native OpenCascade WASM tests (locked npm dependencies): 170 inspection checks
including a cube's two adjacent faces (6 perimeter edges, not 7), whole closed
shell (empty), invalid selection/non-manifold and incomplete guards, cylindrical
bore wall (two circular rims, no seam), wall+cap removes their common rim,
and a real six-edge chamfer preview/edit/export/reimport with matching volume.
Existing 34 pure vertex chain, 77 body-scope, 135 bore, 53 circular recess,
44 recess, 77 rounded recess, kernel and DOM-free concurrency suite all passed.
Standalone build completed (10,892,826 bytes). No GUI interaction was attempted;
the physical DevRig is reserved. No public/private user CAD file was used.
