// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
import {capturePreset,serializePreset,parsePreset} from '../src/presets.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,a+' != '+b);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,22,8]),other=makeBox([40,0,0],[50,10,8]),compound=makeCompound([box.clone(),other.clone()]);
const pick=m=>m.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.recess.center[0]-15)<1e-6);
const req=(m,f)=>({mode:'throughdrill',target:'face',revision:m.revision,bodyKey:f.bodyKeys[0],edges:[f.key],size:4});
const reject=async(d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
const bore=(m,c)=>m.edges.find(e=>e.bore?.kind==='through'&&Math.abs(e.radius-2)<1e-6&&e.center.every((v,i)=>Math.abs(v-c[i])<1e-6));
try{
 const m=await load(compound),f=pick(m);ok(f);const d=req(m,f),sibling=m.bodies.find(b=>b.key!==d.bodyKey);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:undefined},{revision:m.revision-1},{size:0},{size:22},{bodyKey:sibling.key}])await reject({...d,...bad});
 const p=await s.execute('preview',d);near(p.usedDepth,8);near(m.volume-p.model.volume,32*Math.PI);eq(p.model.revision,null);eq(p.model.undo,0);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===sibling.id));
 const top=bore(p.model,[15,11,8]),bottom=bore(p.model,[15,11,0]);ok(top);ok(bottom);near(top.bore.depth,8);near(top.bore.axis[2],-1);near(bottom.bore.axis[2],1);
 const a=(await s.execute('edit',d)).model;near(a.volume,p.model.volume);eq(a.undo,1);eq(a.history.operations[0].mode,'throughdrill');near(a.history.operations[0].usedDepth,8);eq(a.history.operations[0].requestedDepth,undefined);ok(a.bodies.some(b=>b.id===sibling.id));
 near((await s.execute('undo')).model.volume,m.volume);near((await s.execute('redo')).model.volume,a.volume);
 const exp=await s.execute('export'),round=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;near(round.volume,a.volume);eq(round.bodies.length,2);ok(bore(round,[15,11,0]));ok(bore(round,[15,11,8]));
 const rim=bore(round,[15,11,8]);const seat=await s.execute('edit',{revision:round.revision,edges:[rim.key],mode:'counterbore',target:'edge',size:6,depth:1,bodyKey:rim.bodyKeys[0]});near(round.volume-seat.model.volume,5*Math.PI);
 const cyl=makeCylinder(10,6,[0,0,0]);try{const b=await load(cyl),g=b.faces.find(g=>g.circularRecess&&g.normal[2]>.99);ok(g);const r=await s.execute('edit',req(b,g));near(r.usedDepth,6);near(b.volume-r.model.volume,24*Math.PI);ok(bore(r.model,[0,0,6]));ok(bore(r.model,[0,0,0]));}finally{cyl.delete();}
 const rotated=box.clone().rotate(31,[0,0,0],[0,1,0]);try{const b=await load(rotated),g=b.faces.find(g=>g.recess&&g.normal[2]>.8&&g.normal[0]>.4);ok(g);const r=await s.execute('edit',req(b,g));near(r.usedDepth,8);near(b.volume-r.model.volume,32*Math.PI);ok(bore(r.model,g.recess.center));}finally{rotated.delete();}
 const tool=makeCylinder(3,6,[15,11,-1]),voided=box.cut(tool);try{const b=await load(voided),g=pick(b);ok(g);await reject(req(b,g),/intersects|could not be verified/);eq((await s.execute('history')).history.currentStep,0);const good=await s.execute('edit',{...req(b,g),mode:'drill',depth:1});near(b.volume-good.model.volume,4*Math.PI);}finally{voided.delete();tool.delete();}
 // A gap inside the center line itself, unlike the open lower void above.
 const cavity=makeBox([10,6,3],[20,16,5]),hollow=box.cut(cavity);try{const b=await load(hollow),g=pick(b);ok(g);await reject(req(b,g),/uninterrupted/);eq((await s.execute('history')).history.currentStep,0);}finally{hollow.delete();cavity.delete();}
 // A hidden offset void intersects the cutter but not the center line.
 const off=makeBox([16,10,3],[20,12,5]),part=box.cut(off);try{const b=await load(part),g=pick(b);ok(g);await reject(req(b,g),/intersects/);eq((await s.execute('history')).history.currentStep,0);}finally{part.delete();off.delete();}
 const below=makeBox([12,8,-4],[18,14,0]),stack=makeCompound([box.clone(),below.clone()]);try{const b=await load(stack),g=pick(b);ok(g);await reject(req(b,g),/touches another body/);eq((await s.execute('history')).history.currentStep,0);}finally{stack.delete();below.delete();}
 const preset=capturePreset('Through 4','face','throughdrill',{size:4,depth:3,bodyKey:1,revision:4,edges:[1]});assert.deepEqual(parsePreset(serializePreset(preset)).params,{size:4});checks++;assert.throws(()=>capturePreset('Bad','edge','throughdrill',{size:4}));checks++;
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log('PASS '+checks+' native centered through bore checks');
}finally{await s.dispose();compound.delete();other.delete();box.delete();}
