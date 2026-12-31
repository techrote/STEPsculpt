// SPDX-License-Identifier: AGPL-3.0-only
// node tests/bore-batch-browser.cjs <playwright-core directory> <Chromium executable> <fixture.stp>
// Create fixture with STEP_BATCH_FILE set while running tests/bore-batch.mjs.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,executablePath,fixture]=process.argv.slice(2);
const {chromium}=require(path.resolve(dep));
(async()=>{
  const {createStepSession}=await import("../src/session.js");
  const s=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const bytes=await fs.readFile(fixture),stock=(await s.execute("open",{file:new Uint8Array(bytes)})).model;
    const ris=stock.edges.filter(e=>e.bore&&e.center[2]>5&&e.center[0]<40&&Math.abs(e.radius-2)<1e-6);
    assert.equal(ris.length,4);
    const wrong=stock.edges.find(e=>e.bore&&Math.abs(e.radius-1.5)<1e-6&&e.center[2]>5),other=stock.edges.find(e=>e.bore&&e.center[0]>48&&e.center[2]>5);
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}});
    const page=await context.newPage(),errors=[],network=[];
    page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const qs=x=>page.locator(x),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000});
    const metric=()=>qs("#metrics").textContent();
    await qs("#file").setInputFiles(fixture);await wait("STEP solid ready");const before=await metric();
    await qs("#counterseat").click();await qs("#size").fill("8.2");await qs("#bore-depth").fill("0.4");await qs("#bore-angle").fill("90");
    await qs("#edge-list").selectOption([String(ris[0].key),String(wrong.key)]);assert(await qs("#apply").isDisabled());assert(await qs("#preview").isDisabled());
    await qs("#edge-list").selectOption([String(ris[0].key),String(other.key)]);assert(await qs("#apply").isDisabled());
    await qs("#edge-list").selectOption(ris.map(e=>String(e.key)));assert.equal(await qs("#count").textContent(),"4 selected");assert(await qs("#apply").isEnabled());
    await qs("#preview").click();await wait("Preview only. 4 bore openings. Depth: 2.500 mm.");
    assert.equal(await metric(),before);assert(await qs("#undo").isDisabled());
    if(process.env.STEP_BATCH_SHOT)await page.screenshot({path:process.env.STEP_BATCH_SHOT});
    await qs("#preview").click();await wait("Preview dismissed");assert.equal(await metric(),before);
    await qs("#apply").click();await wait("Counterseat applied. 4 bore openings.");const finished=await metric();assert.notEqual(finished,before);
    await qs("#undo").click();await wait("Previous solid restored.");assert.equal(await metric(),before);assert(await qs("#undo").isDisabled());
    await qs("#redo").click();await wait("Edit restored.");assert.equal(await metric(),finished);
    const [download]=await Promise.all([page.waitForEvent("download"),qs("#save").click()]);
    const re=(await s.execute("open",{file:new Uint8Array(await fs.readFile(await download.path()))})).model;
    const R=4.1,r=2,expected=4*Math.PI*(.4*(R*R-r*r)+2.1*((R*R+R*r+r*r)/3-r*r));
    assert(Math.abs(stock.volume-re.volume-expected)<1e-5);assert.equal(re.bodies.length,2);
    const spare=stock.bodies.find(b=>b.key!==ris[0].bodyKeys[0]);
    assert(re.bodies.some(b=>Math.abs(b.volume-spare.volume)<1e-6));
    assert.equal(errors.length,0);assert.equal(network.length,0);
    console.log("PASS offline Chromium multi-select, mixed selection refusal, four-bore preview, one apply/undo/redo, native STEP reimport");
  }finally{await browser.close();await s.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
