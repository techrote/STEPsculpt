// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound,importSTEP,iterTopo,castAndDelete,measureVolume} from "replicad";
import {createStepSession} from "../src/session.js";
import {boundaryKeys,selectionFacts} from "../src/inspection.js";
const require=createRequire(import.meta.url);
const c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
const near=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`);
let checks=0;
function eq(a,b){assert.equal(a,b);checks++;}
function ok(a,msg){assert.ok(a,msg);checks++;}
function groupProof(m){
  const coverage=new Uint8Array(m.triangles.length);
  for(const f of m.faces){
    ok(f.count>0&&f.count%3===0&&f.start%3===0);
    ok(f.start+f.count<=coverage.length);
    for(let i=f.start;i<f.start+f.count;i++)coverage[i]++;
  }
  ok(coverage.every(n=>n===1),"Every display triangle index belongs to exactly one analytic face group");
}
try{
  const box=(await c.execute("demo")).model;
  eq(box.faces.length,6); groupProof(box);
  ok(box.faces.every(f=>f.kind==="PLANE"&&f.wires.length===1&&f.wires[0].complete&&f.wires[0].edges.length===4));
  near(box.faces.reduce((n,f)=>n+f.area,0),2*(30*22+30*15+22*15));
  const first=box.faces[0],orthogonal=box.faces.find(f=>f.normal.reduce((n,x,i)=>n+x*first.normal[i],0)===0);
  ok(selectionFacts(box,new Set([first.key,orthogonal.key]),"face").some(x=>x.includes("90°")));
  ok(!selectionFacts(box,new Set([first.key,orthogonal.key]),"face").some(x=>x.includes("separation")));
  // A native two-face patch shares one edge. Only its six exposed edges
  // should be selected, not the internal edge between the faces.
  const patch=new Set([first.key,orthogonal.key]);
  const shared=first.wires[0].edges.filter(k=>orthogonal.wires[0].edges.includes(k));
  eq(shared.length,1);
  const perimeter=boundaryKeys(box,patch,"patch");
  eq(perimeter.length,6);ok(!perimeter.includes(shared[0]));
  eq(boundaryKeys(box,new Set(box.faces.map(f=>f.key)),"patch").length,0);
  eq(boundaryKeys(box,new Set([first.key,99999]),"patch").length,0);
  eq(boundaryKeys({...box,edges:box.edges.map(e=>e.key===perimeter[0]?{...e,adjacentFaceCount:3}:e)},patch,"patch").length,0);
  eq(boundaryKeys({...box,faces:box.faces.map(f=>f.key===first.key?{...f,wires:[{...f.wires[0],complete:false}]}:f)},patch,"patch").length,0);
  const patchFinish={mode:"chamfer",target:"edge",edges:perimeter,size:.2,revision:box.revision};
  const patchPreview=(await c.execute("preview",patchFinish)).model;
  eq(patchPreview.revision,null);ok(patchPreview.volume<box.volume);
  const patchDone=(await c.execute("edit",patchFinish)).model;
  near(patchDone.volume,patchPreview.volume);eq(patchDone.undo,1);
  const patchFile=(await c.execute("export")).file;
  const patchImported=(await c.execute("open",{file:await patchFile.arrayBuffer()})).model;
  near(patchImported.volume,patchDone.volume);

  ok(box.faces.every(f=>f.planeOrigin?.length===3));
  const planes=box.faces.filter(f=>Math.abs(f.normal[2])>.99);
  eq(planes.length,2);
  const thickness=m=>selectionFacts(m,new Set(m.faces.filter(f=>Math.abs(f.normal?.[2]??0)>.99).map(f=>f.key)),"face");
  ok(thickness(box).includes("Supporting plane separation: 15 mm"));
  const lines=box.edges.filter(e=>e.kind==="LINE"&&Math.abs(e.tips[0].dir[0])>.99);
  const a=lines.find(e=>e.tips[0].point[1]===0&&e.tips[0].point[2]===0);
  const b=lines.find(e=>e.tips[0].point[1]===22&&e.tips[0].point[2]===0);
  ok(selectionFacts(box,new Set([a.key,b.key]),"edge").includes("Supporting line offset: 22 mm"));
  const [v0,v1]=[box.vertices.find(v=>v.point.every(n=>n===0)),box.vertices.find(v=>v.point[0]===30&&v.point[1]===0&&v.point[2]===0)];
  ok(selectionFacts(box,new Set([v0.key,v1.key]),"vertex").some(x=>x==="Point distance: 30 mm"));
  const plate=(await c.execute("sample")).model;
  groupProof(plate);
  const cap=plate.faces.find(f=>f.kind==="PLANE"&&f.normal[2]===1&&f.wires.some(w=>!w.outer));
  const [rim]=boundaryKeys(plate,new Set([cap.key]),"inner");
  eq(boundaryKeys(plate,new Set([cap.key]),"outer").length,6);
  const missing={...plate,faces:plate.faces.map(f=>f===cap?{...f,wires:f.wires.map(w=>w.outer?w:{...w,complete:false})}:f)};
  eq(boundaryKeys(missing,new Set([cap.key]),"inner").length,0);
  eq(boundaryKeys(missing,new Set([cap.key]),"outer").length,6);
  const circle=plate.edges.find(e=>e.key===rim);
  eq(circle.kind,"CIRCLE"); eq(circle.closed,true); near(circle.radius,3); near(circle.length,6*Math.PI);
  ok(selectionFacts(plate,new Set([rim]),"edge").includes("Diameter: 6 mm"));
  const rimPair=plate.edges.filter(e=>e.closed&&e.kind==="CIRCLE");
  eq(rimPair.length,2);ok(rimPair.every(e=>e.axis?.length===3));
  const ringFacts=m=>selectionFacts(m,new Set(m.edges.filter(e=>e.closed&&e.kind==="CIRCLE").map(e=>e.key)),"edge");
  for(const expected of ["Circle center distance: 8 mm","Circle axial separation: 8 mm","Circle axis offset: 0 mm","Coaxial supporting circles"])ok(ringFacts(plate).includes(expected),expected);
  const detailPlate=(await c.execute("remesh",{tolerance:.15})).model;
  ok(detailPlate.revision>plate.revision);assert.deepEqual(ringFacts(detailPlate),ringFacts(plate));checks++;
  const exportedPlate=(await c.execute("export")).file;
  const importedPlate=(await c.execute("open",{file:await exportedPlate.arrayBuffer()})).model;
  assert.deepEqual(ringFacts(importedPlate),ringFacts(plate));checks++;
  // New open has its own revision and order; select the native plate again for edits.
  const plateEdit=(await c.execute("sample")).model;
  const capEdit=plateEdit.faces.find(f=>f.kind==="PLANE"&&f.normal[2]===1&&f.wires.some(w=>!w.outer));
  const [rimEdit]=boundaryKeys(plateEdit,new Set([capEdit.key]),"inner");
  const wall=plate.faces.find(f=>f.kind==="CYLINDRE");near(wall.radius,3);near(wall.area,48*Math.PI);
  const wallPatch=boundaryKeys(plate,new Set([wall.key]),"patch");
  eq(wallPatch.length,2);
  ok(wallPatch.every(k=>plate.edges.some(e=>e.key===k&&e.closed&&!e.seam&&e.kind==="CIRCLE")));
  const seam=plate.edges.find(e=>e.seam);ok(seam&&!wallPatch.includes(seam.key));
  const wallNeighbours=plate.faces.filter(f=>f.wires.some(w=>w.edges.some(k=>wallPatch.includes(k))));
  // Adding one cap removes its common bore rim, without losing the other.
  const capPatch=boundaryKeys(plate,new Set([wall.key,wallNeighbours.find(f=>f.kind==="PLANE").key]),"patch");
  eq(capPatch.filter(k=>wallPatch.includes(k)).length,1);

  await assert.rejects(c.execute("edit",{mode:"chamfer",target:"face",edges:[capEdit.key],size:.5,revision:plateEdit.revision}),/not faces/);checks++;
  const data={mode:"chamfer",target:"edge",edges:[rimEdit],size:.5,revision:plateEdit.revision};
  const candidate=(await c.execute("preview",data)).model;eq(candidate.revision,null);ok(candidate.volume<plate.volume);
  await assert.rejects(c.execute("edit",{...data,revision:candidate.revision}),/stale/);checks++;
  const done=(await c.execute("edit",data)).model;
  eq(done.undo,1);near(done.volume,candidate.volume);
  await assert.rejects(c.execute("edit",data),/stale/);checks++;
  await assert.rejects(c.execute("edit",{...data,revision:done.revision,edges:[1,99999]}),/unknown CAD key/);checks++;
  const back=(await c.execute("undo")).model;near(back.volume,plate.volume);
  ok(back.revision>done.revision);
  const redo=(await c.execute("redo")).model;near(redo.volume,done.volume);groupProof(redo);
  const file=(await c.execute("export")).file;ok((await file.text()).includes("CONICAL_SURFACE"));
  const again=(await c.execute("open",{file:await file.arrayBuffer()})).model;near(again.volume,done.volume);
  groupProof(again);
  // Construct a printable tray plus detached stock from independent, exact B-rep
  // operations. Test hole rim selection does not bleed into the other body.
  const stock=makeBox([0,0,0],[40,30,8]), cavity=makeBox([3,3,2],[37,27,9]);
  const tray=stock.cut(cavity), drill=makeCylinder(2,4,[10,12,-1],[0,0,1]);
  const pierced=tray.cut(drill), loose=makeBox([50,0,0],[60,10,10]);
  const assembly=makeCompound([pierced,loose]);
  try{
    const bytes=await (await assembly.blobSTEP()).arrayBuffer();
    const multi=(await c.execute("open",{file:bytes})).model;
    near(multi.volume,40*30*8-34*24*6-2*Math.PI*4+1000);
    groupProof(multi);
    // Coplanar adjacent bodies are not a nonzero gap, and body ownership stays clear.
    const bottoms=multi.faces.filter(f=>f.kind==="PLANE"&&f.normal[2]<-.99&&Math.abs(f.planeOrigin[2])<1e-6);
    eq(bottoms.length,2);
    ok(selectionFacts(multi,new Set(bottoms.map(f=>f.key)),"face").includes("Coplanar supporting planes"));
    // Opposite planes on different bodies are still measured as planes, never inferred as wall thickness.
    const looseTop=multi.faces.find(f=>f.kind==="PLANE"&&f.normal[2]>.99&&Math.abs(f.planeOrigin[2]-10)<1e-6);
    ok(selectionFacts(multi,new Set([bottoms[0].key,looseTop.key]),"face").includes("Supporting plane separation: 10 mm"));
    const cap=multi.faces.find(f=>f.kind==="PLANE"&&f.normal[2]===1&&f.wires?.some(w=>!w.outer&&w.edges.some(k=>multi.edges.find(e=>e.key===k)?.radius===2)));
    ok(cap,"tray bore has its own inner rim");
    const keys=boundaryKeys(multi,new Set([cap.key]),"inner");eq(keys.length,1);
    const hole=multi.edges.find(e=>e.key===keys[0]);near(hole.radius,2);near(hole.center[0],10);near(hole.center[1],12);near(hole.center[2],2);
    const detail=(await c.execute("remesh",{tolerance:.01})).model;
    const cap2=detail.faces.find(f=>f.faceId===cap.faceId);ok(cap2,"same B-rep face identity survives remesh");
    const hole2=detail.edges.find(e=>e.edgeId===hole.edgeId);ok(hole2,"same B-rep edge identity survives remesh");near(hole2.radius,2);
    const final=(await c.execute("edit",{mode:"chamfer",target:"edge",edges:[hole2.key],size:.4,revision:detail.revision})).model;
    ok(final.volume<detail.volume);ok(final.faces.some(f=>f.kind==="CONE"));
    const finalExport=(await c.execute("export")).file;
    const exportedShape=await importSTEP(finalExport);
    try{
      const volumes=[];
      for(const solid of iterTopo(exportedShape.wrapped,"solid")){
        const part=castAndDelete(solid);
        try{volumes.push(measureVolume(part));}finally{part.delete();}
      }
      volumes.sort((a,b)=>a-b);
      eq(volumes.length,2);near(volumes[0],1000);ok(volumes[1]<40*30*8-34*24*6-2*Math.PI*4);
    }finally{exportedShape.delete();}
    const reimport=(await c.execute("open",{file:await finalExport.arrayBuffer()})).model;
    near(reimport.volume,final.volume);ok(reimport.faces.some(f=>f.kind==="CONE"));
  }finally{for(const s of [assembly,pierced,loose,tray,drill,cavity,stock])s.delete();}
  if(process.env.STEP_CUBE_FILE){
    const cube=makeBox([0,0,0],[10,10,10]);
    try{await writeFile(process.env.STEP_CUBE_FILE,new Uint8Array(await (await cube.blobSTEP()).arrayBuffer()));}finally{cube.delete();}
  }
}finally{await c.dispose()}
console.log("PASS",checks,"explicit native inspection checks plus analytic dimensions and STEP round trips");
