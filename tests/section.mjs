// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
function eq(a,b){assert.equal(a,b);checks++;}
function near(a,b,tol=1e-6){assert(Math.abs(a-b)<tol,`${a} != ${b}`);checks++;}
async function open(s){try{return (await c.execute("open",{file:await (await s.blobSTEP()).arrayBuffer()})).model;}finally{s.delete();}}
try{
  const box=makeBox([-6,-4,-2],[6,4,2]),hole=makeCylinder(2,8,[0,0,-4]),part=box.cut(hole);box.delete();hole.delete();
  const m=await open(part),req={revision:m.revision,axis:"z",offset:0};
  const r=await c.execute("section",req);
  eq(r.edges.length,5);near(r.length,40+4*Math.PI);eq(r.edges.filter(e=>e.kind==="CIRCLE").length,1);
  near(r.edges.find(e=>e.kind==="CIRCLE").length,4*Math.PI);
  eq(r.revision,m.revision);eq(r.segments.length%6,0);assert(r.segments.every((x,i)=>i%3!==2||Math.abs(x)<1e-6));checks++;
  const side=await c.execute("section",{...req,axis:"x"});
  near(side.length,24);eq(side.edges.length,8);
  const outside=await c.execute("section",{...req,offset:20});eq(outside.edges.length,0);eq(outside.length,0);eq(outside.segments.length,0);
  await assert.rejects(c.execute("section",{...req,axis:"bad"}),/axis/);checks++;
  await assert.rejects(c.execute("section",{...req,offset:Infinity}),/finite/);checks++;
  await assert.rejects(c.execute("section",{...req,revision:null}),/stale/);checks++;
  eq((await c.execute("undo")).model,undefined);eq((await c.execute("redo")).model,undefined);
  const remesh=(await c.execute("remesh",{tolerance:.15})).model;near(remesh.volume,m.volume);eq(remesh.undo,0);
  await assert.rejects(c.execute("section",req),/stale/);checks++;
  near((await c.execute("section",{...req,revision:remesh.revision})).length,r.length);
  const file=await c.execute("export"),reload=(await c.execute("open",{file:await file.file.arrayBuffer()})).model;near(reload.volume,m.volume);eq(reload.bodies.length,1);
  const a=makeBox([0,0,0],[4,4,4]),b=makeBox([7,0,0],[11,4,4]),compound=makeCompound([a,b]);a.delete();b.delete();
  const multi=await open(compound),rr=await c.execute("section",{revision:multi.revision,axis:"z",offset:2});
  eq(rr.edges.length,8);near(rr.length,32);
  console.log(`Native section: ${checks} checks passed`);
}finally{await c.dispose();}
