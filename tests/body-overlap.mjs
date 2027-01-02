// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++},near=(a,b)=>{assert.ok(Math.abs(a-b)<1e-6,a+" != "+b);checks++};
const reject=async(r,re)=>{await assert.rejects(c.execute("bodyOverlap",r),re);checks++};
const open=async(parts,fixture=false)=>{
 const cpd=makeCompound(parts);let bytes;try{bytes=new Uint8Array(await (await cpd.blobSTEP()).arrayBuffer());}finally{cpd.delete();parts.forEach(p=>p.delete());}
 if(fixture&&process.env.STEP_OVERLAP_FIXTURE)await writeFile(process.env.STEP_OVERLAP_FIXTURE,bytes);
 return (await c.execute("open",{file:bytes})).model;
};
const req=(m,a,b)=>({revision:m.revision,keys:[a.key,b.key]});
const body=(m,v)=>{const a=m.bodies.find(b=>Math.abs(b.volume-v)<1e-6);assert.ok(a);checks++;return a};
const probe=(m,a,b)=>c.execute("bodyOverlap",req(m,a,b));
const shared=async(m,a,b,v,count=1)=>{
 const r=await probe(m,a,b);eq(r.revision,m.revision);eq(r.keys,[a.key,b.key]);near(r.volume,v);eq(r.components,count);
 eq(r.status,count?"positive":"no-positive-volume");
 console.log("Native common:",a.volume,b.volume,"=>",r.volume,r.components);
};
try{
 const m=await open([makeBox([0,0,0],[10,8,6]),makeBox([7,2,1],[13,7,5]),makeBox([10,0,0],[14,2,2]),makeBox([20,0,0],[23,2,2]),makeBox([1,1,1],[2,2,2])],true);
 eq(m.bodies.length,5);const a=body(m,480),b=body(m,120),touch=body(m,16),gap=body(m,12),inside=body(m,1);
 const h=await c.execute("history");
 await shared(m,a,b,60);await shared(m,b,a,60);await shared(m,a,touch,0,0);await shared(m,a,gap,0,0);
 await shared(m,a,inside,1);
 await reject(req(m,a,a),/distinct/);await reject({...req(m,a,b),keys:[a.key,999]},/unknown/i);
 await reject({...req(m,a,b),revision:null},/stale/);await reject({...req(m,a,b),keys:[a.key]},/distinct/);
 await reject({...req(m,a,b),keys:[String(a.key),b.key]},/distinct/);
 const mutable=req(m,a,b),queued=c.execute("bodyOverlap",mutable);mutable.keys[1]=999;near((await queued).volume,60);
 eq(await c.execute("history"),h);eq((await c.execute("undo")).model,undefined);
 const remesh=(await c.execute("remesh",{tolerance:.15})).model;await reject(req(m,a,b),/stale/);
 await shared(remesh,body(remesh,480),body(remesh,120),60);eq(remesh.undo,0);
 const f=(await c.execute("export")).file;const reopen=(await c.execute("open",{file:await f.arrayBuffer()})).model;
 eq(reopen.bodies.length,5);near(reopen.volume,m.volume);await shared(reopen,body(reopen,480),body(reopen,120),60);
 // A pin in an analytic hole has overlapping native bounding boxes but no common material.
 const stock=makeBox([0,0,0],[10,10,5]),drill=makeCylinder(2,7,[5,5,-1],[0,0,1]),bored=stock.cut(drill);
 stock.delete();drill.delete();
 const hole=await open([bored,makeCylinder(1,3,[5,5,1],[0,0,1])]);
 await shared(hole,body(hole,500-20*Math.PI),body(hole,3*Math.PI),0,0);
 // Stepped pin overlapping the bore wall; exact analytic annulus common.
 const s2=makeBox([0,0,0],[10,10,5]),d2=makeCylinder(2,7,[5,5,-1],[0,0,1]),b2=s2.cut(d2);
 s2.delete();d2.delete();const intr=await open([b2,makeCylinder(3,3,[5,5,1],[0,0,1])]);
 await shared(intr,body(intr,500-20*Math.PI),body(intr,27*Math.PI),15*Math.PI);
 console.log("PASS",checks,"native body overlap checks");
}finally{await c.dispose();}

