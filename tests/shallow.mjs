// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
import {capturePreset,serializePreset,parsePreset} from "../src/presets.js";
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
const eq=(a,b)=>{assert.equal(a,b);checks++},ok=(v,m)=>{assert.ok(v,m);checks++},near=(a,b,t=1e-5)=>ok(Math.abs(a-b)<t,a+" != "+b);
const bytes=async x=>new Uint8Array(await (await x.blobSTEP()).arrayBuffer());
const open=async x=>(await s.execute("open",{file:await bytes(x)})).model;
const reject=async(d,p)=>{await assert.rejects(s.execute("edit",d),p);checks++};
function plate(lo,hi,holes){
 let p=makeBox(lo,hi);
 for(const [r,d,c,axis] of holes){const t=makeCylinder(r,d,c,axis),n=p.cut(t);p.delete();t.delete();p=n;}return p;
}
const down=[0,0,-1],up=[0,0,1],right=[1,0,0];
const part=plate([0,0,0],[50,36,9],[
 [2,4,[10,9,10],down],[2,6,[28,9,10],down],[2,11,[40,26,10],down],
 [1.5,4,[10,26,10],down],[1.5,5,[-1,18,4.5],right]
]);
const spare=plate([60,0,0],[78,14,9],[[2,4,[68,7,10],down]]);
const compound=makeCompound([part.clone(),spare.clone()]);
const occluded=plate([0,0,0],[36,24,9],[
 [2,4,[9,12,10],down],[2,4,[27,12,10],down],[2,3,[27,12,-1],up]
]);
const tops=m=>m.edges.filter(e=>e.bore&&e.center[2]>8.5&&e.center[0]<50);
const isCircle=(e,c,r)=>e.kind==="CIRCLE"&&e.closed&&Math.abs(e.radius-r)<1e-6&&e.center&&Math.hypot(...e.center.map((v,i)=>v-c[i]))<1e-6;
const at=(m,c,r)=>m.edges.find(e=>isCircle(e,c,r));
try{
 const stock=await open(compound),blind=tops(stock).filter(e=>e.bore.kind==="blind"&&Math.abs(e.radius-2)<1e-6).sort((a,b)=>a.center[0]-b.center[0]);
 eq(blind.length,2);near(blind[0].bore.depth,3);near(blind[1].bore.depth,5);
 const bodyKey=blind[0].bodyKeys[0],other=stock.bodies.find(b=>b.key!==bodyKey);
 const through=tops(stock).find(e=>e.bore.kind==="through"),wrong=tops(stock).find(e=>Math.abs(e.radius-1.5)<1e-6),
       otherRim=stock.edges.find(e=>e.bore&&e.center[0]>60);
 const req={mode:"shallow",target:"edge",revision:stock.revision,bodyKey,edges:blind.map(e=>e.key),size:2};
 for(const [d,p] of [
 [{...req,edges:[through.key]},/blind bore/],[{...req,edges:[blind[0].key,through.key]},/blind bore/],
 [{...req,edges:[blind[0].key,wrong.key]},/same original diameter/],[{...req,edges:[blind[0].key,otherRim.key]},/one body/],
 [{...req,edges:[blind[0].key,blind[0].key]},/distinct/],[{...req,revision:stock.revision-1},/stale/],
 [{...req,bodyKey:other.key},/scope/],[{...req,size:3},/smaller/],[{...req,size:5},/smaller/],
 [{...req,size:0},/positive/],[{...req,size:NaN},/positive/],[{...req,size:9},/smaller/],
 [{...req,size:11},/smaller/],[{...req,target:"face"},/opening rim/]
 ])await reject(d,p);
 const hist0=await s.execute("history");eq(hist0.revision,stock.revision);eq(hist0.history.operations.length,0);
 const expected=Math.PI*4*((3-2)+(5-2));
 const prev=await s.execute("preview",req);near(prev.model.volume-stock.volume,expected);
 eq(prev.model.revision,null);eq(prev.model.undo,0);near(prev.usedDepth,2);near(prev.usedSize,2);
 eq((await s.execute("history")).revision,stock.revision);
 const result=(await s.execute("edit",req)).model;near(result.volume-stock.volume,expected);eq(result.undo,1);eq(result.bodies.length,2);
 ok(result.bodies.some(b=>b.id===other.id));near(result.bodies.find(b=>b.id===other.id).volume,other.volume);
 for(const e of blind){
   const lip=at(result,e.center,2),floor=at(result,e.center.map((x,i)=>x+2*e.bore.axis[i]),2);
   ok(lip&&floor);eq(lip.bore.kind,"blind");near(lip.bore.depth,2);near(lip.bore.diameter,4);
 }
 const untouched=at(result,through.center,through.radius);eq(untouched.bore.kind,"through");near(untouched.bore.depth,through.bore.depth);
 const h=(await s.execute("history")).history.operations[0];eq(h.mode,"shallow");eq(h.count,2);near(h.requestedSize,2);near(h.usedDepth,2);
 const undone=(await s.execute("undo")).model;near(undone.volume,stock.volume);
 const redone=(await s.execute("redo")).model;near(redone.volume,result.volume);
 const ex=await s.execute("export"),re=(await s.execute("open",{file:new Uint8Array(await ex.file.arrayBuffer())})).model;
 eq(re.bodies.length,2);near(re.volume,result.volume);for(const e of blind){const lip=at(re,e.center,2);eq(lip.bore.kind,"blind");near(lip.bore.depth,2);}
 // A side-mounted hole proves native inward axis, not a hardcoded Z direction.
 const side=re.edges.find(e=>e.bore?.kind==="blind"&&e.center[0]<.01&&Math.abs(e.radius-1.5)<1e-6);
 ok(side);near(side.bore.depth,4);near(side.bore.axis[0],1);
 const sideResult=(await s.execute("edit",{mode:"shallow",revision:re.revision,edges:[side.key],size:1})).model;
 near(sideResult.volume-re.volume,Math.PI*1.5**2*3);near(at(sideResult,side.center,1.5).bore.depth,1);
 // A separate native solid occupying the second hole's fill interval forces
 // late-member failure after the first valid preview, without touching history.
 const insert=makeCylinder(1,1,[28,9,5],[0,0,1]);
 const blockedPart=makeCompound([part.clone(),spare.clone(),insert]);
 const blocked=await open(blockedPart),rims=tops(blocked).filter(e=>e.bore.kind==="blind"&&Math.abs(e.radius-2)<1e-6).sort((a,b)=>a.center[0]-b.center[0]);
 eq(rims.length,2);const q={mode:"shallow",revision:blocked.revision,size:2};
 const first=await s.execute("preview",{...q,edges:[rims[0].key]});near(first.model.volume-blocked.volume,Math.PI*4*(rims[0].bore.depth-2));
 await reject({...q,edges:rims.map(e=>e.key)},/intersects|connectivity|unselected body/);
 const hh=await s.execute("history");eq(hh.revision,blocked.revision);eq(hh.history.operations.length,0);
 const un=(await s.execute("export")).file,again=(await s.execute("open",{file:new Uint8Array(await un.arrayBuffer())})).model;
 near(again.volume,blocked.volume);eq(again.bodies.length,3);blockedPart.delete();
 const preset=capturePreset("Blind depth","edge","shallow",{size:2,depth:123,revision:9});
 eq(Object.keys(preset.params).join(","),"size");eq(parsePreset(serializePreset(preset)).params.size,2);
 if(process.env.STEP_SHALLOW_FILE)await writeFile(process.env.STEP_SHALLOW_FILE,await bytes(compound));
 console.log("PASS "+checks+" native blind bore shallowing checks; added "+expected.toFixed(6)+" mm3");
}finally{await s.dispose();for(const x of [occluded,compound,spare,part])x.delete();}
