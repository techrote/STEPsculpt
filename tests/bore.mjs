// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,26,8]), drill=makeCylinder(3,10,[8,8,-1]), drill2=makeCylinder(2,10,[21,16,-1]);
const blank=box.cut(drill),part=blank.cut(drill2),other=makeCylinder(4,9,[45,8,-1]),compound=makeCompound([part,other]);
try{
 const m=await load(compound),rim=m.edges.find(e=>e.bore&&e.center[2]>7&&e.center[0]<10),opposite=m.edges.find(e=>e.bore&&e.center[2]<1&&e.center[0]<10),boss=m.edges.find(e=>e.radius===4&&e.closed);
 ok(rim);ok(opposite);ok(boss&&!boss.bore);near(rim.bore.depth,8);near(rim.bore.diameter,6);eq(m.edges.filter(e=>e.bore).length,4);near(rim.bore.axis[2],-1);near(opposite.bore.axis[2],1);
 const scope=m.bodies.find(b=>b.key===rim.bodyKeys[0]), independent=m.bodies.find(b=>b.key!==scope.key);
 const req={revision:m.revision,edges:[rim.key],mode:'counterbore',size:10,depth:2,bodyKey:scope.key};
 const p=(await s.execute('preview',req));eq(p.model.revision,null);near(p.usedDepth,2);near(m.volume-p.model.volume,Math.PI*2*(25-9));eq(p.model.undo,0);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===independent.id));
 const c=(await s.execute('edit',req)).model;near(c.volume,p.model.volume);eq(c.undo,1);eq(c.bodies.length,2);ok(c.bodies.some(b=>b.id===independent.id));ok(c.faces.some(f=>f.kind==='CYLINDRE'&&Math.abs(f.radius-5)<1e-6));ok(c.edges.some(e=>e.radius===3&&e.center?.[0]===8&&Math.abs(e.center?.[2]-6)<1e-6));
 const u=(await s.execute('undo')).model;near(u.volume,m.volume);eq(u.undo,0);const rr=u.edges.find(e=>e.bore&&e.center[2]<1&&e.center[0]<10);
 const cs={revision:u.revision,edges:[rr.key],mode:'countersink',size:10,angle:90};
 const v=(await s.execute('preview',cs));near(v.usedDepth,2);near(u.volume-v.model.volume,Math.PI*2*((25+15+9)/3-9));ok(v.model.faces.some(f=>f.kind==='CONE'));
 const f=(await s.execute('edit',cs)).model;near(f.volume,v.model.volume);eq(f.undo,1);ok(f.bodies.some(b=>b.id===independent.id));
 const out=await s.execute('export');ok((await out.file.text()).includes('CONICAL_SURFACE'));const reopen=(await s.execute('open',{file:new Uint8Array(await out.file.arrayBuffer())})).model;near(reopen.volume,f.volume);eq(reopen.bodies.length,2);ok(reopen.faces.some(f=>f.kind==='CONE'));
 const z=await load(compound),zr=z.edges.find(e=>e.bore&&e.center[2]>7&&e.center[0]<10), base={revision:z.revision,edges:[zr.key],mode:'counterbore',size:10,depth:2};
 for(const invalid of [{revision:z.revision-1},{edges:[boss.key]},{edges:[zr.key,zr.key]},{size:5},{depth:8},{size:18},{bodyKey:z.bodies.find(b=>b.key!==zr.bodyKeys[0]).key}]){await assert.rejects(s.execute('edit',{...base,...invalid}));checks++;}
 const after=(await s.execute('remesh',{tolerance:.15})).model;near(after.volume,z.volume);eq(after.undo,0);eq(after.bodies.length,2);
 // Acute included angle and an arbitrarily oriented imported piece.
 const rb=makeBox([0,0,0],[30,26,8]),rd=makeCylinder(3,10,[8,8,-1]),rotated=rb.cut(rd).rotate(31,[0,0,0],[0,1,0]);
 try{const t=await load(rotated),tr=t.edges.find(e=>e.bore&&Math.abs(e.radius-3)<1e-6);ok(tr);ok(Math.abs(tr.bore.axis[0])>.4);near(tr.bore.depth,8);
 const a=82,depth=2/Math.tan(a*Math.PI/360),r=(await s.execute('edit',{revision:t.revision,edges:[tr.key],mode:'countersink',size:10,angle:a}));near(r.usedDepth,depth);near(t.volume-r.model.volume,Math.PI*depth*((25+15+9)/3-9));ok(r.model.faces.some(f=>f.kind==='CONE'));}finally{rotated.delete();rb.delete();rd.delete();}
 // Nearby-hole interference even though there is abundant stock around the lip.
 const nb=makeBox([0,0,0],[30,26,8]),nd=makeCylinder(3,10,[8,8,-1]),nblank=nb.cut(nd),closeDrill=makeCylinder(2,10,[14,8,-1]),nearby=nblank.cut(closeDrill);
 try{const n=await load(nearby),nr=n.edges.find(e=>e.bore&&e.center[0]<10&&e.center[2]>7);await assert.rejects(s.execute('edit',{revision:n.revision,edges:[nr.key],mode:'counterbore',size:10,depth:2}),/intersects/);checks++;}finally{nearby.delete();closeDrill.delete();nb.delete();nd.delete();nblank.delete();}
 const bb=makeBox([0,0,0],[30,26,8]),blindTool=makeCylinder(3,4,[8,8,5]),blind=bb.cut(blindTool);
 try{const b=await load(blind);eq(b.edges.filter(e=>e.bore).length,0);const br=b.edges.find(e=>e.radius===3&&e.center[2]>7);await assert.rejects(s.execute('preview',{revision:b.revision,edges:[br.key],mode:'countersink',size:10,angle:90}),/through-bore/);checks++;}finally{blind.delete();blindTool.delete();bb.delete();}
 console.log(`PASS ${checks} native bore checks`);
}finally{await s.dispose();for(const x of [compound,other,part,blank,drill2,drill,box])x.delete()}
