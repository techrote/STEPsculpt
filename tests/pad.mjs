// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
import {capturePreset,serializePreset,parsePreset} from '../src/presets.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;
const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5, a+' != '+b);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,22,8]),other=makeBox([40,0,0],[50,10,8]),compound=makeCompound([box.clone(),other.clone()]);
const pick=m=>m.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.recess.center[0]-15)<1e-6);
const req=(m,f)=>({mode:'pad',target:'face',revision:m.revision,bodyKey:f.bodyKeys[0],edges:[f.key],size:2,depth:3});
const refuse=async (d,re)=>{await assert.rejects(s.execute('edit',d),re);checks++;};
function rectangularTop(m,z){const t=m.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.recess.center[2]-z)<1e-6&&Math.abs(f.recess.center[0]-15)<1e-6);ok(t);near(Math.min(t.recess.width,t.recess.height),18);near(Math.max(t.recess.width,t.recess.height),26);near(t.area,468);return t;}
try {
 const m=await load(compound),f=pick(m);ok(f);const d=req(m,f),sibling=m.bodies.find(b=>b.key!==d.bodyKey);
 for(const bad of [{target:'edge'},{edges:[f.key,f.key]},{revision:undefined},{revision:m.revision-1},{size:0},{size:11},{depth:0},{depth:-2},{bodyKey:sibling.key}])await refuse({...d,...bad});
 const p=await s.execute('preview',d);eq(p.model.revision,null);eq(p.model.undo,0);near(p.usedDepth,3);near(p.model.volume-m.volume,1404);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===sibling.id));rectangularTop(p.model,11);
 const c=(await s.execute('edit',d)).model;near(c.volume-m.volume,1404);eq(c.undo,1);ok(c.bodies.some(b=>b.id===sibling.id));rectangularTop(c,11);
 const rim=c.faces.find(g=>g.kind==='PLANE'&&g.normal[2]>.99&&g.wires?.length===2&&Math.abs(g.area-192)<1e-6);ok(rim);
 const h=await s.execute('history');eq(h.history.operations[0].mode,'pad');near(h.history.operations[0].requestedDepth,3);near(h.history.operations[0].usedDepth,3);near(h.history.operations[0].afterVolume-h.history.operations[0].beforeVolume,1404);
 const u=(await s.execute('undo')).model;near(u.volume,m.volume);const redo=(await s.execute('redo')).model;near(redo.volume,c.volume);
 const exp=await s.execute('export'),round=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;near(round.volume,c.volume);eq(round.bodies.length,2);rectangularTop(round,11);
 const cyl=makeCylinder(10,8,[0,0,0],[0,0,1]);
 try{const cm=await load(cyl),cf=cm.faces.find(f=>f.circularRecess&&f.normal[2]>.99);ok(cf);const result=(await s.execute('edit',req(cm,cf))).model;near(result.volume-cm.volume,Math.PI*64*3);const top=result.faces.find(f=>f.circularRecess&&Math.abs(f.circularRecess.center[2]-11)<1e-6);ok(top);near(top.circularRecess.radius,8);const rb=await s.execute('export');const cr=(await s.execute('open',{file:new Uint8Array(await rb.file.arrayBuffer())})).model;near(cr.volume,result.volume);ok(cr.faces.some(g=>g.circularRecess&&Math.abs(g.circularRecess.radius-8)<1e-6&&Math.abs(g.circularRecess.center[2]-11)<1e-6));}
 finally{cyl.delete();}
 const above=makeBox([6,6,11],[10,10,14]),touch=makeCompound([box.clone(),above.clone()]);
 try{const tm=await load(touch),tf=pick(tm),td=req(tm,tf);await refuse(td,/touches another body/);await refuse({...td,depth:4},/touches another body/);const unchanged=await s.execute('history');eq(unchanged.history.operations.length,0);const pass=(await s.execute('edit',{...td,depth:2})).model;near(pass.volume-tm.volume,936);eq(pass.bodies.length,2);}
 finally{touch.delete();above.delete();}
 const hole=makeCylinder(2,10,[15,11,-1]),holed=box.cut(hole);
 try{const hm=await load(holed),hf=hm.faces.find(f=>f.kind==='PLANE'&&f.normal[2]>.99&&f.wires.length===2);ok(hf);await refuse(req(hm,hf),/hole-free/);}
 finally{holed.delete();hole.delete();}
 const rotated=box.clone().rotate(31,[0,0,0],[0,1,0]).rotate(25,[0,0,0],[0,0,1]);
 try{const rm=await load(rotated),rf=rm.faces.find(f=>f.recess&&f.normal[2]>.8&&f.normal[0]>.4);ok(rf);const rc=(await s.execute('edit',req(rm,rf))).model;near(rc.volume-rm.volume,1404);}
 finally{rotated.delete();}
 const preset=capturePreset('Pad 2 x 3','face','pad',{size:2,depth:3,bodyKey:1,revision:4,edges:[1]});
 eq(parsePreset(serializePreset(preset)).params.depth,3);eq(preset.params.size,2);eq(preset.params.bodyKey,undefined);assert.throws(()=>capturePreset('Bad','edge','pad',{size:2,depth:3}));checks++;
 if(process.argv[2])await writeFile(process.argv[2],new Uint8Array(await (await compound.blobSTEP()).arrayBuffer()));
 console.log('PASS '+checks+' native raised-pad and preset checks');
} finally{await s.dispose();compound.delete();other.delete();box.delete();}
