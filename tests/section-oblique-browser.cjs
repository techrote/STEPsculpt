// SPDX-License-Identifier: AGPL-3.0-only
// node tests/section-oblique-browser.cjs path/to/playwright-core path/to/chromium
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{pathToFileURL}=require("node:url");
const {chromium}=require(path.resolve(process.argv[2]));
(async()=>{
  const {createStepSession}=await import("../src/session.js"),{makeBox,makeCylinder}=await import("replicad");
  const native=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  const box=makeBox([-6,-4,-2],[6,4,2]),hole=makeCylinder(2,8,[0,0,-4]),part=box.cut(hole);
  box.delete();hole.delete();
  let data,stock;try{data=Buffer.from(await (await part.blobSTEP()).arrayBuffer());stock=(await native.execute("open",{file:data})).model;}finally{part.delete();}
  const expected=await native.execute("section",{revision:stock.revision,axis:"custom",normal:[1,0,-1],offset:0});
  const browser=await chromium.launch({executablePath:process.argv[3],headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1280,height:960}}),page=await context.newPage();
    const errors=[],network=[];page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000});
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    await q("#file").setInputFiles({name:"bored-plate.step",mimeType:"application/step",buffer:data});await wait("STEP solid ready");
    const metric=await q("#metrics").textContent();
    assert(await q("#section-normal-options").isHidden());
    await q("#section-axis").selectOption("custom");
    assert(await q("#section-normal-options").isVisible());
    await q("#section-normal-x").fill("0");await q("#section-normal-z").fill("0");
    assert(await q("#section-run").isDisabled());
    await q("#section-normal-x").fill("1");await q("#section-normal-z").fill("-1");
    await q("#section-offset").fill("0");
    assert(await q("#section-run").isEnabled());assert.match(await q("#section-offset-label").textContent(),/Signed distance from origin/);
    await q("#section-run").click();await wait("Native section ready");
    const facts=await q("#section-facts").textContent();
    assert(facts.includes(expected.edges.length+" native section edges"));assert(facts.includes(expected.length.toFixed(4)));
    assert(facts.includes(expected.region.total.toFixed(4)));
    assert(await q("#apply").isDisabled());assert(await q("#select-face").isDisabled());
    assert.equal(await q("#metrics").textContent(),metric);assert(await q("#undo").isDisabled());
    await q("#section-facts").scrollIntoViewIfNeeded();await page.waitForTimeout(300);
    const negative=await page.screenshot({path:path.resolve(__dirname,"../oblique-negative.png")});
    await q("#section-flip").check();await page.waitForTimeout(300);
    const positive=await page.screenshot({path:path.resolve(__dirname,"../oblique-positive.png")});
    assert(!negative.equals(positive));
    const download=page.waitForEvent("download");await q("#save").click();const exported=await download;
    const out=await fs.readFile(await exported.path()),restored=(await native.execute("open",{file:out})).model;
    assert(Math.abs(restored.volume-stock.volume)<1e-6);assert.equal(restored.faces.length,stock.faces.length);
    await q("#section-normal-x").fill("2");assert.equal(await q("#section-facts").textContent(),"");
    await q("#section-normal-z").fill("-2");await q("#section-offset").fill("0");await q("#section-run").click();await wait("Native section ready");
    assert.equal(await q("#section-facts").textContent(),facts);
    await q("#section-exit").click();assert(await q("#select-face").isEnabled());
    await q("#section-axis").selectOption("z");assert(await q("#section-normal-options").isHidden());
    assert.equal(await q("#metrics").textContent(),metric);assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    await context.close();
    console.log("Offline custom oblique section browser: normal input, zero refusal, signed plane, native facts, clip flip, scale equivalence, unchanged STEP reimport and exit passed.");
  }finally{await browser.close();await native.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1});
