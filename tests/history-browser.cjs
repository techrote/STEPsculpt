// SPDX-License-Identifier: AGPL-3.0-only
// node tests/history-browser.cjs <playwright-core dir> <Chrome executable> <fixture.step>
// Create the fixture with STEP_HISTORY_FILE while running tests/history.mjs.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,executablePath,fixture]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
  const {createStepSession}=await import("../src/session.js");
  const s=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const stock=(await s.execute("open",{file:new Uint8Array(await fs.readFile(fixture))})).model,rims=stock.edges.filter(e=>e.bore&&e.center[2]>5);
    assert.equal(rims.length,2);
    const first=(await s.execute("edit",{revision:stock.revision,mode:"counterseat",edges:rims.map(r=>r.key),size:8.2,depth:.4,angle:90})).model;
    const top=first.faces.find(f=>f.recess&&f.normal[2]>.99&&Math.abs(f.planeOrigin[2]-9)<1e-5);
    const second=(await s.execute("edit",{revision:first.revision,mode:"recess",target:"face",edges:[top.key],size:2,depth:1})).model;
    const page=await (await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:950}})).newPage();
    const network=[],errors=[];page.on("pageerror",err=>errors.push(err.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const q=x=>page.locator(x),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000}),metric=()=>q("#metrics").textContent();
    await q("#file").setInputFiles(fixture);await wait("STEP solid ready");const before=await metric();
    await q("#counterseat").click();await q("#size").fill("8.2");await q("#bore-depth").fill("0.4");await q("#bore-angle").fill("90");await q("#edge-list").selectOption(rims.map(e=>String(e.key)));
    await q("#preview").click();await wait("Preview only. 2 bore openings.");
    await q("#history-panel summary").click();assert.equal(await q("#history-step option").count(),1);
    await q("#preview").click();await wait("Preview dismissed");
    await q("#apply").click();await wait("Counterseat applied. 2 bore openings.");const a=await metric();
    assert.notEqual(a,before);assert.match(await q("#history-facts").textContent(),/Diameter: 8\.2 mm.*Total depth 2\.5 mm \(straight recess 0\.4 mm\)/);
    await q("#select-face").click();await q("#edge-list").selectOption(String(top.key));await q("#size").fill("2");await q("#bore-depth").fill("1");await q("#apply").click();await wait("Recess applied.");const b=await metric();assert.notEqual(b,a);
    assert.match(await q("#history-position").textContent(),/Current #2.*2 undo/);
    await q("#history-step").selectOption("1");assert.match(await q("#history-facts").textContent(),/counterseat.*2 edges/);assert.equal(await metric(),b);
    if(process.env.STEP_HISTORY_SHOT)await page.screenshot({path:process.env.STEP_HISTORY_SHOT});
    await q("#history-restore").click();await wait("Native checkpoint restored.");assert.equal(await metric(),a);assert.match(await q("#history-position").textContent(),/Current #1.*1 undo \/ 1 redo/);
    await q("#history-step").selectOption("0");await q("#history-restore").click();await wait("Native checkpoint restored.");assert.equal(await metric(),before);
    assert.match(await q("#history-step option[value='2']").textContent(),/redo/);
    await q("#history-step").selectOption("2");await q("#history-restore").click();await wait("Native checkpoint restored.");assert.equal(await metric(),b);
    const [download]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);
    const re=(await s.execute("open",{file:new Uint8Array(await fs.readFile(await download.path()))})).model;
    assert(Math.abs(re.volume-second.volume)<1e-5);assert.equal(re.bodies.length,2);
    await q("#undo").click();await wait("Previous solid restored.");assert.equal(await metric(),a);
    await q("#redo").click();await wait("Edit restored.");assert.equal(await metric(),b);
    await q("#demo").click();await wait("Demo solid ready");assert.equal(await q("#history-step option").count(),1);assert.equal(await q("#history-position").textContent(),"Current #0 · 0 undo / 0 redo");
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
    console.log("PASS offline Chromium native two-step history: preview isolation, parameter inspection, backward and forward direct restore, STEP reimport, undo/redo, fresh document reset, zero HTTP/page errors.");
  }finally{await browser.close();await s.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});

