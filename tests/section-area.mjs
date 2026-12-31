// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
function eq(a,b){assert.equal(a,b);checks++;}
function near(a,b,tol=1e-6){assert(Number.isFinite(a)&&Math.abs(a-b)<tol,`${a} != ${b}`);checks++;}
const open=async s=>{try{return (await c.execute("open",{file:await (await s.blobSTEP()).arrayBuffer()})).model;}finally{s.delete();}};
const section=(m,axis,offset,extra={})=>c.execute("section",{revision:m.revision,axis,offset,...extra});
function area(r,total,faces,parts){
  eq(r.region.status,"measured");near(r.region.total,total);
  eq(r.region.parts.length,parts);
  eq(r.region.parts.reduce((s,p)=>s+p.faces,0),faces);
  near(r.region.parts.reduce((s,p)=>s+p.area,0),total);
  eq(new Set(r.region.parts.map(p=>p.bodyKey)).size,parts);
}
try{
  const stock=makeBox([-6,-4,-2],[6,4,2]),hole=makeCylinder(2,8,[0,0,-4]),part=stock.cut(hole);stock.delete();hole.delete();
  const m=await open(part.clone()),net=96-4*Math.PI;
  const z=await section(m,"z",0);area(z,net,1,1);eq(z.edges.length,5);
  area(await section(m,"x",0),16,2,1);
  // Coplanar exterior plane is a finite face intersection, not thickness.
  area(await section(m,"z",2),net,1,1);
  area(await section(m,"z",20),0,0,1);
  const tilted=part.rotate(35,[0,0,0],[0,1,0]);part.delete();
  const translated=tilted.translate([1400,-700,900]);tilted.delete();
  const tm=await open(translated),face=tm.faces.find(f=>f.kind==="PLANE"&&f.normal?.[0]>.4&&f.normal?.[2]>.7);
  assert(face);checks++;
  area(await section(tm,"face",-2,{faceKey:face.key}),net,1,1);
  eq((await c.execute("undo")).model,undefined);
  const remesh=(await c.execute("remesh",{tolerance:.15})).model;eq(remesh.undo,0);near(remesh.volume,tm.volume);
  await assert.rejects(section(tm,"face",-2,{faceKey:face.key}),/stale/);checks++;
  const newFace=remesh.faces.find(f=>f.kind==="PLANE"&&f.normal?.[0]>.4&&f.normal?.[2]>.7);
  area(await section(remesh,"face",-2,{faceKey:newFace.key}),net,1,1);
  const exported=await c.execute("export"),restored=(await c.execute("open",{file:await exported.file.arrayBuffer()})).model;
  near(restored.volume,tm.volume);eq(restored.faces.length,tm.faces.length);eq(restored.bodies.length,1);
  // Tangent cylindrical plane has no finite face region, even with section edges.
  const tube=await open(makeCylinder(2,4,[0,0,-2]));
  const tangent=await section(tube,"x",2);area(tangent,0,0,1);assert(tangent.edges.length>0);checks++;
  // Separate body sums: intentionally not an assembly-union claim.
  const bodies=[makeBox([0,0,0],[4,4,4]),makeBox([7,0,0],[11,4,4]),makeBox([20,0,5],[24,4,9])];
  const compound=makeCompound(bodies);bodies.forEach(x=>x.delete());
  const multi=await open(compound),r=await section(multi,"z",2);area(r,32,2,3);
  eq(r.region.parts.filter(p=>p.area===0).length,1);
  r.region.parts.filter(p=>p.area>0).forEach(p=>near(p.area,16));
  const overlaps=[makeBox([0,0,0],[4,4,4]),makeBox([2,0,0],[6,4,4])];
  const overlapping=makeCompound(overlaps);overlaps.forEach(x=>x.delete());
  const om=await open(overlapping);area(await section(om,"z",2),32,2,2);
  // Refusal keeps ordinary native curves; never claim a truncated total.
  const lots=Array.from({length:33},(_,i)=>makeBox([i*3,0,0],[i*3+1,1,1]));
  const lc=makeCompound(lots);lots.forEach(x=>x.delete());
  const lm=await open(lc),limited=await section(lm,"z",.5);
  eq(limited.region.status,"unavailable");assert.match(limited.region.reason,/32/);checks++;
  eq(limited.edges.length,132);near(limited.length,132);eq((await c.execute("undo")).model,undefined);
  console.log(`Native section regions: ${checks} checks passed`);
}finally{await c.dispose();}
