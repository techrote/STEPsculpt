// SPDX-License-Identifier: AGPL-3.0-only
// node tests/deepen-browser.cjs <playwright-core> <chromium> <deepen-fixture.stp>
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,executablePath,fixture]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
 const {createStepSession}=await import("../src/session.js");
 const s=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
 const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
 try{
  const stock=(await s.execute("open",{file:new Uint8Array(await fs.readFile(fixture))})).model;
  const tops=stock.edges.filter(e=>e.bore&&e.center[2]>8.5&&e.center[0]<50);
  const rims=tops.filter(e=>e.bore.kind==="blind"&&Math.abs(e.radius-2)<1e-6),through=tops.find(e=>e.bore.kind==="through");
  assert.equal(rims.length,2);assert(through);
  const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1280,height:950}});
  const page=await context.newPage(),errors=[],network=[];
  page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
  await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
  const q=x=>page.locator(x),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:30000}),metric=()=>q("#metrics").textContent();
  await q("#file").setInputFiles(fixture);await wait("STEP solid ready");const before=await metric();
  await q("#deepen").click();assert.equal(await q("#size-label").textContent(),"Final blind depth (mm)");
  assert(await q("#bore-depth").isHidden());assert(await q("#bore-angle").isHidden());
  await q("#body-filter").selectOption(String(rims[0].bodyKeys[0]));await q("#edge-list").selectOption(String(through.key));assert(await q("#apply").isDisabled());
  await q("#edge-list").selectOption(String(rims[0].key));await q("#matching-bores").click();await wait("2 matching bore openings selected");
  assert.equal(await q("#edge-list option:checked").count(),2);
  await q("#size").fill("9");await q("#preview").click();await page.waitForFunction(()=>/blind floor could not be verified|unselected body|intersects another void|body connectivity/.test(document.querySelector("#status").textContent),null,{timeout:30000});assert.equal(await metric(),before);assert(await q("#undo").isDisabled());
  await q("#size").fill("6.5");await q("#preview").click();await wait("Preview only. 2 bore openings.");
  assert((await q("#status").textContent()).includes("Depth: 6.500 mm"));assert.equal(await metric(),before);assert(await q("#undo").isDisabled());
  if(process.env.STEP_DEEPEN_SHOT)await page.screenshot({path:process.env.STEP_DEEPEN_SHOT});
  await q("#preview").click();await wait("Preview dismissed");await q("#apply").click();await wait("Deepen applied. 2 bore openings.");
  const result=await metric();assert.notEqual(result,before);
  await q("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),before);
  await q("#redo").click();await wait("Edit restored");assert.equal(await metric(),result);
  const [download]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);
  const re=(await s.execute("open",{file:new Uint8Array(await fs.readFile(await download.path()))})).model;
  assert(Math.abs(stock.volume-re.volume-Math.PI*4*5)<1e-5);assert.equal(re.bodies.length,2);
  for(const e of rims){const lip=re.edges.find(f=>f.bore&&Math.hypot(...f.center.map((v,i)=>v-e.center[i]))<1e-6);assert(lip);assert.equal(lip.bore.kind,"blind");assert(Math.abs(lip.bore.depth-6.5)<1e-6);assert.equal(lip.bore.diameter,4);}
  assert.equal(errors.length,0);assert.equal(network.length,0);
  console.log("PASS actual offline Chromium "+browser.version()+" mixed-original-depth blind pattern, through disabled, breakthrough rejected, native preview/commit/undo/redo and STEP roundtrip");
 }finally{await browser.close();await s.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
