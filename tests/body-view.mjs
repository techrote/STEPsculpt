// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {makeBox,makeCylinder,makeCompound} from "replicad";
import {createStepSession} from "../src/session.js";
import {isolateBodyDisplay} from "../src/body-view.js";
const require=createRequire(import.meta.url);
const c=await createStepSession(await readFile(require.resolve("replicad-opencascadejs/wasm")));
let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
const ok=(a)=>{assert.ok(a);checks++;};
try {
  // Coaxial separated-depth parts: in top view, the small upper cylinder
  // genuinely occludes the base's planar face. These are actual OCCT solids.
  const base=makeBox([0,0,0],[20,16,5]),drill=makeCylinder(3,7,[4,4,-1],[0,0,1]),
    plate=base.cut(drill),upper=makeCylinder(5,4,[10,8,12],[0,0,1]),assembly=makeCompound([plate,upper]);
  try{
    const bytes=new Uint8Array(await (await assembly.blobSTEP()).arrayBuffer());
    if(process.env.STEP_BODY_VIEW_FILE)await writeFile(process.env.STEP_BODY_VIEW_FILE,bytes);
    const m=(await c.execute("open",{file:bytes})).model;
    const before={triangles:m.triangles.slice(),lines:m.lines.slice(),positions:m.positions.slice()};
    eq(m.bodies.length,2);
    const a=m.bodies.find(b=>b.volume>1000),b=m.bodies.find(b=>b.volume<1000);
    ok(a&&b);const one=isolateBodyDisplay(m,a.key),two=isolateBodyDisplay(m,b.key);
    const near=(x,y)=>ok(x.every((v,i)=>Math.abs(v-y[i])<0.1));
    near(one.min,[0,0,0]);near(one.max,[20,16,5]);near(two.min,[5,3,12]);near(two.max,[15,13,16]);
    eq(one.triangles.length+two.triangles.length,m.triangles.length);
    eq(one.lines.length+two.lines.length,m.lines.length);
    for(const [body,scope] of [[a,one],[b,two]]){
      const actual=m.faces.filter(f=>f.bodyKeys[0]===body.key);
      eq(scope.faces.map(f=>f.key),actual.map(f=>f.key));
      let offset=0;
      for(let i=0;i<actual.length;i++){
        const f=actual[i],v=scope.faces[i];
        eq(v.start,offset);eq(v.count,f.count);
        eq(scope.triangles.slice(offset,offset+f.count),m.triangles.slice(f.start,f.start+f.count));
        offset+=f.count;
      }
      eq(scope.lines,Float32Array.from(m.edges.filter(e=>e.bodyKeys[0]===body.key).flatMap(e=>[...m.lines.subarray(e.start*3,(e.start+e.count)*3)])));
    }
    eq(m.triangles,before.triangles);eq(m.lines,before.lines);eq(m.positions,before.positions);
    const rejects=[{revision:null},{bodies:[]},{faces:m.faces.map((f,i)=>i===0?{...f,bodyKeys:[a.key,b.key]}:f)},
      {faces:m.faces.map((f,i)=>i===0?{...f,bodyKeys:[]}:f)},
      {faces:m.faces.map((f,i)=>i===0?{...f,start:f.start+3}:f)},
      {edges:m.edges.map((e,i)=>i===0?{...e,bodyKeys:[]}:e)}];
    for(const data of rejects){assert.throws(()=>isolateBodyDisplay({...m,...data},a.key),/incomplete or shared/);checks++;}
    assert.throws(()=>isolateBodyDisplay(m,999),/incomplete or shared/);checks++;
    const after=(await c.execute("remesh",{tolerance:.01})).model,again=after.bodies.find(x=>x.id===a.id);
    ok(again);near(isolateBodyDisplay(after,again.key).max,[20,16,5]);
    const receipt=await c.execute("export");
    const reopen=(await c.execute("open",{file:new Uint8Array(await receipt.file.arrayBuffer())})).model;
    eq(reopen.bodies.length,2);ok(Math.abs(reopen.volume-m.volume)<1e-6);
    console.log("PASS",checks,"native-topology body-display checks");
  }finally{[assembly,upper,plate,drill,base].forEach(x=>x.delete());}
}finally{await c.dispose();}
