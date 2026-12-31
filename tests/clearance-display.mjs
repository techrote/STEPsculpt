// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {clearanceDisplay} from "../src/inspection.js";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url);
const c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let n=0;
const eq=(a,b)=>{assert.deepEqual(a,b);n++};
const ok=a=>{assert.ok(a);n++};
const reject=callback=>{assert.throws(callback,/invalid or stale/);n++};
try{
  const a=makeBox([0,0,0],[4,4,4]),b=makeBox([7,0,0],[11,4,4]),compound=makeCompound([a,b]);
  const file=await compound.blobSTEP();a.delete();b.delete();compound.delete();
  const model=(await c.execute("open",{file:await file.arrayBuffer()})).model;
  const tops=model.faces.filter(f=>f.normal?.[2]>.99);
  const key=tops.map(f=>f.key);
  const result=await c.execute("measure",{revision:model.revision,target:"face",keys:key});
  const presentation=clearanceDisplay(result,model.revision);
  eq(presentation.label,"3 mm");eq(presentation.segment,result.points.flat());
  eq(presentation.center,result.points[0].map((v,i)=>(v+result.points[1][i])/2));
  ok(presentation.text.startsWith("Trimmed minimum: 3 mm · witness "));
  ok(presentation.text.includes("4"));
  const side=model.faces.find(f=>f.bodyKeys[0]===tops[0].bodyKeys[0]&&Math.abs(f.normal?.[0])>.99);
  const contact=await c.execute("measure",{revision:model.revision,target:"face",keys:[key[0],side.key]});
  eq(contact.distance,0);
  const contactPresentation=clearanceDisplay(contact,model.revision);
  eq(contactPresentation.label,"0 mm · no positive gap");
  eq(contactPresentation.segment,contact.points.flat());
  ok(contactPresentation.text.includes("not penetration depth"));
  const remesh=(await c.execute("remesh",{tolerance:.15})).model;
  reject(()=>clearanceDisplay(result,remesh.revision));
  const valid={revision:remesh.revision,distance:1.25,points:[[0,0,0],[1.25,0,0]],solutions:3};
  const witness=clearanceDisplay(valid,remesh.revision);
  ok(witness.text.includes("one of 3 returned witnesses"));
  eq(witness.label,"1.25 mm");eq(witness.center,[.625,0,0]);
  for(const bad of [
    {...valid,distance:NaN},{...valid,distance:-1},{...valid,distance:Infinity},
    {...valid,points:[[0,0,0],[1,2]]},{...valid,points:[[NaN,0,0],[1,2,3]]},
    {...valid,points:[[0,0,0],["1",2,3]]},{...valid,points:[]},{...valid,solutions:0},
    {...valid,solutions:1.5},null
  ])reject(()=>clearanceDisplay(bad,remesh.revision));
  eq(remesh.undo,0);eq(remesh.redo,0);
  eq((await c.execute("undo")).model,undefined);
  console.log("Clearance witness presentation:",n,"checks passed (native receipts + refusal controls)");
}finally{await c.dispose();}
