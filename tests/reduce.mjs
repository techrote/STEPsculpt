// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
import {capturePreset,parsePreset,serializePreset} from "../src/presets.js";
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
const ok=(v,m)=>{assert.ok(v,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b,t=1e-5)=>ok(Math.abs(a-b)<t,a+" != "+b);
const bytes=async x=>new Uint8Array(await (await x.blobSTEP()).arrayBuffer());
const open=async x=>(await s.execute("open",{file:await bytes(x)})).model;
const down=[0,0,-1],right=[1,0,0];
function plate(lo,hi,holes){
 let p=makeBox(lo,hi);
 for(const [r,d,c,axis] of holes){const t=makeCylinder(r,d,c,axis),n=p.cut(t);p.delete();t.delete();p=n;}
 return p;
}
const part=plate([0,0,0],[50,36,9],[
 [2,11,[10,9,10],down],[2,6,[28,9,10],down],
 [1.5,4,[10,26,10],down],[1.5,5,[-1,18,4.5],right]
]);
const spare=plate([60,0,0],[78,14,9],[[2,4,[68,7,10],down]]);
const compound=makeCompound([part.clone(),spare.clone()]);
const insert=makeCylinder(1.5,3,[10,9,3],[0,0,1]),blocked=makeCompound([part.clone(),spare.clone(),insert.clone()]);
const at=(m,c,r)=>m.edges.find(e=>e.kind==="CIRCLE"&&e.closed&&Math.abs(e.radius-r)<1e-6&&e.center&&Math.hypot(...e.center.map((v,i)=>v-c[i]))<1e-6);
const reject=async(d,p)=>{await assert.rejects(s.execute("edit",d),p);checks++};
try {
 const stock=await open(compound),rs=stock.edges.filter(e=>e.bore&&e.center[2]>8.5&&e.center[0]<50&&Math.abs(e.radius-2)<1e-6).sort((a,b)=>a.center[0]-b.center[0]);
 eq(rs.length,2);eq(rs[0].bore.kind,"through");eq(rs[1].bore.kind,"blind");near(rs[0].bore.depth,9);near(rs[1].bore.depth,5);
 const bodyKey=rs[0].bodyKeys[0],other=stock.bodies.find(b=>b.key!==bodyKey);
 const q={mode:"reduce",target:"edge",revision:stock.revision,bodyKey,edges:rs.map(e=>e.key),size:2};
 const opposite=at(stock,[10,9,0],2),wrong=at(stock,[10,26,9],1.5),otherRim=at(stock,[68,7,9],2);
 for(const [d,p] of [
  [{...q,size:4},/smaller/],[{...q,size:5},/smaller/],[{...q,size:0},/positive/],
  [{...q,size:NaN},/positive/],[{...q,revision:stock.revision-1},/stale/],
  [{...q,edges:[rs[0].key,opposite.key]},/one opening/],[{...q,edges:[rs[0].key,wrong.key]},/same original diameter/],
  [{...q,edges:[rs[0].key,otherRim.key]},/one body/],[{...q,bodyKey:other.key},/scope/],
  [{...q,edges:[rs[0].key,rs[0].key]},/distinct/],[{...q,target:"face"},/opening rim/]
 ])await reject(d,p);
 const h0=await s.execute("history");eq(h0.revision,stock.revision);eq(h0.history.operations.length,0);
 const volume=Math.PI*3*14;
 const preview=await s.execute("preview",q);near(preview.model.volume-stock.volume,volume);eq(preview.model.revision,null);eq(preview.model.undo,0);eq(preview.usedDepth,undefined);
 eq((await s.execute("history")).revision,stock.revision);
 const result=(await s.execute("edit",q)).model;near(result.volume-stock.volume,volume);eq(result.undo,1);eq(result.bodies.length,2);
 ok(result.bodies.some(b=>b.id===other.id));near(result.bodies.find(b=>b.id===other.id).volume,other.volume);
 for(const r of rs){const lip=at(result,r.center,1),floor=at(result,r.center.map((v,i)=>v+r.bore.axis[i]*r.bore.depth),1);
   ok(lip&&floor);eq(lip.bore.kind,r.bore.kind);near(lip.bore.depth,r.bore.depth);near(lip.bore.diameter,2);
   ok(!at(result,r.center,2));}
 eq((await s.execute("history")).history.operations[0].mode,"reduce");
 near((await s.execute("undo")).model.volume,stock.volume);near((await s.execute("redo")).model.volume,result.volume);
 const ex=await s.execute("export"),re=(await s.execute("open",{file:new Uint8Array(await ex.file.arrayBuffer())})).model;
 near(re.volume,result.volume);eq(re.bodies.length,2);
 for(const e of rs){const r=at(re,e.center,1);ok(r);eq(r.bore.kind,e.bore.kind);near(r.bore.depth,e.bore.depth);}
 const side=re.edges.find(e=>e.bore?.kind==="blind"&&e.center[0]<.01&&Math.abs(e.radius-1.5)<1e-6);
 ok(side);near(side.bore.axis[0],1);near(side.bore.depth,4);
 const sideResult=(await s.execute("edit",{revision:re.revision,mode:"reduce",size:2,edges:[side.key]})).model;
 near(sideResult.volume-re.volume,Math.PI*(2.25-1)*4);near(at(sideResult,side.center,1).bore.depth,4);
 // An opposite-end through hole in a single native solid is a positive
 // independent axis control. The reduced bore remains a normal finish target.
 const lone=await open(part),bottom=at(lone,[10,9,0],2);ok(bottom);near(bottom.bore.axis[2],1);
 const bottomResult=(await s.execute("edit",{revision:lone.revision,mode:"reduce",size:2,edges:[bottom.key]})).model;
 near(bottomResult.volume-lone.volume,Math.PI*3*9);eq(bottomResult.bodies.length,1);
 const small=at(bottomResult,[10,9,0],1);ok(small);eq(small.bore.kind,"through");near(small.bore.depth,9);
 const seat=(await s.execute("edit",{revision:bottomResult.revision,mode:"counterbore",size:3,depth:1,edges:[small.key]})).model;
 near(bottomResult.volume-seat.volume,Math.PI*1.25);
 // The distinct solid deliberately lies in the annulus to be filled. A batch
 // where a prior member passes must still refuse atomically.
 const b=await open(blocked),top=b.edges.filter(e=>e.bore&&e.center[2]>8.5&&e.center[0]<50&&Math.abs(e.radius-2)<1e-6).sort((a,b)=>b.center[0]-a.center[0]);
 eq(top.length,2);
 const first=await s.execute("preview",{mode:"reduce",revision:b.revision,size:2,edges:[top[0].key]});near(first.model.volume-b.volume,Math.PI*3*5);
 await reject({mode:"reduce",revision:b.revision,size:2,edges:top.map(e=>e.key)},/connectivity|unselected body|intersects/);
 const hh=await s.execute("history");eq(hh.revision,b.revision);eq(hh.history.operations.length,0);
 const again=(await s.execute("open",{file:new Uint8Array(await (await s.execute("export")).file.arrayBuffer())})).model;
 near(again.volume,b.volume);eq(again.bodies.length,3);
 const p=capturePreset("Printer fit","edge","reduce",{size:2,revision:999,depth:8});eq(Object.keys(p.params).join(","),"size");eq(parsePreset(serializePreset(p)).params.size,2);
 if(process.env.STEP_REDUCE_FILE)await writeFile(process.env.STEP_REDUCE_FILE,await bytes(compound));
 console.log("PASS "+checks+" native bore reduction checks; added "+volume.toFixed(6)+" mm3");
}finally{await s.dispose();for(const x of [blocked,insert,compound,spare,part])x.delete();}
