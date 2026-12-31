// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),session=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
function eq(a,b){assert.equal(a,b);checks++;}
function near(a,b,tol=1e-6){assert(Math.abs(a-b)<tol,`${a} != ${b}`);checks++;}
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
try{
  const base=makeBox([-6,-4,-2],[6,4,2]),hole=makeCylinder(2,8,[0,0,-4]),part=base.cut(hole);
  base.delete();hole.delete();
  const inclined=part.rotate(35,[0,0,0],[0,1,0]);part.delete();
  const translated=inclined.translate([14,-7,9]);inclined.delete();
  const file=await translated.blobSTEP();translated.delete();
  const m=(await session.execute("open",{file:await file.arrayBuffer()})).model;
  const top=m.faces.find(f=>f.kind==="PLANE"&&f.normal?.[0]>.4&&f.normal?.[2]>.7);
  const bottom=m.faces.find(f=>f.kind==="PLANE"&&f.normal?.[0]<-.4&&f.normal?.[2]<-.7);
  assert(top&&bottom);checks++;
  const req={revision:m.revision,axis:"face",faceKey:top.key,offset:-2};
  const r=await session.execute("section",req);
  eq(r.faceKey,top.key);eq(r.offset,-2);
  r.normal.forEach((x,i)=>near(x,top.normal[i]));
  near(r.coordinate,dot(r.normal,top.planeOrigin)-2);
  eq(r.edges.length,5);near(r.length,40+4*Math.PI);
  near(r.edges.find(e=>e.kind==="CIRCLE").length,4*Math.PI);
  assert(r.segments.length>6);checks++;
  for(let i=0;i<r.segments.length;i+=3)near(dot(r.normal,[...r.segments.slice(i,i+3)]),r.coordinate,1e-5);
  // Opposite face has the opposite signed normal but refers to the same midplane at offset -2.
  const opposite=await session.execute("section",{...req,faceKey:bottom.key});
  near(opposite.coordinate,-r.coordinate);near(opposite.length,r.length);near(dot(opposite.normal,r.normal),-1);
  const outside=await session.execute("section",{...req,offset:2});eq(outside.edges.length,0);eq(outside.length,0);
  const curved=m.faces.find(f=>f.kind!=="PLANE");assert(curved);checks++;
  await assert.rejects(session.execute("section",{...req,faceKey:curved.key}),/planar/);checks++;
  await assert.rejects(session.execute("section",{...req,faceKey:99999}),/Unknown/);checks++;
  await assert.rejects(session.execute("section",{...req,axis:"z"}),/does not use/);checks++;
  await assert.rejects(session.execute("section",{...req,offset:NaN}),/finite/);checks++;
  eq((await session.execute("undo")).model,undefined);
  const remesh=(await session.execute("remesh",{tolerance:.15})).model;near(remesh.volume,m.volume);
  await assert.rejects(session.execute("section",req),/stale/);checks++;
  const latest=remesh.faces.find(f=>f.kind==="PLANE"&&f.normal?.[0]>.4&&f.normal?.[2]>.7);
  near((await session.execute("section",{...req,revision:remesh.revision,faceKey:latest.key})).length,r.length);
  const out=await session.execute("export");
  const restored=(await session.execute("open",{file:await out.file.arrayBuffer()})).model;
  near(restored.volume,m.volume);eq(restored.faces.length,m.faces.length);
  console.log(`Native shifted inclined section: ${checks} checks passed`);
}finally{await session.dispose();}
