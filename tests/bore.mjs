// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeBox,makeCylinder,makeCompound,makePolygon,revolution} from 'replicad';
import {createStepSession} from '../src/session.js';
const require=createRequire(import.meta.url),s=await createStepSession(await readFile(require.resolve('replicad-opencascadejs/wasm')));
let checks=0;const ok=(x,m)=>{assert.ok(x,m);checks++},eq=(a,b)=>{assert.equal(a,b);checks++},near=(a,b)=>ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);
const load=async p=>(await s.execute('open',{file:new Uint8Array(await (await p.blobSTEP()).arrayBuffer())})).model;
const box=makeBox([0,0,0],[30,26,8]), drill=makeCylinder(3,10,[8,8,-1]), drill2=makeCylinder(2,10,[21,16,-1]);
const blank=box.cut(drill),part=blank.cut(drill2),other=makeCylinder(4,9,[45,8,-1]),compound=makeCompound([part,other]);
try{
 const m=await load(compound),rim=m.edges.find(e=>e.bore&&e.center[2]>7&&e.center[0]<10),opposite=m.edges.find(e=>e.bore&&e.center[2]<1&&e.center[0]<10),boss=m.edges.find(e=>e.radius===4&&e.closed);
 ok(rim);ok(opposite);eq(rim.bore.kind,'through');eq(opposite.bore.kind,'through');ok(boss&&!boss.bore);near(rim.bore.depth,8);near(rim.bore.diameter,6);eq(m.edges.filter(e=>e.bore).length,4);near(rim.bore.axis[2],-1);near(opposite.bore.axis[2],1);
 const scope=m.bodies.find(b=>b.key===rim.bodyKeys[0]), independent=m.bodies.find(b=>b.key!==scope.key);
 const req={revision:m.revision,edges:[rim.key],mode:'counterbore',size:10,depth:2,bodyKey:scope.key};
 const p=(await s.execute('preview',req));eq(p.model.revision,null);near(p.usedDepth,2);near(m.volume-p.model.volume,Math.PI*2*(25-9));eq(p.model.undo,0);eq(p.model.bodies.length,2);ok(p.model.bodies.some(b=>b.id===independent.id));
 const c=(await s.execute('edit',req)).model;near(c.volume,p.model.volume);eq(c.undo,1);eq(c.bodies.length,2);ok(c.bodies.some(b=>b.id===independent.id));ok(c.faces.some(f=>f.kind==='CYLINDRE'&&Math.abs(f.radius-5)<1e-6));ok(c.edges.some(e=>e.radius===3&&e.center?.[0]===8&&Math.abs(e.center?.[2]-6)<1e-6));
 // Finishing one end makes the original bore stepped, not a fresh opening.
 eq(c.edges.filter(e=>e.bore&&e.center?.[0]<10).length,0);
 const u=(await s.execute('undo')).model;near(u.volume,m.volume);eq(u.undo,0);const rr=u.edges.find(e=>e.bore&&e.center[2]<1&&e.center[0]<10);
 const cs={revision:u.revision,edges:[rr.key],mode:'countersink',size:10,angle:90};
 const v=(await s.execute('preview',cs));near(v.usedDepth,2);near(u.volume-v.model.volume,Math.PI*2*((25+15+9)/3-9));ok(v.model.faces.some(f=>f.kind==='CONE'));
 const f=(await s.execute('edit',cs)).model;near(f.volume,v.model.volume);eq(f.undo,1);ok(f.bodies.some(b=>b.id===independent.id));
 const out=await s.execute('export');ok((await out.file.text()).includes('CONICAL_SURFACE'));const reopen=(await s.execute('open',{file:new Uint8Array(await out.file.arrayBuffer())})).model;near(reopen.volume,f.volume);eq(reopen.bodies.length,2);ok(reopen.faces.some(f=>f.kind==='CONE'));
 // Combined recess + conical seat, at either end, with one transaction and exact stock loss.
 const seatStock=await load(compound),seatRim=seatStock.edges.find(e=>e.bore&&e.center[2]<1&&e.center[0]<10);
 const seat={revision:seatStock.revision,edges:[seatRim.key],mode:'counterseat',size:10,depth:1,angle:90,bodyKey:seatRim.bodyKeys[0]};
 for(const invalid of [{depth:0},{depth:-.5},{depth:6},{angle:0},{angle:180},{size:18},{revision:seatStock.revision-1},{bodyKey:seatStock.bodies.find(b=>b.key!==seatRim.bodyKeys[0]).key}]){await assert.rejects(s.execute('edit',{...seat,...invalid}));checks++;}
 const sp=await s.execute('preview',seat);near(sp.usedDepth,3);near(seatStock.volume-sp.model.volume,Math.PI*(16+2*((25+15+9)/3-9)));eq(sp.model.undo,0);
 ok(sp.model.edges.some(e=>e.radius===5&&Math.abs(e.center?.[2]-1)<1e-6));
 ok(sp.model.edges.some(e=>e.radius===3&&Math.abs(e.center?.[2]-3)<1e-6));
 const sf=(await s.execute('edit',seat)).model;near(sf.volume,sp.model.volume);eq(sf.undo,1);eq(sf.bodies.length,2);
 ok(sf.bodies.some(b=>b.id===seatStock.bodies.find(b=>b.key!==seatRim.bodyKeys[0]).id));
 const su=(await s.execute('undo')).model;near(su.volume,seatStock.volume);eq(su.undo,0);
 const sd=(await s.execute('redo')).model;near(sd.volume,sf.volume);
 const sx=await s.execute('export'),st=await sx.file.text();ok(st.includes('CYLINDRICAL_SURFACE'));ok(st.includes('CONICAL_SURFACE'));
 const sr=(await s.execute('open',{file:new Uint8Array(await sx.file.arrayBuffer())})).model;near(sr.volume,sf.volume);eq(sr.bodies.length,2);
 ok(sr.edges.some(e=>e.radius===5&&Math.abs(e.center?.[2]-1)<1e-6));ok(sr.faces.some(f=>f.kind==='CONE'));
 const z=await load(compound),zr=z.edges.find(e=>e.bore&&e.center[2]>7&&e.center[0]<10), base={revision:z.revision,edges:[zr.key],mode:'counterbore',size:10,depth:2};
 for(const invalid of [{revision:z.revision-1},{edges:[boss.key]},{edges:[zr.key,zr.key]},{size:5},{depth:8},{size:18},{bodyKey:z.bodies.find(b=>b.key!==zr.bodyKeys[0]).key}]){await assert.rejects(s.execute('edit',{...base,...invalid}));checks++;}
 const after=(await s.execute('remesh',{tolerance:.15})).model;near(after.volume,z.volume);eq(after.undo,0);eq(after.bodies.length,2);
 // Acute included angle and an arbitrarily oriented imported piece.
 const rb=makeBox([0,0,0],[30,26,8]),rd=makeCylinder(3,10,[8,8,-1]),rotated=rb.cut(rd).rotate(31,[0,0,0],[0,1,0]);
 try{const t=await load(rotated),tr=t.edges.find(e=>e.bore&&Math.abs(e.radius-3)<1e-6);ok(tr);ok(Math.abs(tr.bore.axis[0])>.4);near(tr.bore.depth,8);
 const a=82,depth=2/Math.tan(a*Math.PI/360),r=(await s.execute('edit',{revision:t.revision,edges:[tr.key],mode:'countersink',size:10,angle:a}));near(r.usedDepth,depth);near(t.volume-r.model.volume,Math.PI*depth*((25+15+9)/3-9));ok(r.model.faces.some(f=>f.kind==='CONE'));}finally{rotated.delete();rb.delete();rd.delete();}
 // Nearby-hole interference even though there is abundant stock around the lip.
 const nb=makeBox([0,0,0],[30,26,8]),nd=makeCylinder(3,10,[8,8,-1]),nblank=nb.cut(nd),closeDrill=makeCylinder(2,10,[14,8,-1]),nearby=nblank.cut(closeDrill);
 try{const n=await load(nearby),nr=n.edges.find(e=>e.bore&&e.center[0]<10&&e.center[2]>7);await assert.rejects(s.execute('edit',{revision:n.revision,edges:[nr.key],mode:'counterbore',size:10,depth:2}),/intersects/);checks++;await assert.rejects(s.execute('edit',{revision:n.revision,edges:[nr.key],mode:'counterseat',size:10,depth:.4,angle:90}),/intersects/);checks++;}finally{nearby.delete();closeDrill.delete();nb.delete();nd.delete();nblank.delete();}
 // Flat floor: opening is recognized, but the floor is never an editable rim.
 const bb=makeBox([0,0,0],[30,26,8]),blindTool=makeCylinder(3,4,[8,8,5]),blind=bb.cut(blindTool),
 blindCompound=makeCompound([blind.clone(),makeCylinder(4,9,[45,8,-1])]);
 try{
 const bytes=new Uint8Array(await (await blindCompound.blobSTEP()).arrayBuffer());
 if(process.env.STEP_BLIND_FILE)await writeFile(process.env.STEP_BLIND_FILE,bytes);
 const b=await load(blindCompound),br=b.edges.find(e=>e.radius===3&&e.center[2]>7),floor=b.edges.find(e=>e.radius===3&&Math.abs(e.center[2]-5)<1e-6);
 ok(br?.bore);eq(br.bore.kind,'blind');eq(b.edges.filter(e=>e.bore).length,1);ok(floor&&!floor.bore);
 near(br.bore.depth,3);near(br.bore.axis[2],-1);near(br.bore.diameter,6);
 const otherB=b.bodies.find(x=>x.key!==br.bodyKeys[0]);
 const base={revision:b.revision,edges:[br.key],mode:'counterbore',size:10,depth:1,bodyKey:br.bodyKeys[0]};
 for(const invalid of [{depth:3},{depth:3.1},{size:18},{edges:[floor.key]},{bodyKey:otherB.key}]){
   await assert.rejects(s.execute('edit',{...base,...invalid}));checks++;
 }
 const unchanged=(await s.execute('remesh',{tolerance:.04})).model;eq(unchanged.undo,0);near(unchanged.volume,b.volume);
 const rim=unchanged.edges.find(e=>e.bore),req={...base,revision:unchanged.revision,edges:[rim.key],bodyKey:rim.bodyKeys[0]};
 const pv=await s.execute('preview',req);eq(pv.model.revision,null);eq(pv.model.undo,0);
 near(unchanged.volume-pv.model.volume,16*Math.PI);near(pv.usedDepth,1);
 const fin=(await s.execute('edit',req)).model;near(fin.volume,pv.model.volume);
 ok(fin.bodies.some(x=>x.id===otherB.id));eq(fin.undo,1);
 // A flat circular blind floor is preserved in its original plane.
 ok(fin.edges.some(e=>e.radius===3&&e.center&&Math.abs(e.center[2]-5)<1e-6));
 // Neither the big opening nor the smaller internal shoulder is an eligible fresh bore.
 eq(fin.edges.filter(e=>e.bore).length,0);
 const u=(await s.execute('undo')).model;near(u.volume,b.volume);eq(u.undo,0);ok(u.edges.find(e=>e.bore)?.bore.kind==='blind');
 const red=(await s.execute('redo')).model;near(red.volume,fin.volume);
 const uu=(await s.execute('undo')).model,ur=uu.edges.find(e=>e.bore);
 const sink={revision:uu.revision,edges:[ur.key],mode:'countersink',size:10,angle:90};
 const cs=await s.execute('edit',sink);near(cs.usedDepth,2);near(uu.volume-cs.model.volume,2*Math.PI*((25+15+9)/3-9));
 ok(cs.model.bodies.some(x=>x.id===otherB.id));
 const exp=await s.execute('export');ok((await exp.file.text()).includes('CONICAL_SURFACE'));
 const re=(await s.execute('open',{file:new Uint8Array(await exp.file.arrayBuffer())})).model;
 near(re.volume,cs.model.volume);eq(re.bodies.length,2);ok(re.edges.some(e=>e.radius===3&&e.center&&Math.abs(e.center[2]-5)<1e-6));
 const sb=await load(blindCompound),sbr=sb.edges.find(e=>e.bore);
 const srq={revision:sb.revision,edges:[sbr.key],mode:'counterseat',size:10,depth:.4,angle:90};
 await assert.rejects(s.execute('edit',{...srq,depth:1}),/leave the original bore/);checks++;
 const sbrp=await s.execute('preview',srq);near(sbrp.usedDepth,2.4);near(sb.volume-sbrp.model.volume,Math.PI*(.4*16+2*((25+15+9)/3-9)));
 const sbf=(await s.execute('edit',srq)).model;eq(sbf.undo,1);
 ok(sbf.edges.some(e=>e.radius===3&&Math.abs(e.center?.[2]-5)<1e-6));
 ok(sbf.edges.some(e=>e.radius===5&&Math.abs(e.center?.[2]-7.6)<1e-6));
 ok(sbf.edges.some(e=>e.radius===3&&Math.abs(e.center?.[2]-5.6)<1e-6));
 const sbu=(await s.execute('undo')).model;near(sbu.volume,sb.volume);
 // Same geometry rotated 31 degrees: CAD normals, not world-Z assumptions.
 const rot=blind.rotate(31,[0,0,0],[0,1,0]);
 try{const r=await load(rot),edge=r.edges.find(e=>e.bore);ok(edge);eq(edge.bore.kind,'blind');near(edge.bore.depth,3);
 ok(Math.abs(edge.bore.axis[0])>.4);
 const out=await s.execute('edit',{revision:r.revision,edges:[edge.key],mode:'counterbore',size:10,depth:1});
 near(r.volume-out.model.volume,16*Math.PI);
 const orig=(await s.execute('undo')).model,rim=orig.edges.find(e=>e.bore);
 const seat=await s.execute('edit',{revision:orig.revision,edges:[rim.key],mode:'counterseat',size:10,depth:.4,angle:90});
 near(seat.usedDepth,2.4);near(orig.volume-seat.model.volume,Math.PI*(.4*16+2*((25+15+9)/3-9)));}finally{rot.delete();}
 }finally{blindCompound.delete();blind.delete();blindTool.delete();bb.delete();}
 // A coaxial circular stock with an exterior outward-normal wall is not
 // an internal shoulder. Its opening must still qualify.
 const cylindrical=makeCylinder(8,8,[0,0,0]),dr=makeCylinder(3,4,[0,0,5]),roundBlind=cylindrical.cut(dr);
 try{const b=await load(roundBlind),r=b.edges.find(e=>e.bore);ok(r);eq(r.bore.kind,'blind');near(r.bore.depth,3);
 const v=await s.execute('edit',{revision:b.revision,edges:[r.key],mode:'counterbore',size:10,depth:1});near(b.volume-v.model.volume,16*Math.PI);}
 finally{roundBlind.delete();dr.delete();cylindrical.delete();}
 // A drill-point cone is deliberately outside the supported flat-bottom contract.
 const nb2=makeBox([0,0,0],[30,26,8]),cp=makePolygon([[8,8,4],[11,8,6],[11,8,9],[8,8,9]]),
 conical=revolution(cp,[8,8,4],[0,0,1],360),drilled=nb2.cut(conical);
 try{const m=await load(drilled);eq(m.edges.filter(e=>e.bore).length,0);
 const r=m.edges.find(e=>e.radius===3&&e.center?.[2]>7);
 ok(r);await assert.rejects(s.execute('preview',{revision:m.revision,edges:[r.key],mode:'counterbore',size:10,depth:1}),/flat-bottom/);checks++;}
 finally{drilled.delete();conical.delete();cp.delete();nb2.delete();}

 console.log(`PASS ${checks} native bore checks`);
}finally{await s.dispose();for(const x of [compound,other,part,blank,drill2,drill,box])x.delete()}
