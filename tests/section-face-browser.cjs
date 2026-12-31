// SPDX-License-Identifier: AGPL-3.0-only
// node tests/section-face-browser.cjs path/to/playwright-core path/to/chromium
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),os=require("node:os"),{pathToFileURL}=require("node:url");
const {chromium}=require(path.resolve(process.argv[2]));
(async()=>{
  const {createStepSession}=await import("../src/session.js"),{makeBox,makeCylinder}=await import("replicad");
  const native=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  const box=makeBox([-6,-4,-2],[6,4,2]),hole=makeCylinder(2,8,[0,0,-4]),part=box.cut(hole);
  box.delete();hole.delete();const inclined=part.rotate(35,[0,0,0],[0,1,0]);part.delete();
  const shifted=inclined.translate([14,-7,9]);inclined.delete();
  let data,stock;try{data=Buffer.from(await (await shifted.blobSTEP()).arrayBuffer());stock=(await native.execute("open",{file:data})).model;}finally{shifted.delete();}
  const top=stock.faces.find(f=>f.kind==="PLANE"&&f.normal?.[0]>.4&&f.normal?.[2]>.7),curved=stock.faces.find(f=>f.kind!=="PLANE");
  assert(top&&curved);
  const browser=await chromium.launch({executablePath:process.argv[3],headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await context.newPage();
    const errors=[],network=[];page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000});
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    await q("#file").setInputFiles({name:"inclined-bored-plate.step",mimeType:"application/step",buffer:data});await wait("STEP solid ready");
    const metric=await q("#metrics").textContent();
    assert(await q("#section-use-face").isDisabled());assert(await q('#section-axis option[value="face"]').isDisabled());
    await q("#select-face").click();await q("#view-direction").selectOption("top");
    const canvas=q("#view canvas"),bounds=await canvas.boundingBox();
    // At this real top-view point we hit the inclined broad face, not the hole.
    await canvas.click({position:{x:bounds.width/2+140,y:bounds.height/2}});
    const chosen=await q("#edge-list option:checked").evaluateAll(e=>e.map(x=>Number(x.value)));
    assert.deepEqual(chosen,[top.key]);
    assert(await q("#section-use-face").isEnabled());
    await q("#section-use-face").click();await wait("Native plane referenced");
    assert.equal(await q("#section-axis").inputValue(),"face");
    assert.match(await q("#section-reference").textContent(),new RegExp("Face "+top.key+" reference"));
    assert.match(await q("#section-offset-label").textContent(),/Offset from face/);
    assert(Number(await q("#section-offset").inputValue())<0);
    // Selecting another CAD surface cannot silently change the reference snapshot.
    await q("#edge-list").selectOption(String(curved.key));assert(await q("#section-use-face").isDisabled());
    assert.match(await q("#section-reference").textContent(),new RegExp("Face "+top.key+" reference"));
    await q("#section-offset").fill("-2");
    await q("#section-run").click();await wait("Native section ready");
    assert.match(await q("#section-facts").textContent(),/5 native section edges · 52.5664 mm/);
    assert.match(await q("#section-facts").textContent(),new RegExp("from Face "+top.key+" at signed -2 mm"));
    assert(await q("#apply").isDisabled());assert(await q("#select-face").isDisabled());assert(await q("#section-use-face").isDisabled());
    await q("#view-direction").selectOption("perspective");await page.waitForTimeout(300);
    const negative=await canvas.screenshot({path:path.join(os.tmpdir(),"steps2001-face-section-negative.png")});
    await q("#section-flip").check();await page.waitForTimeout(300);
    const positive=await canvas.screenshot({path:path.join(os.tmpdir(),"steps2001-face-section-positive.png")});
    assert(!negative.equals(positive),"flipped true inclined section must change rendered scene");
    assert.equal(await q("#metrics").textContent(),metric);assert(await q("#undo").isDisabled());
    await q("#section-offset").fill("2");assert.equal(await q("#section-facts").textContent(),"");
    await q("#section-run").click();await wait("Native section ready");assert.match(await q("#section-facts").textContent(),/0 native section edges/);
    await q("#section-exit").click();assert(await q("#select-face").isEnabled());
    // Axis changes retain the chosen plane snapshot until a model revision changes.
    await q("#section-axis").selectOption("z");await q("#section-axis").selectOption("face");
    assert.match(await q("#section-reference").textContent(),new RegExp("Face "+top.key+" reference"));
    await q("#section-offset").fill("-2");await q("#section-run").click();await wait("Native section ready");
    const download=page.waitForEvent("download");await q("#save").click();const exported=await download;
    const out=await fs.readFile(await exported.path());const restored=(await native.execute("open",{file:out})).model;
    assert(Math.abs(restored.volume-stock.volume)<1e-6);assert.equal(restored.faces.length,stock.faces.length);
    await page.getByText("Display and export",{exact:true}).click();await q("#detail").selectOption(".15");await wait("Display detail updated");
    assert.equal(await q("#section-axis").inputValue(),"z");assert(await q('#section-axis option[value="face"]').isDisabled());
    assert.equal(await q("#section-reference").textContent(),"");assert.equal(await q("#section-facts").textContent(),"");
    assert(await q("#select-face").isEnabled());assert.equal(await q("#metrics").textContent(),metric);assert(await q("#undo").isDisabled());
    // Selecting a curved face refuses reference even after reopening selection UI.
    const cylinder=(await q("#edge-list option").allTextContents()).find(t=>t.includes("CYLINDER"));
    assert(cylinder);await q("#edge-list").selectOption({label:cylinder});assert(await q("#section-use-face").isDisabled());
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);await context.close();
    console.log("Offline selected-face section browser: actual inclined face pick, signed offset, reference snapshot, flip, curved refusal, unchanged export and remesh invalidation passed.");
  }finally{await browser.close();await native.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1});
