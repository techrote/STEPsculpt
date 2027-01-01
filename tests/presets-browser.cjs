// SPDX-License-Identifier: AGPL-3.0-only
// node tests/presets-browser.cjs <playwright-core> <chromium> <preset-fixture.stp>
const assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,executablePath,fixture]=process.argv.slice(2);
const {chromium}=require(path.resolve(dep));
(async()=>{
  const {createStepSession}=await import("../src/session.js");
  const s=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  const stock=(await s.execute("open",{file:new Uint8Array(await fs.readFile(fixture))})).model;
  const bore=stock.edges.find(e=>e.bore?.kind==="through"&&e.center[2]>5);
  const other=stock.edges.find(e=>e.bodyKeys[0]!==bore.bodyKeys[0]);
  assert(bore&&other);
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1280,height:950}});
    const page=await context.newPage(),errors=[],network=[];
    page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url());});
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const q=x=>page.locator(x),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:30000});
    await q("#file").setInputFiles(fixture);await wait("STEP solid ready");
    const metrics=await q("#metrics").textContent();
    await q("#preset-panel summary").click();
    await q("#counterseat").click();await q("#size").fill("8.2");await q("#bore-depth").fill("0.4");await q("#bore-angle").fill("90");
    await q("#preset-name").fill("M4 seat");await q("#preset-save").click();await wait("Preset saved");
    assert.equal(await q("#metrics").textContent(),metrics);assert(await q("#undo").isDisabled());
    const [presetDownload]=await Promise.all([page.waitForEvent("download"),q("#preset-export").click()]);
    const json=await fs.readFile(await presetDownload.path(),"utf8");
    assert.deepEqual(JSON.parse(json),{schema:"stepsculpt.finish",version:1,name:"M4 seat",mode:"counterseat",target:"edge",params:{size:8.2,angle:90,depth:.4}});
    await q("#preset-delete").click();assert(await q("#preset-stage").isDisabled());
    // Refuse malicious/unsupported extra reference fields without touching the bank.
    await q("#preset-file").setInputFiles({name:"invalid.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({...JSON.parse(json),bodyKey:1}))});
    await wait("Unsupported finish preset format");assert(await q("#preset-stage").isDisabled());
    await q("#preset-file").setInputFiles({name:"valid.json",mimeType:"application/json",buffer:Buffer.from(json)});
    await wait("Imported finish preset");
    // Bring a deliberately unrelated prior selected edge into the staging workflow.
    await q("#chamfer").click();await q("#size").fill("1.7");await q("#edge-list").selectOption(String(other.key));
    assert(!(await q("#apply").isDisabled()));
    await q("#preset-stage").click();await wait("Select fresh CAD geometry");
    assert.equal(await q("#counterseat").getAttribute("aria-pressed"),"true");assert.equal(await q("#size").inputValue(),"8.2");
    assert.equal(await q("#bore-depth").inputValue(),"0.4");assert.equal(await q("#bore-angle").inputValue(),"90");
    assert.equal(await q("#edge-list option:checked").count(),0);assert(await q("#apply").isDisabled());assert(await q("#preview").isDisabled());
    assert.equal(await q("#metrics").textContent(),metrics);assert(await q("#undo").isDisabled());
    await q("#body-filter").selectOption(String(bore.bodyKeys[0]));await q("#edge-list").selectOption(String(bore.key));
    await q("#preview").click();await wait("Preview only.");
    assert(await q("#preset-stage").isDisabled());assert(await q("#preset-save").isDisabled());
    assert((await q("#status").textContent()).includes("Depth: 2.500 mm"));
    if(process.env.PRESET_SCREENSHOT)await page.screenshot({path:process.env.PRESET_SCREENSHOT});
    await q("#preview").click();await wait("Preview dismissed");assert(await q("#undo").isDisabled());
    assert.equal(await q("#metrics").textContent(),metrics);
    await q("#apply").click();await wait("Counterseat applied.");
    const [stepDownload]=await Promise.all([page.waitForEvent("download"),q("#save").click()]);
    const result=(await s.execute("open",{file:new Uint8Array(await fs.readFile(await stepDownload.path()))})).model;
    const r=2,R=4.1,h=R-r,expected=Math.PI*(.4*(R*R-r*r)+h*((R*R+R*r+r*r)/3-r*r));
    assert(Math.abs(stock.volume-result.volume-expected)<1e-5);assert.equal(result.bodies.length,2);
    await q("#undo").click();await wait("Previous solid restored");assert.equal(await q("#metrics").textContent(),metrics);
    assert.equal(errors.length,0);assert.equal(network.length,0);
    console.log("PASS offline browser preset save, JSON export/import/refusal, fresh selection required, native counterseat preview/cancel/commit, independent STEP reimport and undo; zero HTTP/page errors");
  }finally{await browser.close();await s.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1;});
