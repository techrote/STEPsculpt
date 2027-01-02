// SPDX-License-Identifier: AGPL-3.0-only
// node tests/export-body-browser.cjs <playwright-core dir> <fixture.step> <Chrome executable>
const assert=require("node:assert/strict"),path=require("node:path"),fs=require("node:fs/promises"),{pathToFileURL}=require("node:url");
const [dep,fixture,executablePath]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
 try {
  const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await ctx.newPage(),net=[],errors=[];
  page.on("request",r=>{if(/^https?:/.test(r.url()))net.push(r.url());});page.on("pageerror",e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
  const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:30000});
  const metric=()=>q("#metrics").textContent();
  assert.ok(await q("#export-body").isDisabled());
  await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
  const initial=await metric();assert.match(initial,/2 bodies/);assert.ok(await q("#export-body").isDisabled());
  const opts=await q("#body-filter option").evaluateAll(o=>o.map(e=>[e.value,e.textContent]));
  const key=opts.find(([k,s])=>s.includes("1,458.63"))[0];
  await q("#body-filter").selectOption(key);assert.ok(await q("#export-body").isEnabled());
  const rim=await q("#edge-list option").evaluateAll(o=>o.find(e=>e.textContent.includes("bore \u00d86.00"))?.value);
  assert.ok(rim);
  await q("#edge-list").selectOption(rim);await q("#size").fill("0.2");
  await q("#preview").click();await wait("Preview only");
  assert.ok(await q("#export-body").isDisabled());await q("#preview").click();await wait("Preview dismissed");
  assert.ok(await q("#export-body").isEnabled());
  await q("#section-offset").fill("2");await q("#section-run").click();await page.waitForFunction(()=>!document.querySelector("#section-exit").disabled);
  assert.ok(await q("#export-body").isDisabled());await q("#section-exit").click();assert.ok(await q("#export-body").isEnabled());
  const [one]=await Promise.all([page.waitForEvent("download"),q("#export-body").click()]);
  await wait("Full STEP remains unchanged");assert.equal(await metric(),initial);assert.ok(await q("#undo").isDisabled());assert.match(one.suggestedFilename(),/-body-\d+\.step$/);
  const [all]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);
  await wait("Exported the edited STEP solid");
  await q("#file").setInputFiles({name:one.suggestedFilename(),mimeType:"application/step",buffer:await fs.readFile(await one.path())});await wait("STEP solid ready");
  assert.match(await q("#body-facts").textContent(),/1 solid body/);
  assert.match(await q("#body-filter option").nth(1).textContent(),/1,458.63/);
  await q("#file").setInputFiles({name:all.suggestedFilename(),mimeType:"application/step",buffer:await fs.readFile(await all.path())});await wait("STEP solid ready");assert.match(await metric(),/2 bodies/);
  assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
  console.log("Offline scoped STEP: guarded preview/section, scoped download and reimport, unchanged all-body export, no network or page errors.");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
