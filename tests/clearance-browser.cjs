// SPDX-License-Identifier: AGPL-3.0-only
// node tests/clearance-browser.cjs path/to/playwright-core path/to/chromium
// Native fixture generated locally, no server or external requests.
const assert=require("node:assert/strict");
const fs=require("node:fs/promises");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
const [dep,executablePath]=process.argv.slice(2);
const {chromium}=require(path.resolve(dep));
(async()=>{
  const {createStepSession}=await import("../src/session.js");
  const {makeBox,makeCompound}=await import("replicad");
  const session=await createStepSession(await fs.readFile(require.resolve("replicad-opencascadejs/wasm")));
  let fixture,topLabels,sideLabel,scope;
  try{
    const a=makeBox([0,0,0],[4,4,4]),b=makeBox([7,0,0],[11,4,4]),compound=makeCompound([a,b]);
    const blob=await compound.blobSTEP();a.delete();b.delete();compound.delete();fixture=Buffer.from(await blob.arrayBuffer());
    const m=(await session.execute("open",{file:await blob.arrayBuffer()})).model;
    const tops=m.faces.filter(f=>f.normal?.[2]>.99);
    topLabels=tops.map(f=>"Face "+f.key+" · ");scope=String(tops[0].bodyKeys[0]);
    const side=m.faces.find(f=>f.bodyKeys[0]===tops[0].bodyKeys[0]&&Math.abs(f.normal?.[0])>.99);
    sideLabel="Face "+side.key+" · ";
  }finally{await session.dispose();}
  const browser=await chromium.launch({executablePath,headless:true,args:["--enable-unsafe-swiftshader","--use-angle=swiftshader","--disable-background-networking"]});
  try{
    const context=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await context.newPage();
    const network=[],errors=[];page.on("request",r=>{if(/^https?:/.test(r.url()))network.push(r.url())});page.on("pageerror",e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,"../dist/stepsculpt.html")).href);
    const q=s=>page.locator(s),wait=t=>page.waitForFunction(t=>document.querySelector("#status").textContent.includes(t),t,{timeout:20000});
    const metric=()=>q("#metrics").textContent();
    const select=async labels=>{const ids=await q("#edge-list option").evaluateAll((o,labels)=>labels.map(l=>o.find(e=>e.textContent.startsWith(l))?.value),labels);assert(ids.every(Boolean));await q("#edge-list").selectOption(ids);};
    const clear=async()=>{assert(await q("#clearance-label").isHidden());assert.equal(await q("#clearance-facts").textContent(),"");};
    await q("#file").setInputFiles({name:"finite-gap.step",mimeType:"application/step",buffer:fixture});await wait("STEP solid ready");
    const initial=await metric();assert.match(initial,/128 mm³ · 2 bodies/);await q("#select-face").click();await select(topLabels);
    assert.match(await q("#selection-facts").textContent(),/Supporting plane separation: 0 mm/);
    await q("#clearance").click();await wait("Native clearance measured");assert.match(await q("#clearance-facts").textContent(),/Trimmed minimum: 3 mm/);
    assert.equal(await q("#clearance-label").textContent(),"3 mm");assert(await q("#clearance-label").isVisible());assert.equal(await metric(),initial);
    assert(await q("#undo").isDisabled());assert(await q("#redo").isDisabled());
    await page.screenshot({path:"clearance-native-witness.png"});
    await q("#body-filter").selectOption(scope);await clear();
    await select([topLabels[0],sideLabel]);await q("#clearance").click();await wait("Native clearance measured");
    assert.match(await q("#clearance-facts").textContent(),/Trimmed minimum: 0 mm.*not penetration depth/);
    assert.equal(await q("#clearance-label").textContent(),"0 mm · no positive gap");
    await q("#patch-boundary").click();await wait("Selected 6 patch perimeter");await clear();
    assert.equal(await q("#count").textContent(),"6 selected");
    await q("#select-face").click();await q("#all").click();assert(await q("#patch-boundary").isDisabled(),"closed solid exposes no perimeter");
    await q("#body-filter").selectOption("");await select(topLabels);await q("#clearance").click();await wait("Native clearance measured");
    await q("details").last().locator("summary").click();await q("#detail").selectOption(".01");await wait("Display detail updated");await clear();
    assert.equal(await q("#count").textContent(),"2 selected");assert.equal(await metric(),initial);
    await q("#clearance").click();await wait("Native clearance measured");await q("#clear").click();await clear();
    await q("#demo").click();await wait("Demo solid ready");await clear();
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
    console.log("PASS: exact standalone native trimmed 3 mm and contact witness, scoped patch perimeter, remesh/selection/model invalidation, untouched geometry/history, offline.");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
