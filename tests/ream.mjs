// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
const ok=(v,m)=>{assert.ok(v,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b,t=1e-5)=>ok(Math.abs(a-b)<t,a+" != "+b);
const bytes=async x=>new Uint8Array(await (await x.blobSTEP()).arrayBuffer());
const open=async x=>(await s.execute("open",{file:await bytes(x)})).model;
function plate(lo,hi,holes){
 let p=makeBox(lo,hi);
 for(const [x,y,r,top,depth] of holes){
   const t=makeCylinder(r,depth,[x,y,top],[0,0,-1]),n=p.cut(t);p.delete();t.delete();p=n;
 }return p;
}
const part=plate([0,0,0],[40,30,6],[[8,8,2,7,8],[32,8,2,7,8],[20,22,2,7,4],[8,22,1.5,7,8]]);
const spare=plate([48,0,0],[64,16,6],[[56,8,2,7,8]]);
const compound=makeCompound([part,spare]);
const overlap=plate([0,0,0],[30,22,6],[[9,11,2,7,8],[16.5,11,2,7,8]]);
try{
 const stock=await open(compound),rs=stock.edges.filter(e=>e.bore&&e.center[2]>5&&e.center[0]<40&&Math.abs(e.radius-2)<1e-6);
 eq(rs.length,3);eq(rs.filter(e=>e.bore.kind==="blind").length,1);
 const other=stock.bodies.find(b=>b.key!==rs[0].bodyKeys[0]);
 const req={revision:stock.revision,mode:"ream",target:"edge",edges:rs.map(e=>e.key),bodyKey:rs[0].bodyKeys[0],size:6};
 const reject=async(d,p)=>{await assert.rejects(s.execute("edit",d),p);checks++};
 await reject({...req,size:4},/exceed/);await reject({...req,size:3},/exceed/);
 await reject({...req,revision:stock.revision-1},/stale|revision/);
 const otherRim=stock.edges.find(e=>e.bore&&e.center[0]>48&&e.center[2]>5);
 const wrong=stock.edges.find(e=>e.bore&&Math.abs(e.radius-1.5)<1e-6);
 const through=rs.find(e=>e.bore.kind==="through");
 const opposite=stock.edges.find(e=>e.bore&&e.center[2]<1&&Math.abs(e.center[0]-through.center[0])<1e-6&&Math.abs(e.center[1]-through.center[1])<1e-6);
 await reject({...req,edges:[rs[0].key,wrong.key]},/same original diameter/);
 await reject({...req,edges:[rs[0].key,otherRim.key]},/one body/);
 ok(opposite);await reject({...req,edges:[through.key,opposite.key]},/one opening/);
 await reject({...req,size:20},/intersects|connectivity|candidate/);
 const expected=Math.PI*5*(6+6+3);
 const preview=await s.execute("preview",req);near(stock.volume-preview.model.volume,expected);
 eq(preview.model.revision,null);eq(preview.model.undo,0);eq(preview.usedDepth,undefined);
 const result=(await s.execute("edit",req)).model;near(stock.volume-result.volume,expected);eq(result.undo,1);eq(result.bodies.length,2);
 ok(result.bodies.some(b=>b.id===other.id));near(result.bodies.find(b=>b.id===other.id).volume,other.volume);
 for(const e of rs){
   const ring=(h)=>result.edges.find(f=>f.kind==="CIRCLE"&&f.closed&&Math.abs(f.radius-3)<1e-6&&f.center&&Math.hypot(f.center[0]-e.center[0],f.center[1]-e.center[1],f.center[2]-h)<1e-6);
   ok(ring(6));ok(ring(6-e.bore.depth));eq(ring(6).bore.kind,e.bore.kind);near(ring(6).bore.depth,e.bore.depth);
 }
 const undone=(await s.execute("undo")).model;near(undone.volume,stock.volume);
 const redone=(await s.execute("redo")).model;near(redone.volume,result.volume);
 const hist=await s.execute("history");eq(hist.history.operations[0].mode,"ream");eq(hist.history.operations[0].count,3);
 const ex=await s.execute("export"),re=(await s.execute("open",{file:new Uint8Array(await ex.file.arrayBuffer())})).model;
 near(re.volume,result.volume);eq(re.bodies.length,2);eq(re.edges.filter(e=>e.bore&&Math.abs(e.radius-3)<1e-6).length,5);
 const reamed= re.edges.find(e=>e.bore?.kind==="through"&&e.center[2]>5&&Math.abs(e.radius-3)<1e-6);
 ok(reamed);const seat=(await s.execute("edit",{revision:re.revision,mode:"counterseat",edges:[reamed.key],size:8.2,depth:.4,angle:90})).model;
 near(re.volume-seat.volume,Math.PI*(.4*(4.1**2-9)+1.1*((4.1**2+4.1*3+9)/3-9)));
 const b=await open(overlap),rims=b.edges.filter(e=>e.bore&&e.center[2]>5);
 const q={revision:b.revision,mode:"ream",size:8.2};
 for(const e of rims)near(b.volume-(await s.execute("preview",{...q,edges:[e.key]})).model.volume,Math.PI*(4.1**2-4)*6);
 await reject({...q,edges:rims.map(e=>e.key)},/intersects/);
 eq((await s.execute("history")).history.operations.length,0);
 const unchanged=(await s.execute("export")).file;
 near((await s.execute("open",{file:new Uint8Array(await unchanged.arrayBuffer())})).model.volume,b.volume);
 if(process.env.STEP_REAM_FILE)await writeFile(process.env.STEP_REAM_FILE,await bytes(compound));
 console.log("PASS "+checks+" native bore enlargement checks");
}finally{await s.dispose();for(const x of [overlap,compound,spare,part])x.delete();}
