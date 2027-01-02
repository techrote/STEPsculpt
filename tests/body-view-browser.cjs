// SPDX-License-Identifier: AGPL-3.0-only
// node tests/body-view-browser.cjs <playwright-core> <fixture.step> <chromium>
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{pathToFileURL}=require("node:url");
const [dep,fixture,executablePath]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
 try{
  const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await ctx.newPage(),net=[],errors=[];
  page.on("request",r=>{if(/^https?:/.test(r.url()))net.push(r.url());});
  page.on("pageerror",e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
  const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t)&&!document.querySelector("#open").disabled,t,{timeout:60000});
  const metrics=()=>q("#metrics").textContent(),facts=()=>q("#body-facts").textContent();
  const download=async selector=>{const [d]=await Promise.all([page.waitForEvent("download"),q(selector).click()]);return fs.readFile(await d.path());};
  const checkIsolated=async()=>{assert.equal(await q("#body-isolate").getAttribute("aria-pressed"),"true");assert.match(await facts(),/only scoped body visible; full exports include all bodies/);};
  assert.ok(await q("#body-isolate").isDisabled());
  await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
  const stock=await metrics();assert.match(stock,/2 bodies/);
  const opts=await q("#body-filter option").evaluateAll(o=>o.map(e=>[e.value,e.textContent]));
  const keyA=opts.find(([k,s])=>s.includes("1,458.63"))[0],keyB=opts.find(([k,s])=>s.includes("314.16"))[0];
  const canvas=q("#view canvas");
  await q("#view-direction").selectOption("top");
  await q("#body-filter").selectOption(keyA);await q("#select-face").click();
  assert.match(await facts(),/all bodies remain visible/);
  await canvas.click();assert.equal(await q("#count").textContent(),"0 selected","upper body must occlude the scoped plate at the center");
  await canvas.screenshot({path:"body-view-occluded.png"});
  await q("#body-isolate").click();await checkIsolated();
  await canvas.click();assert.equal(await q("#count").textContent(),"1 selected");
  assert.match(await q("#selection-facts").textContent(),/CAD wires: 1 outer, 1 inner/);
  assert.match(await q("#selection-facts").textContent(),new RegExp("Bodies: "+keyA));
  await canvas.screenshot({path:"body-view-isolated.png"});
  assert.equal(await metrics(),stock);assert.ok(await q("#undo").isDisabled());
  await q("#body-filter").selectOption(keyB);await checkIsolated();
  await canvas.click();assert.equal(await q("#count").textContent(),"1 selected");
  assert.match(await q("#selection-facts").textContent(),new RegExp("Bodies: "+keyB));
  await q("#body-filter").selectOption(keyA);await checkIsolated();
  // Verify a committed native rim finish inside the currently scoped body.
  await q("#select-edge").click();
  const rim=await q("#edge-list option").evaluateAll(o=>o.find(e=>e.textContent.includes("bore Ø6.00"))?.value);
  assert.ok(rim);await q("#edge-list").selectOption(rim);
  await q("#size").fill(".2");await q("#preview").click();await wait("Preview only");
  assert.ok(await q("#body-isolate").isDisabled());assert.match(await facts(),/preview shows all bodies/);
  assert.equal(await metrics(),stock);await q("#preview").click();await wait("Preview dismissed");
  await checkIsolated();assert.equal(await q("#count").textContent(),"1 selected");
  // Remeshing changes display resolution, not native shape/identity.
  await q("details").last().locator("summary").click();await q("#detail").selectOption(".15");await wait("Display detail updated");
  await checkIsolated();assert.equal(await q("#body-filter").inputValue(),keyA);
  assert.equal(await q("#count").textContent(),"1 selected");
  // Full exports must never silently omit hidden bodies.
  await q("#stl-encoding").selectOption("binary");
  const hiddenMesh=await download("#stl");await wait("Exported a tessellated copy");
  assert.ok(hiddenMesh.readUInt32LE(80)>0);assert.equal(hiddenMesh.length,84+50*hiddenMesh.readUInt32LE(80));
  const scopedSTEP=await download("#export-body");await wait("Full STEP remains unchanged");
  const hiddenSTEP=await download("#save");await wait("Exported the edited STEP solid");
  await q("#body-isolate").click();assert.equal(await q("#body-isolate").getAttribute("aria-pressed"),"false");
  const fullMesh=await download("#stl");await wait("Exported a tessellated copy");
  assert.deepEqual(hiddenMesh,fullMesh,"full binary STL byte-identical regardless of isolation");
  await q("#body-isolate").click();await checkIsolated();
  // Native section includes all bodies and clears display isolation.
  await q("#section-offset").fill("2");await q("#section-run").click();await wait("Native section ready");
  assert.ok(await q("#body-isolate").isDisabled());assert.equal(await q("#body-isolate").getAttribute("aria-pressed"),"false");
  await q("#section-exit").click();assert.match(await facts(),/all bodies remain visible/);
  await q("#body-isolate").click();await checkIsolated();
  await q("#edge-list").selectOption(rim);await q("#apply").click();await wait("Chamfer applied");
  assert.notEqual(await metrics(),stock);assert.equal(await q("#body-filter").inputValue(),"");
  assert.equal(await q("#body-isolate").getAttribute("aria-pressed"),"false");
  await q("#undo").click();await wait("Previous solid restored");assert.equal(await metrics(),stock);
  await q("#file").setInputFiles({name:"scoped.step",mimeType:"application/step",buffer:scopedSTEP});await wait("STEP solid ready");
  assert.match(await metrics(),/1 body$/);
  await q("#file").setInputFiles({name:"full-isolated.step",mimeType:"application/step",buffer:hiddenSTEP});await wait("STEP solid ready");
  assert.equal(await metrics(),stock);assert.ok(await q("#body-isolate").isDisabled());
  assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
  console.log("PASS offline native-topology isolation, actual occluded/picked faces, scope switching, preview/cancel, remesh, byte-identical binary STL ("+hiddenMesh.readUInt32LE(80)+" triangles), scoped/full STEP reimport, global section, commit/undo and zero network/page errors.");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
