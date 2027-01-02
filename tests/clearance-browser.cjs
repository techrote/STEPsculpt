// SPDX-License-Identifier: AGPL-3.0-only
// node tests/clearance-browser.cjs path/to/playwright-core path/to/chromium
// Native fixture generated locally, no server or external requests.
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,executablePath]=process.argv.slice(2);
const {chromium}=require(path.resolve(dep));
(async()=>{
  const {createStepSession}=await import("../src/session.js");
  const {makeBox,makeCompound}=await import("replicad");
  const session=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  let fixture,topLabels,sideLabel,scope;
  try{
    const a=makeBox([0,0,0],[4,4,4]),b=makeBox([7,0,0],[11,4,4]),compound=makeCompound([a,b]);
    const blob=await compound.blobSTEP();a.delete();b.delete();compound.delete();fixture=Buffer.from(await blob.arrayBuffer());
    const m=(await session.execute("open",{file:await blob.arrayBuffer()})).model;
    const tops=m.faces.filter(f=>f.normal?.[2]>.99).sort((a,b)=>a.planeOrigin[0]-b.planeOrigin[0]);
    topLabels=tops.map(f=>"Face "+f.key+" · ");scope=String(tops[0].bodyKeys[0]);
    const side=m.faces.find(f=>f.bodyKeys[0]===tops[0].bodyKeys[0]&&f.normal?.[1]<-.99);
    sideLabel="Face "+side.key+" · ";
  }finally{await session.dispose();}
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await context.newPage();
    const network=[],errors=[];page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url())});page.on("pageerror",e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000});
    const metric=()=>q("#metrics").textContent();
    const unpack=t=>{const m=t.match(/(\d+) CAD edges · ([\d.,]+) mm³ · (\d+) bodies/);assert(m);return [Number(m[1]),Number(m[2].replaceAll(",","")),Number(m[3])];};
    const select=async labels=>{const ids=await q("#edge-list option").evaluateAll((o,labels)=>labels.map(l=>o.find(e=>e.textContent.startsWith(l))?.value),labels);assert(ids.every(Boolean));await q("#edge-list").selectOption(ids);};
    const clear=async()=>{assert(await q("#clearance-label").isHidden());assert.equal(await q("#clearance-facts").textContent(),"");};
    await q("#file").setInputFiles({name:"finite-gap.step",mimeType:"application/step",buffer:fixture});await wait("STEP solid ready");
    const initial=await metric();assert.match(initial,/128 mm³ · 2 bodies/);await q("#select-face").click();await select(topLabels);
    assert.match(await q("#selection-facts").textContent(),/Supporting plane separation: 0 mm/);
    await q("#clearance").click();await wait("Native clearance measured");assert.match(await q("#clearance-facts").textContent(),/Trimmed minimum: 3 mm/);
    assert.equal(await q("#clearance-label").textContent(),"3 mm");assert(await q("#clearance-label").isVisible());assert.equal(await metric(),initial);
    assert(await q("#undo").isDisabled());assert(await q("#redo").isDisabled());
    await page.screenshot({path:"clearance-native-witness.png"});
    await q("#body-filter").selectOption(scope);await clear();
    // Pick adjacent physical faces using normal viewport clicks rather than
    // manipulating the selection state or invoking the CAD worker directly.
    const canvas=q("#view canvas");
    const positions=await canvas.evaluate(canvas=>{
      const {width,height}=canvas.getBoundingClientRect(),c=[5.5,2,2];
      const n=v=>{const m=Math.hypot(...v);return v.map(x=>x/m);},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
      const back=n([1,-1.4,1]),right=n(cross([0,0,1],back)),up=cross(back,right),f=1/Math.tan(21*Math.PI/180);
      return [[2,2,4],[2,0,2]].map(p=>{const d=p.map((x,i)=>x-c[i]),z=Math.hypot(...c)*3.4-dot(d,back);return {x:width/2+f*dot(d,right)*height/(2*z),y:height/2-f*dot(d,up)*height/(2*z)};});
    });
    await canvas.click({position:positions[0]});
    await canvas.click({position:positions[1],modifiers:["Control"]});
    const picked=await q("#edge-list option:checked").allTextContents();
    assert.equal(picked.length,2);assert(picked.some(t=>t.startsWith(topLabels[0])));assert(picked.some(t=>t.startsWith(sideLabel)));
    await q("#clearance").click();await wait("Native clearance measured");
    assert.match(await q("#clearance-facts").textContent(),/Trimmed minimum: 0 mm.*not penetration depth/);
    assert.equal(await q("#clearance-label").textContent(),"0 mm · no positive gap");
    await q("#patch-boundary").click();await wait("Selected 6 patch perimeter");await clear();
    assert.equal(await q("#count").textContent(),"6 selected");
    // A measured patch should transfer to a real native finishing operation,
    // without including its internal shared edge or the other body.
    await q("#size").fill(".25");await q("#preview").click();await wait("Preview only");
    assert.equal(await metric(),initial);assert(await q("#undo").isDisabled());
    await page.screenshot({path:"clearance-perimeter-preview.png"});
    await q("#preview").click();await wait("Preview dismissed");assert.equal(await metric(),initial);
    await q("#apply").click();await wait("Chamfer applied");const finished=await metric();
    assert.notEqual(finished,initial);assert.match(finished,/mm³ · 2 bodies/);
    assert(unpack(finished)[1]<128);
    const [download]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);
    const bytes=await fs.readFile(await download.path());assert.match(bytes.toString(),/PLANE/);
    // STEP export must preserve the edited volume and untouched second body.
    const check=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
    try{
      const result=(await check.execute("open",{file:bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)})).model;
      assert.equal(result.bodies.length,2);
      assert(result.bodies.some(b=>Math.abs(b.volume-64)<1e-6),"unaffected box must remain exactly 64 mm³");
      assert(result.volume<128&&result.volume>64);
    }finally{await check.dispose();}
    await q("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),initial);
    await q("#redo").click();await wait("Edit restored");assert.equal(await metric(),finished);
    await q("#file").setInputFiles({name:"patch-roundtrip.step",mimeType:"application/step",buffer:bytes});await wait("STEP solid ready");
    // STEP serialization can move the final displayed digit across a rounding
    // tie; require identical topology and no more than one displayed unit.
    const [edgeCount,volume,bodyCount]=unpack(await metric()),[finishedEdges,finishedVolume,finishedBodies]=unpack(finished);
    assert.equal(edgeCount,finishedEdges);assert.equal(bodyCount,finishedBodies);assert(Math.abs(volume-finishedVolume)<.000100001);
    await q("#file").setInputFiles({name:"finite-gap.step",mimeType:"application/step",buffer:fixture});await wait("STEP solid ready");assert.equal(await metric(),initial);
    await q("#body-filter").selectOption(scope);
    await q("#select-face").click();await q("#all").click();assert(await q("#patch-boundary").isDisabled(),"closed solid exposes no perimeter");
    await q("#body-filter").selectOption("");await select(topLabels);await q("#clearance").click();await wait("Native clearance measured");
    await q("details").last().locator("summary").click();await q("#detail").selectOption(".01");await wait("Display detail updated");await clear();
    assert.equal(await q("#count").textContent(),"2 selected");assert.equal(await metric(),initial);
    await q("#clearance").click();await wait("Native clearance measured");await q("#clear").click();await clear();
    await q("#demo").click();await wait("Demo solid ready");await clear();
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
    console.log("PASS: exact standalone native trimmed 3 mm and contact witness, canvas-pick scoped patch perimeter, preview/apply/undo/redo/STEP roundtrip with untouched 64 mm³ body, remesh/selection/model invalidation, offline.");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
