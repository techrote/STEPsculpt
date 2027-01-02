// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let n=0;
const eq=(a,b)=>{assert.deepEqual(a,b);n++},ok=(a,m)=>{assert.ok(a,m);n++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,a+" != "+b);
const get=async()=> (await s.execute("history")).history;
const reject=async(op,d,re)=>{await assert.rejects(s.execute(op,d),re);n++};
const bytes=async shape=>new Uint8Array(await (await shape.blobSTEP()).arrayBuffer());
function plate(holes,width,height){
  let p=makeBox([0,0,0],[width,height,6]);
  for(const [x,y] of holes){
    const tool=makeCylinder(2,8,[x,y,-1]),next=p.cut(tool);p.delete();tool.delete();p=next;
  }
  return p;
}
try {
  const p=plate([[8,8],[24,8]],32,18),b=makeBox([40,0,0],[64,20,9]),c=makeCompound([p,b]);
  const original=await bytes(c);p.delete();b.delete();c.delete();
  if(process.env.STEP_HISTORY_FILE)await writeFile(process.env.STEP_HISTORY_FILE,original);
  const m=(await s.execute("open",{file:original})).model;
  eq(m.history,{origin:"open",firstStep:0,currentStep:0,operations:[]});
  const rims=m.edges.filter(e=>e.bore&&e.center[2]>5);
  eq(rims.length,2);
  const request={revision:m.revision,mode:"counterseat",target:"edge",edges:rims.map(e=>e.key),size:8.2,depth:.4,angle:90,bodyKey:rims[0].bodyKeys[0]};
  const preview=await s.execute("preview",request);
  eq(preview.model.history,m.history);eq(preview.model.revision,null);
  await reject("edit",{...request,depth:9},/leave the original bore/);
  eq(await get(),m.history);
  const a=(await s.execute("edit",request)).model;near(a.volume,preview.model.volume);eq(a.undo,1);
  const rec=a.history.operations[0];eq(rec.step,1);eq(rec.count,2);eq(rec.requestedSize,8.2);eq(rec.usedSize,8.2);eq(rec.requestedDepth,.4);near(rec.usedDepth,2.5);eq(rec.bodyKey,request.bodyKey);near(rec.beforeVolume,m.volume);near(rec.afterVolume,a.volume);
  const top=a.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.planeOrigin[2]-9)<1e-5);
  ok(top);
  const d=(await s.execute("edit",{revision:a.revision,mode:"recess",target:"face",edges:[top.key],size:2,depth:1,bodyKey:top.bodyKeys[0]})).model;
  near(a.volume-d.volume,20*16);eq(d.history.operations.map(x=>x.mode),["counterseat","recess"]);eq(d.history.currentStep,2);
  const pkey=d.edges.find(e=>e.kind==="LINE"&&e.length>12&&e.tips?.length===2&&e.tips.every(t=>t.point[2]===0&&t.point[0]>=40));
  ok(pkey);
  const e=(await s.execute("edit",{revision:d.revision,mode:"chamfer",edges:[pkey.key],size:.4,angle:45,bodyKey:pkey.bodyKeys[0]})).model;
  eq(e.history.currentStep,3);eq(e.undo,3);eq(e.redo,0);ok(e.volume<d.volume);
  const old=(await s.execute("restore",{revision:e.revision,step:0})).model;
  near(old.volume,m.volume);eq(old.undo,0);eq(old.redo,3);eq(old.history.operations,e.history.operations);eq(old.history.currentStep,0);
  await reject("restore",{revision:e.revision,step:2},/stale/);
  await reject("restore",{revision:old.revision,step:4},/not retained/);
  await reject("restore",{revision:old.revision,step:1.5},/not retained/);
  const h=await get();h.operations[0].mode="broken";eq((await get()).operations[0].mode,"counterseat");
  const two=(await s.execute("restore",{revision:old.revision,step:2})).model;near(two.volume,d.volume);eq(two.undo,2);eq(two.redo,1);
  eq((await s.execute("restore",{revision:two.revision,step:2})).model,undefined);
  const end=(await s.execute("redo")).model;near(end.volume,e.volume);eq(end.history.currentStep,3);
  const again=(await s.execute("undo")).model;near(again.volume,d.volume);
  const remesh=(await s.execute("remesh",{tolerance:.15})).model;near(remesh.volume,d.volume);eq(remesh.history,again.history);
  const candidate=remesh.edges.find(g=>g.kind==="LINE"&&g.length>12&&g.tips?.length===2&&g.tips.every(t=>t.point[2]===0&&t.point[0]>=40));
  await reject("edit",{revision:remesh.revision,mode:"chamfer",edges:[999999],size:1},/unknown/);
  eq((await get()).operations.length,3);
  const pv=(await s.execute("preview",{revision:remesh.revision,mode:"chamfer",edges:[candidate.key],size:.2,angle:45,bodyKey:candidate.bodyKeys[0]})).model;
  eq(pv.history,remesh.history);eq(pv.redo,1);
  const branched=(await s.execute("edit",{revision:remesh.revision,mode:"chamfer",edges:[candidate.key],size:.2,angle:45,bodyKey:candidate.bodyKeys[0]})).model;
  eq(branched.redo,0);eq(branched.history.operations.at(-1).usedSize,.2);ok(branched.volume!==e.volume);
  eq((await s.execute("redo")).model,undefined);
  const f=(await s.execute("export")).file;
  const opened=(await s.execute("open",{file:new Uint8Array(await f.arrayBuffer())})).model;near(opened.volume,branched.volume);eq(opened.bodies.length,2);eq(opened.history.operations,[]);eq(opened.history.currentStep,0);
  const demo=(await s.execute("demo")).model,short=demo.edges.find(x=>Math.abs(x.length-15)<1e-6);
  ok(short);
  const limited=(await s.execute("edit",{revision:demo.revision,mode:"chamfer",edges:[short.key],size:20,clamp:true})).model;
  eq(limited.history.origin,"demo");eq(limited.history.operations[0].requestedSize,20);near(limited.history.operations[0].usedSize,6.75);eq(limited.history.operations[0].clamp,true);
  // The real native stack's existing 20-edit bound also bounds receipts.
  const grid=Array.from({length:21},(_,i)=>[7+(i%7)*12,7+Math.floor(i/7)*12]),many=plate(grid,86,38);
  let cur=(await s.execute("open",{file:await bytes(many)})).model;many.delete();
  let firstVolume;
  for(let i=0;i<21;i++){
    const r=cur.edges.find(x=>x.bore&&x.center[2]>5);
    ok(r,"Unfinished opening "+i);
    cur=(await s.execute("edit",{revision:cur.revision,mode:"counterbore",edges:[r.key],size:5,depth:.15})).model;
    if(i===0)firstVolume=cur.volume;
  }
  eq(cur.undo,20);eq(cur.history.firstStep,1);eq(cur.history.currentStep,21);eq(cur.history.operations.length,20);eq(cur.history.operations[0].step,2);
  await reject("restore",{revision:cur.revision,step:0},/not retained/);
  const first=(await s.execute("restore",{revision:cur.revision,step:1})).model;near(first.volume,firstVolume);eq(first.redo,20);eq(first.history.operations.length,20);
  const restored=(await s.execute("restore",{revision:first.revision,step:21})).model;near(restored.volume,cur.volume);eq(restored.undo,20);
  console.log("PASS "+n+" native history checks: compound two-step finishing, direct restoration, branch, guards and 20-step retention.");
}finally{await s.dispose()}

