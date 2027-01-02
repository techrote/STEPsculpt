// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
import {capturePreset,parsePreset,serializePreset,validatePreset,addPreset,maxPresetBytes,maxPresets} from "../src/presets.js";
let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++},ok=a=>{assert.ok(a);checks++},no=fn=>{assert.throws(fn);checks++};
const near=(a,b)=>ok(Math.abs(a-b)<1e-5);
const input={size:8.2,depth:.4,angle:90,radius:.6,side:0,clamp:true,revision:55,bodyKey:9,edges:[1,2]};
const p=capturePreset(" M4 counterseat ","edge","counterseat",input);
eq(p,{schema:"stepsculpt.finish",version:1,name:"M4 counterseat",mode:"counterseat",target:"edge",params:{size:8.2,angle:90,depth:.4}});
eq(parsePreset(serializePreset(p)),p);
for(const [target,mode,keys] of [
  ["edge","chamfer",["size","angle","side","clamp"]],["vertex","chamfer",["size","clamp"]],
  ["edge","fillet",["size","clamp"]],["vertex","fillet",["size","clamp"]],
  ["edge","chamfillet",["size","radius","angle","side","clamp"]],["vertex","chamfillet",["size","radius","angle","side","clamp"]],
  ["vertex","flatillet",["size","radius","clamp"]],["face","recess",["size","depth"]],
  ["edge","countersink",["size","angle"]],["edge","counterbore",["size","depth"]],
  ["edge","counterseat",["size","angle","depth"]],["edge","ream",["size"]]]){
  const a=capturePreset("Example",target,mode,{...input,angle:45});
  eq(Object.keys(a.params),keys);eq(parsePreset(serializePreset(a)),a);
}
for(const [target,mode] of [["face","fillet"],["edge","flatillet"],["vertex","ream"],["vertex","recess"],["face","counterbore"],["point","chamfer"]])
  no(()=>capturePreset("Bad",target,mode,input));
for(const bad of [{...p,edges:[2]},{...p,bodyKey:2},{...p,revision:10},{...p,version:2},{...p,schema:"other"},
  {...p,name:""},{...p,name:"x\nz"},{...p,name:" x"},{...p,params:{...p.params,revision:2}},{...p,params:{size:8.2,angle:90}},
  {...p,params:{...p.params,size:"8.2"}},{...p,params:{...p.params,size:0}},{...p,params:{...p.params,size:Infinity}},
  {...p,params:{...p.params,angle:180}},{...p,params:{...p.params,depth:-1}}])
  no(()=>validatePreset(bad));
no(()=>parsePreset("{garbled"));no(()=>parsePreset(" ".repeat(maxPresetBytes+1)));
no(()=>parsePreset('{"schema":"stepsculpt.finish","version":1,"name":"X","mode":"ream","target":"edge","params":{"size":6,"__proto__":{}}}'));
const bank=new Map();addPreset(bank,p);no(()=>addPreset(bank,p));eq(bank.size,1);
for(let i=1;i<maxPresets;i++)addPreset(bank,{...p,name:"P"+i});
eq(bank.size,maxPresets);no(()=>addPreset(bank,{...p,name:"More"}));
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
const blank=makeBox([0,0,0],[35,25,6]),drill=makeCylinder(2,8,[10,10,-1]),plate=blank.cut(drill),other=makeBox([45,0,0],[55,10,6]),assembly=makeCompound([plate,other]);
const nativeBytes=new Uint8Array(await (await assembly.blobSTEP()).arrayBuffer());
try{
  const stock=(await s.execute("open",{file:nativeBytes})).model;
  const entry=stock.edges.find(e=>e.bore?.kind==="through"&&e.center[2]>5);
  ok(entry);eq(stock.bodies.length,2);eq(stock.undo,0);
  const imported=parsePreset(serializePreset(p));
  // Explicit fresh current geometry and revision are supplied by the caller.
  const request={mode:imported.mode,target:imported.target,...imported.params,revision:stock.revision,bodyKey:entry.bodyKeys[0],edges:[entry.key]};
  const preview=await s.execute("preview",request);
  const r=2,R=4.1,h=R-r,expected=Math.PI*(.4*(R*R-r*r)+h*((R*R+R*r+r*r)/3-r*r));
  near(stock.volume-preview.model.volume,expected);eq(preview.model.revision,null);near(preview.usedDepth,2.5);eq((await s.execute("history")).history.currentStep,0);
  const result=(await s.execute("edit",request)).model;
  near(stock.volume-result.volume,expected);eq(result.undo,1);eq(result.bodies.length,2);
  const exported=(await s.execute("export")).file;
  const reopened=(await s.execute("open",{file:new Uint8Array(await exported.arrayBuffer())})).model;
  near(reopened.volume,result.volume);eq(reopened.bodies.length,2);eq(reopened.undo,0);
  if(process.env.PRESET_FIXTURE)await writeFile(process.env.PRESET_FIXTURE,nativeBytes);
  console.log("PASS "+checks+" preset schema, guard, and native OCCT finishing checks");
}finally{await s.dispose();for(const shape of [assembly,plate,blank,drill,other])shape.delete();}
