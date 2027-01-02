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
const req=(m,f)=>({mode:'placeddrill',target:'face',revision:m.revision,bodyKey:f.bodyKeys[0],edges:[f.key],size:6,depth:2.5,offsetU:5,offsetV:-3});
const reject=async(d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
const lip=(m,c,depth=2.5)=>m.edges.find(e=>e.bore?.kind==='blind'&&Math.abs(e.bore.depth-depth)<1e-6&&Math.abs(e.radius-3)<1e-6&&e.center.every((v,i)=>Math.abs(v-c[i])<1e-6));
const floor=(m,c)=>m.faces.find(g=>g.circularRecess&&Math.abs(g.circularRecess.radius-3)<1e-6&&g.circularRecess.center.every((v,i)=>Math.abs(v-c[i])<1e-6)&&Math.abs(g.area-9*Math.PI)<1e-6);
try{
 const m=await load(compound),f=pick(m);ok(f);const d=req(m,f),sibling=m.bodies.find(b=>b.key!==d.bodyKey);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:undefined},{revision:m.revision-1},{size:0},{offsetU:NaN},{offsetV:undefined},{offsetU:12},{offsetV:-8},{depth:0},{depth:NaN},{depth:undefined},{depth:8},{depth:7.99995},{pocketHeight:4},{bodyKey:sibling.key}])await reject({...d,...bad});
 eq((await s.execute('history')).history.currentStep,0);
 const p=await s.execute('preview',d);near(p.usedDepth,2.5);near(m.volume-p.model.volume,22.5*Math.PI);eq(p.model.revision,null);eq(p.model.undo,0);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===sibling.id));ok(lip(p.model,[20,8,8]));ok(floor(p.model,[20,8,5.5]));
 const a=(await s.execute('edit',d)).model;near(a.volume,p.model.volume);eq(a.undo,1);eq(a.history.operations[0].mode,'placeddrill');eq(a.history.operations[0].offsetU,5);eq(a.history.operations[0].offsetV,-3);eq(a.history.operations[0].pocketHeight,undefined);eq(a.history.operations[0].usedDepth,2.5);eq(a.history.operations[0].requestedDepth,2.5);ok(a.bodies.some(b=>b.id===sibling.id));
 near((await s.execute('undo')).model.volume,m.volume);near((await s.execute('redo')).model.volume,a.volume);
 const exp=await s.execute('export'),round=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;near(round.volume,a.volume);eq(round.bodies.length,2);ok(lip(round,[20,8,8]));ok(floor(round,[20,8,5.5]));
 const centerProbe=await s.execute('thickness',{revision:round.revision,origin:[20,8,8],direction:[0,0,-1]});const interval=centerProbe.parts.flatMap(p=>p.intervals);eq(interval.length,1);near(interval[0].start,2.5);near(interval[0].end,8);
 const nearProbe=await s.execute('thickness',{revision:round.revision,origin:[25,8,8],direction:[0,0,-1]});near(nearProbe.parts.flatMap(p=>p.intervals)[0].end,8);
 const rim=lip(round,[20,8,8]);const deepen=await s.execute('edit',{revision:round.revision,edges:[rim.key],mode:'deepen',target:'edge',size:3.5,bodyKey:rim.bodyKeys[0]});near(round.volume-deepen.model.volume,9*Math.PI);ok(lip(deepen.model,[20,8,8],3.5));ok(floor(deepen.model,[20,8,4.5]));
 const rotated=box.clone().rotate(45,[0,0,0],[0,0,1]).rotate(31,[0,0,0],[0,1,0]);try{
  const b=await load(rotated),g=b.faces.find(f=>f.recess&&f.normal[2]>.8&&f.normal[0]>.4&&Math.abs(f.area-660)<1e-5);ok(g);
  const frame=rectanglePocketFrame(g.recess,g.normal),r=await s.execute('edit',req(b,g));near(r.usedDepth,2.5);near(b.volume-r.model.volume,22.5*Math.PI);
  const c=frame.center.map((v,i)=>v+5*frame.u[i]-3*frame.v[i]),bottom=c.map((v,i)=>v-2.5*g.normal[i]);ok(lip(r.model,c));ok(floor(r.model,bottom));
 }finally{rotated.delete();}
 // Hidden center/off-axis cavity, including one exactly touching the requested flat floor.
 for(const [a,b] of [[[18,6,5.7],[22,10,6.3]],[[17.5,7.5,5.7],[18,8.5,6.3]],[[18,6,4],[22,10,5.5]]]){
  const cav=makeBox(a,b),hollow=box.cut(cav);try{const m=await load(hollow),g=pick(m);ok(g);await reject(req(m,g),/void|floor/);eq((await s.execute('history')).history.currentStep,0);}finally{hollow.delete();cav.delete();}
 }
 // A hidden cavity below a real retained floor must not reject an otherwise valid pocket.
 const deepCavity=makeBox([18,6,3],[22,10,4]),hollow=box.cut(deepCavity);try{const m=await load(hollow),g=pick(m),r=await s.execute('edit',req(m,g));near(m.volume-r.model.volume,22.5*Math.PI);ok(floor(r.model,[20,8,5.5]));}finally{hollow.delete();deepCavity.delete();}
 const tangent=makeBox([23,7,8],[25,9,10]),pair=makeCompound([box.clone(),tangent.clone()]);try{const m=await load(pair),g=pick(m);await reject(req(m,g),/touches another body/);eq((await s.execute('history')).history.currentStep,0);}finally{pair.delete();tangent.delete();}
 const cyl=makeCylinder(10,6,[0,0,0]);try{const b=await load(cyl),g=b.faces.find(g=>g.circularRecess&&g.normal[2]>.99);ok(g);await reject(req(b,g),/rectangular planar face/);}finally{cyl.delete();}
 const plate=makeBox([0,0,0],[30,22,1]);try{const b=await load(plate),g=pick(b),r=await s.execute('edit',{...req(b,g),depth:.6});near(r.usedDepth,.6);near(b.volume-r.model.volume,5.4*Math.PI);ok(lip(r.model,[20,8,1],.6));ok(floor(r.model,[20,8,.4]));}finally{plate.delete();}
 const lower=await load(box),g=lower.faces.find(f=>f.recess&&f.normal[2]<-.99&&Math.abs(f.area-660)<1e-6),low=await s.execute('edit',req(lower,g));near(low.usedDepth,2.5);ok(lip(low.model,[20,14,0]));ok(floor(low.model,[20,14,2.5]));
 const preset=capturePreset('Offset pocket','face','placeddrill',{size:6,offsetU:5,offsetV:-3,depth:2.5,bodyKey:1});assert.deepEqual(parsePreset(serializePreset(preset)).params,{size:6,depth:2.5,offsetU:5,offsetV:-3});checks++;assert.throws(()=>parsePreset(JSON.stringify({...preset,params:{...preset.params,pocketHeight:3}})));checks++;
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log('PASS '+checks+' native placed circular blind pocket checks');
}finally{await s.dispose();compound.delete();other.delete();box.delete();}
