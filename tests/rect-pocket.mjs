// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
import {rectanglePocketFrame} from '../src/planar-pocket.js';
import {capturePreset,serializePreset,parsePreset} from '../src/presets.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,a+' != '+b),vec=(a,b)=>a.forEach((v,i)=>near(v,b[i]));
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,22,8]),other=makeBox([40,0,0],[50,10,8]),compound=makeCompound([box.clone(),other.clone()]);
const pick=m=>m.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.recess.center[0]-15)<1e-6);
const req=(m,f)=>({mode:'rectpocket',target:'face',revision:m.revision,bodyKey:f.bodyKeys[0],edges:[f.key],size:8,pocketHeight:6,depth:2,offsetU:5,offsetV:-3});
const reject=async(d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
const floor=(m,c)=>m.faces.find(f=>f.recess&&f.recess.center.every((v,i)=>Math.abs(v-c[i])<1e-6)&&Math.abs(f.area-48)<1e-6);
try{
 const m=await load(compound),f=pick(m);ok(f);const frame=rectanglePocketFrame(f.recess,f.normal);vec(frame.u,[1,0,0]);vec(frame.v,[0,1,0]);near(frame.width,30);near(frame.height,22);
 const d=req(m,f),sibling=m.bodies.find(b=>b.key!==d.bodyKey);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:undefined},{revision:m.revision-1},{size:0},{pocketHeight:0},{offsetU:NaN},{offsetV:undefined},{offsetU:11},{offsetV:-8},{depth:8},{bodyKey:sibling.key}])await reject({...d,...bad});
 eq((await s.execute('history')).history.currentStep,0);
 const p=await s.execute('preview',d);near(p.usedDepth,2);near(m.volume-p.model.volume,96);eq(p.model.revision,null);eq(p.model.undo,0);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===sibling.id));ok(floor(p.model,[20,8,6]));
 const a=(await s.execute('edit',d)).model;near(a.volume,p.model.volume);eq(a.undo,1);eq(a.history.operations[0].mode,'rectpocket');eq(a.history.operations[0].pocketHeight,6);eq(a.history.operations[0].offsetU,5);eq(a.history.operations[0].offsetV,-3);ok(a.bodies.some(b=>b.id===sibling.id));ok(floor(a,[20,8,6]));
 near((await s.execute('undo')).model.volume,m.volume);near((await s.execute('redo')).model.volume,a.volume);
 const e=await s.execute('export'),round=(await s.execute('open',{file:new Uint8Array(await e.file.arrayBuffer())})).model;near(round.volume,a.volume);eq(round.bodies.length,2);ok(floor(round,[20,8,6]));
 const g=floor(round,[20,8,6]),inner=await s.execute('edit',{...req(round,g),size:3,pocketHeight:2,depth:1,offsetU:1,offsetV:-.5});near(round.volume-inner.model.volume,6);
 const rotated=box.clone().rotate(45,[0,0,0],[0,0,1]).rotate(31,[0,0,0],[0,1,0]);try{
  const b=await load(rotated),g=b.faces.find(f=>f.recess&&f.normal[2]>.8&&f.normal[0]>.4&&Math.abs(f.area-660)<1e-5);ok(g);
  const cf=rectanglePocketFrame(g.recess,g.normal),flipped=rectanglePocketFrame({...g.recess,u:g.recess.v.map(x=>-x),v:g.recess.u,width:g.recess.height,height:g.recess.width},g.normal);vec(cf.u,flipped.u);vec(cf.v,flipped.v);near(cf.width,flipped.width);
  const r=await s.execute('edit',req(b,g));near(b.volume-r.model.volume,96);
  const c=cf.center.map((x,i)=>x+5*cf.u[i]-3*cf.v[i]-2*g.normal[i]);ok(floor(r.model,c));
 }finally{rotated.delete();}
 const cavity=makeBox([18,6,6.5],[22,10,7.5]),hollow=box.cut(cavity);try{const b=await load(hollow),g=pick(b);ok(g);await reject(req(b,g),/intersects/);eq((await s.execute('history')).history.currentStep,0);}finally{hollow.delete();cavity.delete();}
 const above=makeBox([18,6,8],[22,10,10]),stack=makeCompound([box.clone(),above.clone()]);try{const b=await load(stack),g=pick(b);ok(g);await reject(req(b,g),/touches another body/);eq((await s.execute('history')).history.currentStep,0);}finally{stack.delete();above.delete();}
 const cyl=makeCylinder(10,6,[0,0,0]);try{const b=await load(cyl),g=b.faces.find(g=>g.circularRecess&&g.normal[2]>.99);ok(g);await reject(req(b,g),/rectangular planar face/);}finally{cyl.delete();}
 const pset=capturePreset('PCB seat','face','rectpocket',d);assert.deepEqual(parsePreset(serializePreset(pset)).params,{size:8,depth:2,pocketHeight:6,offsetU:5,offsetV:-3});checks++;assert.throws(()=>capturePreset('Bad','edge','rectpocket',d));checks++;
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log('PASS '+checks+' native placed rectangle pocket checks');
}finally{await s.dispose();compound.delete();other.delete();box.delete();}
