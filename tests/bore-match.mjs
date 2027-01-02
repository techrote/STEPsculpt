// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
import {matchingBoreKeys} from "../src/inspection.js";
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++},ok=(a)=>{assert.ok(a);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5);
const plate=(lo,hi,holes)=>{
  let p=makeBox(lo,hi);
  for(const [x,y,r,z=lo[2]-1,h=hi[2]-z+1] of holes){
    const t=makeCylinder(r,h,[x,y,z]),n=p.cut(t);p.delete();t.delete();p=n;
  }
  return p;
};
const main=plate([0,0,0],[40,30,6],[[8,8,2],[32,8,2],[8,22,2],[32,22,2],[20,8,1.5],[20,22,2,3],[20,15,2,3]]);
const spare=plate([48,0,0],[64,16,6],[[56,8,2]]);
const compound=makeCompound([main,spare]);
const bytes=async x=>new Uint8Array(await (await x.blobSTEP()).arrayBuffer());
const nativeBytes=await bytes(compound);
try{
  const model=(await s.execute("open",{file:nativeBytes})).model;
  const top=model.edges.filter(e=>e.bore?.kind==="through"&&e.radius===2&&e.center[2]>5&&e.center[0]<40);
  const bottom=model.edges.filter(e=>e.bore?.kind==="through"&&e.radius===2&&e.center[2]<1&&e.center[0]<40);
  const blind=model.edges.filter(e=>e.bore?.kind==="blind"&&e.radius===2&&e.center[2]>5);
  const other=model.edges.find(e=>e.bore&&e.center[0]>48&&e.center[2]>5);
  const wrong=model.edges.find(e=>e.bore&&e.radius===1.5&&e.center[2]>5);
  const sorted=es=>es.map(e=>e.key).sort((a,b)=>a-b);
  eq(top.length,4);eq(bottom.length,4);eq(blind.length,2);ok(other&&wrong);
  const scope=top[0].bodyKeys[0],keys=sorted(top);
  for(const r of top){eq(matchingBoreKeys(model,r.key),keys);eq(matchingBoreKeys(model,r.key,scope),keys);}
  for(const r of bottom)eq(matchingBoreKeys(model,r.key),sorted(bottom));
  for(const r of blind)eq(matchingBoreKeys(model,r.key),sorted(blind));
  eq(matchingBoreKeys(model,other.key),[other.key]);eq(matchingBoreKeys(model,wrong.key),[wrong.key]);
  eq(matchingBoreKeys(model,top[0].key,other.bodyKeys[0]),[]);
  eq(matchingBoreKeys(model,999999),[]);
  eq(matchingBoreKeys(model,model.edges.find(e=>!e.bore).key),[]);
  eq(matchingBoreKeys({...model,revision:null},top[0].key),[]);
  // Native export and history remain unchanged after a pure selection.
  eq((await s.execute("history")).history.currentStep,0);
  const inspection=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
  try{
    const unchanged=(await inspection.execute("open",{file:new Uint8Array(await (await s.execute("export")).file.arrayBuffer())})).model;
    near(unchanged.volume,model.volume);eq(unchanged.bodies.length,model.bodies.length);
    eq(unchanged.edges.filter(e=>e.bore).length,model.edges.filter(e=>e.bore).length);
  }finally{await inspection.dispose();}
  const request={revision:model.revision,bodyKey:scope,mode:"counterbore",size:8.2,depth:1,edges:keys};
  const preview=(await s.execute("preview",request)).model;
  near(model.volume-preview.volume,4*Math.PI*(4.1**2-2**2));eq(preview.undo,0);eq(preview.revision,null);
  const result=(await s.execute("edit",request)).model;
  near(result.volume,preview.volume);eq(result.undo,1);
  near(result.bodies.find(b=>b.id===model.bodies.find(b=>b.key===other.bodyKeys[0]).id).volume,
    model.bodies.find(b=>b.key===other.bodyKeys[0]).volume);
  const reopened=(await s.execute("open",{file:new Uint8Array(await (await s.execute("export")).file.arrayBuffer())})).model;
  near(reopened.volume,result.volume);eq(reopened.bodies.length,2);
  if(process.env.STEP_MATCH_FILE)await writeFile(process.env.STEP_MATCH_FILE,nativeBytes);
  console.log("PASS "+checks+" native same-face bore selection and finish checks");
}finally{await s.dispose();compound.delete();main.delete();spare.delete();}
