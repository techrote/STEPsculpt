import {readFile} from "node:fs/promises";
import {gzipSync} from "node:zlib";
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {traceChain} from "../src/chains.js";
import {dirname,join} from "node:path";
const require=createRequire(import.meta.url);
let result;
globalThis.self={postMessage:r=>{result=r;}};
await import("../src/kernel.js");
async function run(op,data={}){
  await self.onmessage({data:{op,data}});if(result.error)throw Error(result.error);return result;
}
await run("init",{wasm:gzipSync(await readFile(join(dirname(require.resolve("replicad-opencascadejs")),"replicad_single.wasm"))).toString("base64")});
const {model}=await run("demo");
assert.equal(model.vertices.length,8);
assert.equal(model.edges.length,12);
assert.ok(model.edges.every(e=>e.tips.length===2&&Math.abs(e.crease-90)<1e-5));
assert.equal(traceChain(model.edges,1,{turn:60}).length,1);
assert.equal(traceChain(model.edges,1,{turn:100,branch:true}).length,1);
const {model:resultModel}=await run("edit",{mode:"chamfillet",size:.5,radius:.2,edges:[1]});
assert.ok(resultModel.volume<model.volume);
await run("undo");
const {model:chamfer}=await run("edit",{target:"vertex",mode:"chamfer",size:2,radius:.2,edges:[1]});
assert.ok(Math.abs(model.volume-chamfer.volume-8/6)<1e-6);
await run("undo");
const {model:flatillet}=await run("edit",{target:"vertex",mode:"flatillet",size:2,radius:.15,edges:[1]});
assert.ok(flatillet.volume<chamfer.volume);
const topo=[{key:1,length:4,tips:[{id:0,dir:[1,0,0]},{id:1,dir:[-1,0,0]}]},
  {key:2,length:3,tips:[{id:1,dir:[1,0,0]},{id:2,dir:[-1,0,0]}]},
  {key:3,length:2,tips:[{id:0,dir:[-1,0,0]},{id:3,dir:[1,0,0]}]},
  {key:4,length:4,tips:[{id:9,dir:[1,0,0]},{id:10,dir:[-1,0,0]}]}];
assert.deepEqual(traceChain(topo,1),[1,2,3]);
assert.deepEqual(traceChain(topo,1,{limit:2}),[1,2]);
assert.deepEqual(traceChain(topo,1,{reach:4}),[1,3]);
const {model:plate}=await run("sample");
assert.ok(plate.edges.some(e=>e.kind==="CIRCLE"));
const chain=plate.edges.map(e=>traceChain(plate.edges,e.key,{crease:12,turn:42,limit:3})).find(c=>c.length===3);
assert.ok(chain,"trace three neighboring analytic edges of the test plate");
const circle=plate.edges.find(e=>e.kind==="CIRCLE");
const {model:bore}=await run("edit",{mode:"chamfer",size:.5,angle:35,side:0,edges:[circle.key]});
assert.ok(bore.volume<plate.volume);
const {file}=await run("export");
assert.match(await file.text(),/CONICAL_SURFACE/,"angled hole lead-in remains analytic");
console.log("Native kernel: bevel shoulders, corner cut, flatillet, exact crease and chain limits passed.");
