// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
const ok=(v,m)=>{assert.ok(v,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b,t=1e-5)=>ok(Math.abs(a-b)<t,a+" != "+b);
const refusal=async(data,pattern)=>{await assert.rejects(s.execute("edit",data),pattern);checks++;};
const bytes=async x=>new Uint8Array(await (await x.blobSTEP()).arrayBuffer());
const open=async x=>(await s.execute("open",{file:await bytes(x)})).model;
const plate=(lo,hi,holes)=>{
  let p=makeBox(lo,hi);
  for(const [x,y,r] of holes){
    const t=makeCylinder(r,hi[2]-lo[2]+2,[x,y,lo[2]-1]),next=p.cut(t);p.delete();t.delete();p=next;
  }
  return p;
};
const fixture=plate([0,0,0],[40,30,6],[[8,8,2],[32,8,2],[8,22,2],[32,22,2],[20,15,1.5]]);
const spare=plate([48,0,0],[64,16,6],[[56,8,2]]);
const compound=makeCompound([fixture,spare]);
const overlap=plate([0,0,0],[30,22,6],[[9,11,2],[16.5,11,2]]);
const seventeen=plate([0,0,0],[86,86,6],[...Array.from({length:16},(_,i)=>[8+20*(i%4),8+20*Math.floor(i/4),2]),[78,78,2]]);
try{
  const stock=await open(compound),rims=stock.edges.filter(e=>e.bore&&e.center[2]>5&&e.center[0]<40&&Math.abs(e.radius-2)<1e-6);
  const selected=rims.map(e=>e.key),first=rims[0];eq(rims.length,4);
  const other=stock.bodies.find(b=>b.key!==first.bodyKeys[0]),wrongDiameter=stock.edges.find(e=>e.bore&&Math.abs(e.radius-1.5)<1e-6&&e.center[2]>5);
  const crossBody=stock.edges.find(e=>e.bore&&e.center[0]>48&&e.center[2]>5);
  const opposite=stock.edges.find(e=>e.bore&&e.center[2]<1&&Math.abs(e.center[0]-first.center[0])<1e-6&&Math.abs(e.center[1]-first.center[1])<1e-6);
  ok(wrongDiameter&&crossBody&&opposite&&other);
  const req={revision:stock.revision,mode:"counterseat",target:"edge",edges:selected,bodyKey:first.bodyKeys[0],size:8.2,depth:.4,angle:90};
  await refusal({...req,revision:stock.revision-1},/stale|revision/);
  await refusal({...req,edges:[first.key,first.key]},/distinct/);
  await refusal({...req,edges:[first.key,wrongDiameter.key]},/same original diameter/);
  await refusal({...req,edges:[first.key,crossBody.key],bodyKey:undefined},/one body/);
  await refusal({...req,edges:[first.key,opposite.key]},/one opening/);
  await refusal({...req,bodyKey:other.key},/outside/);
  await refusal({...req,depth:5},/leave the original bore/);
  await refusal({...req,edges:[first.key,99999]},/straight/);
  eq(await s.execute("undo").then(x=>x.model),undefined);
  const all=await s.execute("preview",req),R=4.1,r=2,depth=2.1,expected=4*Math.PI*(.4*(R*R-r*r)+depth*((R*R+R*r+r*r)/3-r*r));
  near(all.usedDepth,2.5);near(stock.volume-all.model.volume,expected);eq(all.model.revision,null);eq(all.model.undo,0);
  eq(all.model.bodies.length,2);ok(all.model.bodies.some(b=>b.id===other.id));
  near(all.model.bodies.find(b=>b.id===other.id).volume,other.volume);
  const reverse=await s.execute("preview",{...req,edges:selected.slice().reverse()});near(reverse.model.volume,all.model.volume);
  const committed=(await s.execute("edit",req)).model;near(committed.volume,all.model.volume);eq(committed.undo,1);eq(committed.redo,0);
  for(const e of rims){
    const ring=(radius,z)=>committed.edges.some(f=>f.kind==="CIRCLE"&&Math.abs(f.radius-radius)<1e-6&&f.center&&Math.hypot(f.center[0]-e.center[0],f.center[1]-e.center[1],f.center[2]-z)<1e-6);
    ok(ring(4.1,6));ok(ring(4.1,5.6));ok(ring(2,3.5));ok(ring(2,0));
  }
  const undo=(await s.execute("undo")).model;near(undo.volume,stock.volume);eq(undo.undo,0);eq(undo.redo,1);
  const eligible=undo.edges.filter(e=>e.bore&&e.center[2]>5&&e.center[0]<40&&Math.abs(e.radius-2)<1e-6);
  await refusal({...req,revision:undo.revision,edges:eligible.map(e=>e.key),bodyKey:eligible[0].bodyKeys[0],depth:5},/leave the original bore/);
  const redo=(await s.execute("redo")).model;near(redo.volume,committed.volume);eq(redo.undo,1);
  const exported=await s.execute("export"),step=await exported.file.text();
  ok(step.includes("CONICAL_SURFACE"));ok(step.includes("CYLINDRICAL_SURFACE"));
  const reopened=(await s.execute("open",{file:new Uint8Array(await exported.file.arrayBuffer())})).model;near(reopened.volume,committed.volume);eq(reopened.bodies.length,2);
  near(reopened.bodies.find(b=>Math.abs(b.volume-other.volume)<1e-5).volume,other.volume);
  eq(reopened.undo,0);
  // The same native batch path handles simple counterbore and countersink.
  for(const mode of ["counterbore","countersink"]){
    const a=await open(compound),rs=a.edges.filter(e=>e.bore&&e.center[2]>5&&e.center[0]<40&&Math.abs(e.radius-2)<1e-6);
    const result=await s.execute("edit",{revision:a.revision,mode,edges:rs.map(e=>e.key),size:8.2,depth:1,angle:90});
    near(a.volume-result.model.volume,4*Math.PI*(mode==="counterbore"?(R*R-r*r):depth*((R*R+R*r+r*r)/3-r*r)));
    eq(result.model.undo,1);eq(result.model.bodies.length,2);
  }
  // Each opening works in isolation; their enlarged lips overlap with each
  // other only. The second native cut must refuse and roll back the entire batch.
  const b=await open(overlap),rs=b.edges.filter(e=>e.bore&&e.center[2]>5);eq(rs.length,2);
  const base={revision:b.revision,mode:"counterbore",size:8.2,depth:1};
  for(const x of rs){const p=await s.execute("preview",{...base,edges:[x.key]});near(b.volume-p.model.volume,Math.PI*(R*R-r*r));}
  await refusal({...base,edges:rs.map(e=>e.key)},/previously selected finish|intersects/);
  await assert.rejects(s.execute("preview",{...base,edges:rs.map(e=>e.key)}),/previously selected finish|intersects/);checks++;
  eq(await s.execute("undo").then(x=>x.model),undefined);
  eq(await s.execute("redo").then(x=>x.model),undefined);
  const ex=await s.execute("export"),unchanged=(await s.execute("open",{file:new Uint8Array(await ex.file.arrayBuffer())})).model;
  near(unchanged.volume,b.volume);eq(unchanged.edges.filter(e=>e.bore).length,4);
  // The advertised bound is real. Seventeen independently recognized
  // openings refuse as one batch; sixteen fit without changing the spare rim.
  const large=await open(seventeen),pattern=large.edges.filter(e=>e.bore&&e.center[2]>5);
  eq(pattern.length,17);
  const largeReq={revision:large.revision,mode:"counterbore",size:8.2,depth:1,edges:pattern.map(e=>e.key)};
  await refusal(largeReq,/1–16|distinct/);
  eq(await s.execute("undo").then(x=>x.model),undefined);
  const sixteen=(await s.execute("edit",{...largeReq,edges:largeReq.edges.slice(0,16)})).model;
  near(large.volume-sixteen.volume,16*Math.PI*(R*R-r*r));eq(sixteen.undo,1);eq(sixteen.edges.filter(e=>e.bore).length,2);
  const allRestored=(await s.execute("undo")).model;near(allRestored.volume,large.volume);eq(allRestored.edges.filter(e=>e.bore).length,34);
  if(process.env.STEP_BATCH_FILE)await writeFile(process.env.STEP_BATCH_FILE,await bytes(compound));
  console.log("PASS "+checks+" native batch bore checks");
}finally{await s.dispose();for(const x of [seventeen,overlap,compound,spare,fixture])x.delete();}
