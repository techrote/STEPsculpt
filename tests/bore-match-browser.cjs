// SPDX-License-Identifier: AGPL-3.0-only
// node tests/bore-match-browser.cjs <playwright-core directory> <Chromium executable> <fixture.stp>
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,executablePath,fixture]=process.argv.slice(2);
const {chromium}=require(path.resolve(dep));
(async()=>{
  const {createStepSession}=await import("../src/session.js");
  const s=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const stock=(await s.execute("open",{file:new Uint8Array(await fs.readFile(fixture))})).model;
    const top=stock.edges.filter(e=>e.bore?.kind==="through"&&e.radius===2&&e.center[2]>5&&e.center[0]<40);
    const bottom=stock.edges.filter(e=>e.bore?.kind==="through"&&e.radius===2&&e.center[2]<1&&e.center[0]<40);
    const blind=stock.edges.filter(e=>e.bore?.kind==="blind"&&e.radius===2&&e.center[2]>5);
    const other=stock.edges.find(e=>e.bore&&e.center[0]>48&&e.center[2]>5);
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}});
    const page=await context.newPage(),errors=[],network=[];
    page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const q=x=>page.locator(x),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000});
    const list=q("#edge-list"),match=q("#matching-bores");
    const selected=()=>list.locator("option:checked").evaluateAll(os=>os.map(o=>+o.value).sort((a,b)=>a-b));
    await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
    const metric=await q("#metrics").textContent();
    assert(await match.isDisabled());
    await list.selectOption(String(other.key));assert(await match.isDisabled());
    await list.selectOption(String(blind[0].key));await match.click();assert.deepEqual(await selected(),blind.map(e=>e.key).sort((a,b)=>a-b));
    await list.selectOption(String(bottom[0].key));await match.click();assert.deepEqual(await selected(),bottom.map(e=>e.key).sort((a,b)=>a-b));
    await q("#body-filter").selectOption(String(top[0].bodyKeys[0]));assert(await match.isDisabled());
    await list.selectOption(String(top[0].key));await match.click();await wait("4 matching bore openings selected");
    assert.deepEqual(await selected(),top.map(e=>e.key).sort((a,b)=>a-b));assert.equal(await q("#metrics").textContent(),metric);assert(await q("#undo").isDisabled());
    await q("#counterbore").click();await q("#size").fill("8.2");await q("#bore-depth").fill("1");
    await q("#preview").click();await wait("Preview only. 4 bore openings.");assert(await match.isDisabled());
    await q("#preview").click();await wait("Preview dismissed");
    await q("#apply").click();await wait("Counterbore applied. 4 bore openings.");assert(await match.isDisabled());
    const [download]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);
    const result=(await s.execute("open",{file:new Uint8Array(await fs.readFile(await download.path()))})).model;
    assert(Math.abs(stock.volume-result.volume-4*Math.PI*(4.1**2-2**2))<1e-5);assert.equal(result.bodies.length,2);
    await q("#undo").click();await wait("Previous solid restored");assert.equal(await q("#metrics").textContent(),metric);
    assert.equal(errors.length,0);assert.equal(network.length,0);
    console.log("PASS offline browser same-face selection, scope, opposite/blind exclusion, preview, apply, native STEP reimport and undo");
  }finally{await browser.close();await s.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
