// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),cad=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
const box=makeBox([0,0,0],[20,16,5]),tool=makeCylinder(3,7,[8,8,-1],[0,0,1]),plate=box.cut(tool),pin=makeCylinder(4,7,[30,8,12],[0,0,1]),compound=makeCompound([plate,pin]);
let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++},ok=x=>{assert.ok(x);checks++},near=(a,b,t=.1)=>ok(Math.abs(a-b)<t);
const bytes=async b=>new Uint8Array(await b.arrayBuffer());
function audit(r,expectedMin,expectedMax,volume){
  const {positions,triangles}=r.mesh,min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  ok(positions instanceof Float32Array);ok(triangles instanceof Uint32Array);ok(triangles.length>0&&triangles.length%3===0);
  let sum=0;
  for(let i=0;i<triangles.length;i+=3){
    const v=[0,1,2].map(j=>[...positions.subarray(triangles[i+j]*3,triangles[i+j]*3+3)]);
    for(const p of v)for(let j=0;j<3;j++){min[j]=Math.min(min[j],p[j]);max[j]=Math.max(max[j],p[j]);}
    sum+=(v[0][0]*(v[1][1]*v[2][2]-v[1][2]*v[2][1])+v[0][1]*(v[1][2]*v[2][0]-v[1][0]*v[2][2])+v[0][2]*(v[1][0]*v[2][1]-v[1][1]*v[2][0]))/6;
  }
  min.forEach((x,i)=>near(x,expectedMin[i]));max.forEach((x,i)=>near(x,expectedMax[i]));near(Math.abs(sum),volume,volume*.025);
  return triangles.length;
}
try{
 const fixture=await bytes(await compound.blobSTEP());if(process.env.SCOPED_STL_FIXTURE)await writeFile(process.env.SCOPED_STL_FIXTURE,fixture);
 const m=(await cad.execute("open",{file:fixture})).model,a=m.bodies.find(b=>b.volume>1000),b=m.bodies.find(b=>b.volume<1000);
 eq(m.bodies.length,2);ok(a&&b);
 const initial=await cad.execute("history");
 for(const req of [{},{revision:m.revision,bodyKey:999},{revision:null,bodyKey:a.key}]){
  await assert.rejects(cad.execute("meshBody",req),/stale|ambiguous/);checks++;
 }
 const mesh=(model,body)=>cad.execute("meshBody",{revision:model.revision,bodyKey:body.key});
 const aa=await mesh(m,a),bb=await mesh(m,b);
 eq(aa.revision,m.revision);eq(aa.bodyKey,a.key);near(aa.volume,a.volume,1e-8);
 audit(aa,[0,0,0],[20,16,5],a.volume);const coarse=audit(bb,[26,4,12],[34,12,19],b.volume);
 eq(await cad.execute("history"),initial);
 const rim=m.edges.find(e=>e.bodyKeys[0]===a.key&&e.kind==="CIRCLE"&&e.center[2]>4.9);
 const req={mode:"chamfer",size:.3,target:"edge",edges:[rim.key],revision:m.revision,bodyKey:a.key};
 const preview=(await cad.execute("preview",req)).model;
 await assert.rejects(cad.execute("meshBody",{revision:preview.revision,bodyKey:a.key}),/stale/);checks++;
 eq((await mesh(m,a)).mesh.triangles,aa.mesh.triangles);
 const edited=(await cad.execute("edit",req)).model;
 await assert.rejects(mesh(m,a),/stale/);checks++;
 const newA=edited.bodies.find(x=>x.volume>1000),newB=edited.bodies.find(x=>x.volume<1000);
 ok(newA.volume<a.volume);eq(b.id,newB.id);
 audit(await mesh(edited,newA),[0,0,0],[20,16,5],newA.volume);
 const fine=(await cad.execute("remesh",{tolerance:.01})).model;
 await assert.rejects(mesh(edited,newA),/stale/);checks++;
 const f=await mesh(fine,fine.bodies.find(x=>x.id===b.id));
 ok(audit(f,[26,4,12],[34,12,19],b.volume)>coarse);
 eq((await cad.execute("history")).history.currentStep,1);
 const reopened=(await cad.execute("open",{file:await bytes((await cad.execute("export")).file)})).model;
 eq(reopened.bodies.length,2);near(reopened.volume,edited.volume,1e-7);
 console.log("PASS",checks,"native scoped tessellation assertions, curved separated solid, edited bore plate, revision, quality and full STEP");
}finally{[compound,pin,plate,tool,box].forEach(x=>x.delete());await cad.dispose();}
