// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
import {capturePreset,parsePreset,serializePreset} from '../src/presets.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,22,8]),boss=makeCylinder(4,9,[45,8,-1]),compound=makeCompound([box.clone(),boss.clone()]);
const pick=m=>m.faces.find(f=>f.recess&&f.normal[2]>.99&&f.recess.center[2]>7.99);
const req=(m,f)=>({revision:m.revision,edges:[f.key],mode:'drill',target:'face',size:4,depth:3,bodyKey:f.bodyKeys[0]});
const match=(m,c)=>m.edges.find(e=>e.bore?.kind==='blind'&&e.center.every((x,i)=>Math.abs(c[i]-x)<1e-6)&&Math.abs(e.radius-2)<1e-6);
try{
 const m=await load(compound),face=pick(m),other=m.bodies.find(b=>b.key!==face.bodyKeys[0]),r=req(m,face);
 for(const bad of [{target:'edge'},{edges:[face.key,face.key]},{revision:m.revision-1},{revision:undefined},{size:0},{size:22},{size:23},{depth:0},{depth:8},{depth:9},{bodyKey:other.key}]){
   await assert.rejects(s.execute('edit',{...r,...bad}));checks++;
 }
 eq((await s.execute('history')).history.currentStep,0);
 const p=await s.execute('preview',r);eq(p.model.revision,null);eq(p.model.undo,0);near(m.volume-p.model.volume,12*Math.PI);near(p.usedDepth,3);ok(p.model.bodies.some(b=>b.id===other.id));
 const lip=match(p.model,[15,11,8]);ok(lip);near(lip.bore.depth,3);near(lip.bore.axis[2],-1);
 const a=(await s.execute('edit',r)).model;eq(a.undo,1);near(a.volume,p.model.volume);eq(a.history.operations[0].mode,'drill');near(a.history.operations[0].requestedDepth,3);
 const u=(await s.execute('undo')).model;near(u.volume,m.volume);const d=(await s.execute('redo')).model;near(d.volume,a.volume);
 const exp=await s.execute('export'),ret=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;near(ret.volume,a.volume);ok(match(ret,[15,11,8]));eq(ret.bodies.length,2);
 const lip2=match(ret,[15,11,8]),seat=await s.execute('edit',{revision:ret.revision,edges:[lip2.key],mode:'counterbore',target:'edge',size:6,depth:1,bodyKey:lip2.bodyKeys[0]});near(ret.volume-seat.model.volume,5*Math.PI);
 const bm=await load(boss),bf=bm.faces.find(f=>f.circularRecess&&f.normal[2]>.99);ok(bf);const be=(await s.execute('edit',req(bm,bf))).model;ok(match(be,[45,8,8]));near(bm.volume-be.volume,12*Math.PI);
 const rounded=box.fillet(e=>Math.abs(e.length-8)<1e-7?5:null);
 try{const b=await load(rounded),f=b.faces.find(g=>g.roundedRecess&&g.normal[2]>.99);ok(f);
 const r=req(b,f),e=(await s.execute('edit',r)).model;near(b.volume-e.volume,12*Math.PI);ok(match(e,[15,11,8]));}
 finally{rounded.delete();}
 const rot=box.clone().rotate(31,[0,0,0],[0,1,0]);try{const b=await load(rot),f=b.faces.find(g=>g.recess&&g.normal[2]>.8&&g.normal[0]>.4);ok(f);const e=(await s.execute('edit',req(b,f))).model;near(b.volume-e.volume,12*Math.PI);ok(match(e,f.recess.center));}finally{rot.delete();}
 const b=await load(box),f=b.faces.find(g=>g.recess&&g.normal[2]<-.99),e=(await s.execute('edit',req(b,f))).model;ok(match(e,[15,11,0]));near(match(e,[15,11,0]).bore.axis[2],1);
 const tool=makeCylinder(3,7,[15,11,-1]),voided=box.cut(tool);try{const v=await load(voided),f=pick(v);ok(f);await assert.rejects(s.execute('edit',req(v,f)),/intersects|could not be verified/);checks++;eq((await s.execute('history')).history.currentStep,0);const good=(await s.execute('edit',{...req(v,f),depth:1})).model;near(v.volume-good.volume,4*Math.PI);}finally{voided.delete();tool.delete();}
 const preset=capturePreset('Centered pilot','face','drill',{size:4,depth:3,revision:99,edges:[4]});eq(parsePreset(serializePreset(preset)).params.depth,3);ok(!('revision' in preset.params));
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log(`PASS ${checks} native drill checks`);
}finally{await s.dispose();compound.delete();boss.delete();box.delete();}
