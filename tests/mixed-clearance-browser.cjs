// SPDX-License-Identifier: AGPL-3.0-only
// node tests/mixed-clearance-browser.cjs <playwright-core directory> <Chrome executable> <fixture.step>
// Generate synthetic fixture with STEP_MIXED_FILE in tests/mixed-clearance.mjs.
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,executablePath,fixture]=process.argv.slice(2);
const {chromium}=require(path.resolve(dep));
(async()=>{
  const {createStepSession}=await import("../src/session.js");
  const s=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const bytes=await fs.readFile(fixture),m=(await s.execute("open",{file:new Uint8Array(bytes)})).model;
    const v=m.vertices.find(v=>v.point.join(",")==="4,0,0");
    const f=m.faces.find(f=>f.normal?.[0]<-.99&&Math.abs(f.planeOrigin?.[0]-7)<1e-6);
    const e=m.edges.find(e=>e.tips?.length===2&&e.tips.every(t=>t.point[0]===4&&t.point[2]===4));
    const page=await (await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}})).newPage();
    const network=[],errors=[];page.on("pageerror",err=>errors.push(err.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const q=x=>page.locator(x),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000});
    const metric=()=>q("#metrics").textContent();
    await q("#file").setInputFiles(fixture);await wait("STEP solid ready");const before=await metric();
    await q("#select-vertex").click();await q("#edge-list").selectOption(String(v.key));
    await q("#clearance-pin").click();assert.match(await q("#clearance-reference").textContent(),/First: vertex/);
    assert(await q("#clearance").isDisabled(),"pinned identical point must refuse");
    await q("#select-face").click();assert.match(await q("#clearance-reference").textContent(),/First: vertex/);
    await q("#edge-list").selectOption(String(f.key));assert(await q("#clearance").isEnabled());
    await q("#clearance").click();await wait("Native clearance measured");
    assert.match(await q("#clearance-facts").textContent(),/Trimmed minimum: 3\.7416574 mm/);
    assert(await q("#clearance-label").isVisible());assert.equal(await metric(),before);assert(await q("#undo").isDisabled());
    await q("#select-edge").click();await q("#edge-list").selectOption(String(e.key));
    await q("#clearance").click();await wait("Native clearance measured");assert.match(await q("#clearance-facts").textContent(),/Trimmed minimum: 4 mm/);
    await q("#clearance-unpin").click();assert(await q("#clearance").isDisabled());assert.equal(await q("#clearance-facts").textContent(),"");
    await q("#clearance-pin").click();await q("#select-face").click();await q("#edge-list").selectOption(String(f.key));
    await q("#clearance").click();await wait("Native clearance measured");assert.match(await q("#clearance-facts").textContent(),/Trimmed minimum: 3 mm/);
    await q("#body-filter").selectOption(String(v.bodyKeys[0]));assert(await q("#clearance-unpin").isDisabled());
    assert.match(await q("#clearance-reference").textContent(),/Select two of one kind/);
    await q("#body-filter").selectOption("");await q("#select-vertex").click();await q("#edge-list").selectOption(String(v.key));await q("#clearance-pin").click();
    await q("#demo").click();await wait("Demo solid ready");assert(await q("#clearance-unpin").isDisabled());assert.equal(await q("#clearance-facts").textContent(),"");
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
    console.log("PASS offline native mixed clearance: pin vertex, face 3.7416574 mm, edge 4 mm, re-pin edge-face 3 mm, scope/model invalidate pin, unchanged volume/history, no requests or page errors.");
  }finally{await browser.close();await s.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1});
