// SPDX-License-Identifier: AGPL-3.0-only
// node tests/center-drill-browser.cjs <playwright-core dir> <fixture.step> <Chrome executable>
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{pathToFileURL}=require("node:url");
const [dep,fixture,executablePath]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
 try{
  const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await ctx.newPage(),net=[],errors=[];
  page.on("request",r=>{if(/^https?:/.test(r.url()))net.push(r.url());});page.on("pageerror",e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
  const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000}),metric=()=>q("#metrics").textContent();
  await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
  const initial=await metric();assert.match(initial,/2 bodies/);
  await q("#select-face").click();
  await q("#drill").click();assert.equal(await q("#drill").getAttribute("aria-pressed"),"true");assert.equal(await q("#size-label").textContent(),"Bore diameter (mm)");assert.ok(await q("#bore-depth").isVisible());assert.ok(await q("#apply").isDisabled());
  const options=await q("#edge-list option").evaluateAll(o=>o.map(e=>[e.value,e.textContent]));
  const ineligible=options.find(([k,s])=>s.includes("CYLINDER"));assert.ok(ineligible);
  await q("#edge-list").selectOption(ineligible[0]);assert.ok(await q("#apply").isDisabled());
  const eligible=options.filter(([k,s])=>s.includes("660.00 mm²")&&s.includes("rectangular recess"));assert.equal(eligible.length,2);
  await q("#edge-list").selectOption(eligible[0][0]);if((await q("#selection-facts").textContent()).includes("Normal: 0, 0, -1"))await q("#edge-list").selectOption(eligible[1][0]);assert.match(await q("#selection-facts").textContent(),/Normal: 0, 0, 1/);assert.ok(await q("#apply").isEnabled());
  await q("#size").fill("4");await q("#bore-depth").fill("8");await q("#preview").click();await wait("blind bore could not be verified");assert.equal(await metric(),initial);assert.ok(await q("#undo").isDisabled());
  await q("#bore-depth").fill("3");await q("#preview").click();await wait("Depth: 3.000 mm");assert.match(await q("#status").textContent(),/-37.6991 mm³/);assert.equal(await metric(),initial);assert.ok(await q("#undo").isDisabled());
  await page.screenshot({path:"center-drill-preview.png"});
  await q("#preview").click();await wait("Preview dismissed");assert.equal(await metric(),initial);
  await q("#apply").click();await wait("Drill applied");const finished=await metric();assert.notEqual(finished,initial);assert.match(finished,/2 bodies/);
  const [download]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);const bytes=await fs.readFile(await download.path());assert.match(bytes.toString(),/CYLINDRICAL_SURFACE/);
  await q("#undo").click();await wait("Previous solid restored");assert.equal(await metric(),initial);assert.ok(await q("#undo").isDisabled());
  await q("#redo").click();await wait("Edit restored");assert.equal(await metric(),finished);
  await q("#file").setInputFiles({name:"center-drill.step",mimeType:"application/step",buffer:bytes});await wait("STEP solid ready");assert.equal(await metric(),finished);
  await q("#select-edge").click();assert.equal(await q("#chamfer").getAttribute("aria-pressed"),"true");assert.equal(await q("#drill").isVisible(),false);
  assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
  console.log("PASS actual offline centered drill face eligibility, breakthrough refusal, preview/cancel, apply, atomic undo/redo, exact STEP reimport, edge return");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
