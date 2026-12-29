# Third-party software

STEPsculpt is AGPL-3.0. Separately replaceable CAD and display components:
- [replicad 1.2.2](https://github.com/sgenoud/replicad/tree/7904f46d3f08f16198c8a218ae5df37cbb23d20d), MIT.
- [replicad-opencascadejs 1.2.1](https://github.com/sgenoud/replicad/tree/5e4ad9bb5a35bb9ae0571e91c25fa1897ba0570c/packages/replicad-opencascadejs), LGPL-2.1-only. The exact wrapper build configuration and the upstream instructions for building the OpenCascade WebAssembly module are at the linked revision.
- [Three.js 0.188.0](https://github.com/mrdoob/three.js/tree/r188), MIT, including OrbitControls.

Upstream notices are in third_party/. The npm lock records the exact binaries.
To substitute a compatible rebuild, set STEPSCULPT_OCCT_WASM to its WASM path
before running npm run build. To replace the JS bindings too, build the linked
upstream package, point the npm dependency to the local package, and rebuild.
No account or signature is required to replace or debug the library.
