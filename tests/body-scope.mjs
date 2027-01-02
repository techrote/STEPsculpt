// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
import {inBody,selectionFacts,boundaryKeys} from "../src/inspection.js";
import {traceChainDetailed,traceVertexChainDetailed} from "../src/chains.js";
const require=createRequire(import.meta.url);
const c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
const equal=(a,b)=>{assert.deepEqual(a,b);checks++;};
const ok=(a,msg)=>{assert.ok(a,msg);checks++;};
const near=(a,b)=>ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
try {
  // A bored rectangular stock and an independent round boss, separated by a gap.
  const blank=makeBox([0,0,0],[20,16,5]),drill=makeCylinder(3,7,[8,8,-1],[0,0,1]),
  bored=blank.cut(drill),loose=makeCylinder(4,7,[30,8,0],[0,0,1]),
  multi=makeCompound([bored,loose]);
  try{
    const bytes=new Uint8Array(await (await multi.blobSTEP()).arrayBuffer());
    if(process.env.STEP_BODY_FILE)await writeFile(process.env.STEP_BODY_FILE,bytes);
    const m=(await c.execute("open",{file:bytes})).model;
    equal(m.bodies.length,2);
    const a=m.bodies.find(b=>Math.abs(b.volume-(1600-45*Math.PI))<1e-6);
    const b=m.bodies.find(b=>Math.abs(b.volume-112*Math.PI)<1e-6);
    ok(a&&b);
    near(m.volume,a.volume+b.volume);
    for(const kind of ["edges","faces","vertices"]){
      const one=m[kind].filter(e=>inBody(e,a.key));
      const two=m[kind].filter(e=>inBody(e,b.key));
      equal(one.length+two.length,m[kind].length);
      ok(one.length>0&&two.length>0);
      ok(one.every(e=>!inBody(e,b.key)));
      ok(two.every(e=>!inBody(e,a.key)));
      ok(m[kind].every(e=>e.bodyKeys.length===1));
    }
    ok(!inBody({bodyKeys:[1,2]},1));
    ok(!inBody({bodyKeys:[]},1));
    ok(inBody({bodyKeys:[1,2]},null));
    const rim=m.edges.find(e=>inBody(e,a.key)&&e.kind==="CIRCLE"&&e.center[2]>4.9);
    const other=m.edges.find(e=>inBody(e,b.key)&&e.kind==="CIRCLE");
    ok(rim&&other);
    equal(rim.seam,false);equal(rim.closed,true);equal(rim.adjacentFaceCount,2);
    const seams=m.edges.filter(e=>e.seam);
    ok(seams.length>=2,"BRep_Tool confirms cylindrical parameter seams");
    ok(seams.every(e=>e.adjacentFaceCount===1));
    equal(traceChainDetailed(m.edges,rim.key).stops[0].reason,"closed-edge");
    for(const seam of seams){
      equal(traceChainDetailed(m.edges,seam.key).stops[0].reason,"seam");
      ok(selectionFacts(m,new Set([seam.key]),"edge").some(t=>t.includes("Parametric seam")));
    }
    const base={mode:"chamfer",target:"edge",size:.4,bodyKey:a.key,revision:m.revision};
    await assert.rejects(c.execute("edit",{...base,edges:[other.key]}),/not exclusive/);checks++;
    await assert.rejects(c.execute("edit",{...base,edges:[rim.key,other.key]}),/not exclusive/);checks++;
    await assert.rejects(c.execute("edit",{...base,revision:undefined,edges:[rim.key]}),/scope is stale/);checks++;
    await assert.rejects(c.execute("edit",{...base,bodyKey:999,edges:[rim.key]}),/scope is stale/);checks++;
    const candidate=(await c.execute("preview",{...base,edges:[rim.key]})).model;
    equal(candidate.revision,null);ok(candidate.volume<m.volume);
    near(candidate.bodies.find(x=>x.id===b.id).volume,b.volume);
    const done=(await c.execute("edit",{...base,edges:[rim.key]})).model;
    equal(done.undo,1);near(done.volume,candidate.volume);near(done.bodies.find(x=>x.id===b.id).volume,b.volume);
    const old=(await c.execute("undo")).model;near(old.volume,m.volume);equal(old.undo,0);
    const detail=(await c.execute("remesh",{tolerance:.01})).model;
    equal(detail.bodies.map(x=>x.id).sort(),old.bodies.map(x=>x.id).sort());
    const dRim=detail.edges.find(x=>x.edgeId===rim.edgeId);
    ok(dRim&&inBody(dRim,detail.bodies.find(x=>x.id===a.id).key));
    // Real B-rep topology, with an explicitly isolated one-edge graph so the
    // native rectangular corner's three-way fork cannot obscure reach proof.
    const scope=detail.bodies.find(x=>x.id===a.id).key;
    const nativeEdge=detail.edges.find(e=>inBody(e,scope)&&e.kind==="LINE"&&e.tips?.length===2&&e.length>1&&e.tips.every(t=>t.point.every(Number.isFinite)));
    ok(nativeEdge);
    const vtx=detail.vertices.find(v=>v.id===nativeEdge.tips[0].id);
    const far=detail.vertices.find(v=>v.id===nativeEdge.tips[1].id);
    ok(vtx&&far&&vtx.key!==far.key);
    const blocked=traceVertexChainDetailed([nativeEdge],detail.vertices,vtx.key,{reach:nativeEdge.length-.01});
    equal(blocked.keys,[vtx.key]);equal(blocked.stops[0].reason,"reach");
    equal(traceVertexChainDetailed([nativeEdge],detail.vertices,vtx.key,{reach:nativeEdge.length}).keys,[vtx.key,far.key]);
    const cornerEdit={mode:"chamfer",target:"vertex",size:.2,bodyKey:scope,revision:detail.revision};
    const cut=(await c.execute("preview",{...cornerEdit,edges:blocked.keys})).model;
    near(cut.volume,(await c.execute("preview",{...cornerEdit,edges:[vtx.key]})).model.volume);
    const committed=(await c.execute("edit",{...cornerEdit,edges:blocked.keys})).model;
    near(committed.volume,cut.volume);equal(committed.undo,1);
    const restored=(await c.execute("undo")).model;near(restored.volume,detail.volume);
    const remodeled=(await c.execute("remesh",{tolerance:.04})).model;
    near(remodeled.volume,detail.volume);
    const e2=remodeled.edges.find(e=>e.edgeId===nativeEdge.edgeId);
    ok(e2&&inBody(e2,remodeled.bodies.find(x=>x.id===a.id).key));
    const v2=remodeled.vertices.find(v=>v.id===e2.tips[0].id);
    equal(traceVertexChainDetailed([e2],remodeled.vertices,v2.key,{reach:e2.length-.01}).keys,[v2.key]);

  }finally{for(const s of [multi,bored,loose,drill,blank])s.delete();}
  // A deliberate overlapping compound: a three-edge corner cut on the large
  // stock would also cut a small separate solid crossing the selected corner.
  // The global command is allowed; the exclusive scope must reject, preserving
  // both committed geometry and history.
  const large=makeBox([0,0,0],[10,10,10]),crossing=makeBox([-.2,-.2,-.2],[.4,.4,.4]),
  overlap=makeCompound([large,crossing]);
  try{
    const bytes=await (await overlap.blobSTEP()).arrayBuffer();
    const m=(await c.execute("open",{file:bytes})).model;
    const body=m.bodies.find(b=>Math.abs(b.volume-1000)<1e-6);
    const corner=m.vertices.find(v=>inBody(v,body.key)&&v.point.every(n=>Math.abs(n)<1e-7));
    ok(corner);
    const data={mode:"chamfer",target:"vertex",size:2,edges:[corner.key],revision:m.revision};
    const global=(await c.execute("preview",data)).model;
    ok(global.volume<m.volume);
    ok(global.bodies.every(b=>Math.abs(b.volume-.216)>1e-6),"global corner cutoff changes the independent overlapping body");
    await assert.rejects(c.execute("preview",{...data,bodyKey:body.key}),/unselected body/);checks++;
    await assert.rejects(c.execute("edit",{...data,bodyKey:body.key}),/unselected body/);checks++;
    equal((await c.execute("undo")).model,undefined);
    const restored=(await c.execute("remesh",{tolerance:.04})).model;
    near(restored.volume,m.volume);equal(restored.bodies.length,2);
  }finally{overlap.delete();crossing.delete();large.delete();}
  // Independent abstract topological controls confirm that ties and branches
  // never silently pick a winner; named reasons explain why the trace stops.
  const tip=(id,dir)=>({id,dir});
  const line=(key,a,b,dir=[1,0,0],extra={})=>({key,length:3,tips:[tip(a,dir),tip(b,dir.map(x=>-x))],...extra});
  const ar=[line(1,0,1),line(2,1,2),line(3,1,3,[.8,.6,0])];
  equal(traceChainDetailed(ar,1,{both:false}).stops[0].reason,"branch");
  equal(traceChainDetailed(ar,1,{both:false,branch:false}).keys,[1,2]);
  const tied=[...ar.slice(0,2),line(3,1,3)];
  equal(traceChainDetailed(tied,1,{both:false,branch:false}).stops[0].reason,"tie");
  equal(traceChainDetailed([...ar.slice(0,1),line(5,1,2,[1,0,0],{seam:true})],1,{both:false}).stops[0].reason,"seam-blocked");
  equal(traceChainDetailed(ar,1,{both:false,limit:1}).stops[0].reason,"limit");
  equal(traceChainDetailed(ar,1,{both:false,branch:false,reach:3}).stops[0].reason,"reach");
  equal(traceVertexChainDetailed(ar,[{key:1,id:1}],1,{branch:false}).stops[0].reason,"vertex-branch");
  equal(traceVertexChainDetailed(ar.slice(0,2),[{key:1,id:1}],1,{both:false}).stops[0].reason,"vertex-branch");
  const square=[line(1,0,1),line(2,1,2,[0,1,0]),line(3,2,3,[-1,0,0]),line(4,3,0,[0,-1,0])];
  const loop=traceChainDetailed(square,1,{turn:90,both:false});
  equal(loop.keys,[1,2,3,4]);equal(loop.stops[0].reason,"closed-loop");
  equal(traceChainDetailed(square,1,{turn:90}).stops.length,1);
}finally{await c.dispose();}
console.log("PASS",checks,"body-scope and chain-diagnostic checks");
