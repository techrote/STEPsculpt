// SPDX-License-Identifier: AGPL-3.0-only
// node tests/body-overlap-browser.cjs <playwright-core> <chrome> <fixture.step>
const assert=require("node:assert/strict"),path=require("node:path"),{pathToFileURL}=require("node:url");
const [dep,executablePath,fixture]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
 try{
  const ctx=await browser.newContext({offline:true,viewport:{width:1280,height:950}}),page=await ctx.newPage(),net=[],errors=[];
  page.on("request",r=>{if(/^https?:/.test(r.url()))net.push(r.url());});page.on("pageerror",e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
  const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:30000});
  await page.getByText("Body interference",{exact:true}).click();
  assert.ok(await q("#overlap-run").isDisabled());
  await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
  const initial=await q("#metrics").textContent();assert.match(initial,/5 bodies/);
  const opts=await q("#overlap-a option").evaluateAll(o=>o.map(e=>[e.value,e.textContent]));
  const k=v=>opts.find(([,s])=>s.includes("("+v.toFixed(3)+" mm3)"))[0];
  await q("#overlap-a").selectOption(k(480));await q("#overlap-b").selectOption(k(480));
  assert.ok(await q("#overlap-run").isDisabled());
  await q("#overlap-b").selectOption(k(120));await q("#overlap-run").click();await wait("Native overlap check complete");
  assert.match(await q("#overlap-facts").textContent(),/60 mm3 shared material in 1 solid region/);
  await q("#overlap-b").selectOption(k(16));assert.equal(await q("#overlap-facts").textContent(),"");
  await q("#overlap-run").click();await wait("Native overlap check complete");
  assert.match(await q("#overlap-facts").textContent(),/No positive common volume; touching or separated/);
  await q("#section-offset").fill("2");await q("#section-run").click();await page.waitForFunction(()=>!document.querySelector("#section-exit").disabled);
  assert.ok(await q("#overlap-run").isDisabled());assert.ok(await q("#overlap-facts").isHidden());await q("#section-exit").click();
  assert.ok(await q("#overlap-run").isEnabled());
  assert.equal(await q("#metrics").textContent(),initial);assert.ok(await q("#undo").isDisabled());
  await page.getByText("Display and export",{exact:true}).click(); await q("#detail").selectOption(".15");await wait("Display detail updated");
  assert.equal(await q("#overlap-a").inputValue(),"");assert.equal(await q("#overlap-b").inputValue(),"");assert.equal(await q("#overlap-facts").textContent(),"");
  assert.ok(await q("#overlap-run").isDisabled());assert.ok(await q("#undo").isDisabled());
  await q("#demo").click();await wait("Demo solid ready");assert.ok(await q("#overlap-a").isDisabled());
  assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
  console.log("PASS offline Chromium",browser.version(),"native positive/zero volume, pair guards, section disable and revision reset; unchanged metrics/history and zero network/page errors.");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

