// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound,importSTEP} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),wasm=await readFile(require.resolve("replicad-opencascadejs/wasm"));
const c=await createStepSession(wasm);let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
const near=(a,b,t=1e-6)=>{assert(Number.isFinite(a)&&Math.abs(a-b)<t,`${a} != ${b}`);checks++;};
const open=async s=>{try{return (await c.execute("open",{file:await (await s.blobSTEP()).arrayBuffer()})).model;}finally{s.delete();}};
const query=(m,axis,offset,extra={})=>({revision:m.revision,axis,offset,...extra});
async function contours(m,q,expectedCount,expectedLength){
  const before=await c.execute("history");
  const r=await c.execute("exportSection",q);
  eq(r.revision,m.revision);eq(r.edgeCount,expectedCount);near(r.length,expectedLength);
  const result=await importSTEP(r.file);
  try{
    const faces=result.faces;try{eq(faces.length,0);}finally{faces.forEach(f=>f.delete());}
    const curves=result.edges;try{eq(curves.length,expectedCount);
    near(curves.reduce((sum,e)=>sum+e.length,0),expectedLength);
    for(const edge of curves){
      for(const t of [0,.25,.5,.75,1]){
        const v=edge.pointAt(t);try{near(v.toTuple().reduce((sum,x,i)=>sum+x*r.normal[i],0),r.coordinate,1e-5);}finally{v.delete();}
      }
    }
    // Returned analytic geometry remains a native curve, not line segments.
    eq(curves.some(e=>e.geomType==="CIRCLE"),q.axis!=="x"&&expectedCount===5);}
    finally{curves.forEach(e=>e.delete());}
  }finally{result.delete();}
  eq(await c.execute("history"),before);
  return r;
}
try{
  const stock=makeBox([-6,-4,-2],[6,4,2]),hole=makeCylinder(2,8,[0,0,-4]),part=stock.cut(hole);stock.delete();hole.delete();
  const m=await open(part.clone()),z=query(m,"z",0);
  await contours(m,z,5,40+4*Math.PI);
  await contours(m,query(m,"x",0),8,24);
  await assert.rejects(c.execute("exportSection",query(m,"z",20)),/no native section/);checks++;
  await assert.rejects(c.execute("exportSection",{...z,revision:null}),/stale/);checks++;
  const remesh=(await c.execute("remesh",{tolerance:.15})).model;
  await assert.rejects(c.execute("exportSection",z),/stale/);checks++;
  await contours(remesh,query(remesh,"z",0),5,40+4*Math.PI);
  const rotated=part.rotate(35,[0,0,0],[0,1,0]);part.delete();
  const translated=rotated.translate([1400,-700,900]);rotated.delete();
  const tilted=await open(translated),face=tilted.faces.find(f=>f.kind==="PLANE"&&f.normal?.[0]>.4&&f.normal?.[2]>.7);
  assert(face);checks++;
  await contours(tilted,query(tilted,"face",-2,{faceKey:face.key}),5,40+4*Math.PI);
  const coordinate=face.normal.reduce((sum,x,i)=>sum+x*face.planeOrigin[i],0)-2;
  await contours(tilted,query(tilted,"custom",coordinate,{normal:face.normal}),5,40+4*Math.PI);
  const full=(await c.execute("export")).file,restored=(await c.execute("open",{file:await full.arrayBuffer()})).model;
  near(restored.volume,tilted.volume);eq(restored.bodies.length,1);eq(restored.faces.length,tilted.faces.length);
  const a=makeBox([0,0,0],[4,4,4]),b=makeBox([7,0,0],[11,4,4]),compound=makeCompound([a,b]);a.delete();b.delete();
  const multi=await open(compound);await contours(multi,query(multi,"z",2),8,32);
  eq((await c.execute("undo")).model,undefined);
  console.log(`Native section contour STEP: ${checks} checks passed`);
}finally{await c.dispose();}
