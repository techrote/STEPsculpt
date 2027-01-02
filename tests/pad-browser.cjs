// SPDX-License-Identifier: AGPL-3.0-only
// Actual offline source-built page, headless software renderer only.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{pathToFileURL}=require('node:url');
const [dep,fixture,executablePath]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking']});
 try{
  const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1250,height:900}}),page=await ctx.newPage(),errors=[],net=[];
  page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,'../dist/stepsculpt.html')).href);
  const q=x=>page.locator(x),wait=x=>page.waitForFunction(x=>document.querySelector('#status').textContent.includes(x),x,{timeout:25000}),metric=()=>q('#metrics').textContent();
  await q('#file').setInputFiles(fixture);await wait('STEP solid ready');const initial=await metric();assert.match(initial,/2 bodies/);
  await q('#select-face').click();await q('#pad').click();
  assert.equal(await q('#size-label').textContent(),'Retained border (mm)');assert.equal(await q('#bore-depth-label').textContent(),'Height (mm)');assert.ok(await q('#apply').isDisabled());
  const opts=await q('#edge-list option').evaluateAll(o=>o.map(e=>[e.value,e.textContent]));
  const faces=opts.filter(([k,s])=>s.includes('660.00')&&s.includes('rectangular recess'));assert.equal(faces.length,2);
  await q('#edge-list').selectOption(faces[0][0]);if((await q('#selection-facts').textContent()).includes('Normal: 0, 0, -1'))await q('#edge-list').selectOption(faces[1][0]);
  assert.match(await q('#selection-facts').textContent(),/Normal: 0, 0, 1/);assert.ok(await q('#apply').isEnabled());
  await q('#size').fill('11');await q('#bore-depth').fill('3');await q('#preview').click();await wait('positive pad');assert.equal(await metric(),initial);assert.ok(await q('#undo').isDisabled());
  await q('#size').fill('2');await q('#preview').click();await wait('Height: 3.000 mm');assert.match(await q('#status').textContent(),/\+1404\.0000 mm\u00b3/);assert.equal(await metric(),initial);assert.ok(await q('#undo').isDisabled());
  await q('#preview').click();await wait('Preview dismissed');await q('#apply').click();await wait('Pad applied');const result=await metric();assert.notEqual(result,initial);assert.match(result,/2 bodies/);
  const [download]=await Promise.all([page.waitForEvent('download'),q('#save').click()]);const bytes=await fs.readFile(await download.path());assert.match(bytes.toString(),/PLANE/);
  await q('#undo').click();await wait('Previous solid restored');assert.equal(await metric(),initial);await q('#redo').click();await wait('Edit restored');assert.equal(await metric(),result);
  await q('#file').setInputFiles({name:'raised-pad.step',mimeType:'application/step',buffer:bytes});await wait('STEP solid ready');assert.equal(await metric(),result);
  await q('#select-edge').click();assert.ok(!(await q('#pad').isVisible()));assert.equal(await q('#chamfer').getAttribute('aria-pressed'),'true');
  assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
  console.log('PASS actual offline raised-pad UI eligibility, atomic refusal, height/volume preview, cancel, commit, undo/redo, STEP reimport; no network or page errors');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
