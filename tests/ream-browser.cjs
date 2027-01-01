// SPDX-License-Identifier: AGPL-3.0-only
// node tests/ream-browser.cjs <playwright-core directory> <Chromium executable> <fixture.stp>
// Create fixture with STEP_REAM_FILE set while running tests/ream.mjs.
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
  const rs=stock.edges.filter(e=>e.bore&&e.center[2]>5&&e.center[0]<40&&Math.abs(e.radius-2)<1e-6);
  assert.equal(rs.length,3);
  const wrong=stock.edges.find(e=>e.bore&&Math.abs(e.radius-1.5)<1e-6&&e.center[2]>5);
  const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}});
  const page=await context.newPage(),errors=[],network=[];
  page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
  await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
  const qs=x=>page.locator(x),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000}),metric=()=>qs("#metrics").textContent();
  await qs("#file").setInputFiles(fixture);await wait("STEP solid ready");const before=await metric();
  await qs("#ream").click();await qs("#size").fill("6");
  assert.equal(await qs("#size-label").textContent(),"Final bore diameter (mm)");
  assert(await qs("#bore-depth").isHidden());assert(await qs("#bore-angle").isHidden());
  await qs("#edge-list").selectOption([String(rs[0].key),String(wrong.key)]);assert(await qs("#apply").isDisabled());
  await qs("#edge-list").selectOption(rs.map(e=>String(e.key)));assert(await qs("#apply").isEnabled());
  await qs("#preview").click();await wait("Preview only. 3 bore openings.");
  assert.equal(await metric(),before);assert(await qs("#undo").isDisabled());
  if(process.env.STEP_REAM_SHOT)await page.screenshot({path:process.env.STEP_REAM_SHOT});
  await qs("#apply").click();await wait("Ream applied. 3 bore openings.");const result=await metric();assert.notEqual(result,before);
  await qs("#undo").click();await wait("Previous solid restored.");assert.equal(await metric(),before);
  await qs("#redo").click();await wait("Edit restored.");assert.equal(await metric(),result);
  const [download]=await Promise.all([page.waitForEvent("download"),qs("#save").click()]);
  const re=(await s.execute("open",{file:new Uint8Array(await fs.readFile(await download.path()))})).model;
  assert(Math.abs(stock.volume-re.volume-Math.PI*5*15)<1e-5);assert.equal(re.bodies.length,2);
  assert.equal(re.edges.filter(e=>e.bore&&Math.abs(e.radius-3)<1e-6).length,5);
  assert.equal(errors.length,0);assert.equal(network.length,0);
  console.log("PASS offline Chromium "+browser.version()+" through + blind mixed-depth enlargement, preview, history, native STEP round-trip");
 }finally{await browser.close();await s.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
