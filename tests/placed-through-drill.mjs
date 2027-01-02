// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
import {rectanglePocketFrame} from '../src/planar-pocket.js';
import {capturePreset,serializePreset,parsePreset} from '../src/presets.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,a+' != '+b);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,22,8]),other=makeBox([40,0,0],[50,10,8]),compound=makeCompound([box.clone(),other.clone()]);
const pick=m=>m.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.recess.center[0]-15)<1e-6);
const req=(m,f)=>({mode:'placedthroughdrill',target:'face',revision:m.revision,bodyKey:f.bodyKeys[0],edges:[f.key],size:6,offsetU:5,offsetV:-3});
const reject=async(d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
const bore=(m,c)=>m.edges.find(e=>e.bore?.kind==='through'&&Math.abs(e.radius-3)<1e-6&&e.center.every((v,i)=>Math.abs(v-c[i])<1e-6));
try{
 const m=await load(compound),f=pick(m);ok(f);const d=req(m,f),sibling=m.bodies.find(b=>b.key!==d.bodyKey);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:undefined},{revision:m.revision-1},{size:0},{offsetU:NaN},{offsetV:undefined},{offsetU:12},{offsetV:-8},{depth:2},{pocketHeight:4},{bodyKey:sibling.key}])await reject({...d,...bad});
 eq((await s.execute('history')).history.currentStep,0);
 const p=await s.execute('preview',d);near(p.usedDepth,8);near(m.volume-p.model.volume,72*Math.PI);eq(p.model.revision,null);eq(p.model.undo,0);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===sibling.id));
 const top=bore(p.model,[20,8,8]),bottom=bore(p.model,[20,8,0]);ok(top);ok(bottom);near(top.bore.depth,8);near(top.bore.axis[2],-1);near(bottom.bore.axis[2],1);
 const a=(await s.execute('edit',d)).model;near(a.volume,p.model.volume);eq(a.undo,1);eq(a.history.operations[0].mode,'placedthroughdrill');eq(a.history.operations[0].offsetU,5);eq(a.history.operations[0].offsetV,-3);eq(a.history.operations[0].pocketHeight,undefined);eq(a.history.operations[0].usedDepth,8);eq(a.history.operations[0].requestedDepth,undefined);ok(a.bodies.some(b=>b.id===sibling.id));
 near((await s.execute('undo')).model.volume,m.volume);near((await s.execute('redo')).model.volume,a.volume);
 const exp=await s.execute('export'),round=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;near(round.volume,a.volume);eq(round.bodies.length,2);ok(bore(round,[20,8,0]));ok(bore(round,[20,8,8]));
 const voidProbe=await s.execute('thickness',{revision:round.revision,origin:[20,8,8],direction:[0,0,-1]});eq(voidProbe.parts.flatMap(p=>p.intervals).length,0);
 const nearProbe=await s.execute('thickness',{revision:round.revision,origin:[25,8,8],direction:[0,0,-1]});near(nearProbe.parts.flatMap(p=>p.intervals)[0].end,8);
 const rim=bore(round,[20,8,8]);const seat=await s.execute('edit',{revision:round.revision,edges:[rim.key],mode:'counterbore',target:'edge',size:8,depth:1,bodyKey:rim.bodyKeys[0]});near(round.volume-seat.model.volume,7*Math.PI);
 const rotated=box.clone().rotate(45,[0,0,0],[0,0,1]).rotate(31,[0,0,0],[0,1,0]);try{
  const b=await load(rotated),g=b.faces.find(f=>f.recess&&f.normal[2]>.8&&f.normal[0]>.4&&Math.abs(f.area-660)<1e-5);ok(g);
  const frame=rectanglePocketFrame(g.recess,g.normal),r=await s.execute('edit',req(b,g));near(r.usedDepth,8);near(b.volume-r.model.volume,72*Math.PI);
  const c=frame.center.map((v,i)=>v+5*frame.u[i]-3*frame.v[i]),exit=c.map((v,i)=>v-8*g.normal[i]);ok(bore(r.model,c));ok(bore(r.model,exit));
 }finally{rotated.delete();}
 for(const [a,b] of [[[18,6,3],[22,10,5]],[[17.5,7.5,3],[18,8.5,5]]]){
  const cav=makeBox(a,b),hollow=box.cut(cav);try{const m=await load(hollow),g=pick(m);ok(g);await reject(req(m,g),/uninterrupted|intersects a void/);eq((await s.execute('history')).history.currentStep,0);}finally{hollow.delete();cav.delete();}
 }
 const tangent=makeBox([23,7,-2],[25,9,0]),pair=makeCompound([box.clone(),tangent.clone()]);try{const m=await load(pair),g=pick(m);await reject(req(m,g),/touches another body/);eq((await s.execute('history')).history.currentStep,0);}finally{pair.delete();tangent.delete();}
 const cyl=makeCylinder(10,6,[0,0,0]);try{const b=await load(cyl),g=b.faces.find(g=>g.circularRecess&&g.normal[2]>.99);ok(g);await reject(req(b,g),/rectangular planar face/);}finally{cyl.delete();}
 const plate=makeBox([0,0,0],[30,22,1]);try{const b=await load(plate),g=pick(b),r=await s.execute('edit',req(b,g));near(r.usedDepth,1);near(b.volume-r.model.volume,9*Math.PI);ok(bore(r.model,[20,8,0]));ok(bore(r.model,[20,8,1]));}finally{plate.delete();}
 const lower=await load(box),g=lower.faces.find(f=>f.recess&&f.normal[2]<-.99&&Math.abs(f.area-660)<1e-6),low=await s.execute('edit',req(lower,g));near(low.usedDepth,8);ok(bore(low.model,[20,14,0]));ok(bore(low.model,[20,14,8]));
 const preset=capturePreset('Offset opening','face','placedthroughdrill',{size:6,offsetU:5,offsetV:-3,depth:99,bodyKey:1});assert.deepEqual(parsePreset(serializePreset(preset)).params,{size:6,offsetU:5,offsetV:-3});checks++;assert.throws(()=>parsePreset(JSON.stringify({...preset,params:{...preset.params,depth:3}})));checks++;
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log('PASS '+checks+' native placed circular through opening checks');
}finally{await s.dispose();compound.delete();other.delete();box.delete();}
