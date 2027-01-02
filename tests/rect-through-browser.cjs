// SPDX-License-Identifier: AGPL-3.0-only
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{pathToFileURL}=require('node:url');
const [dep,fixture,executablePath]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-gl=angle','--disable-background-networking']});
 try{
  const ctx=await browser.newContext({offline:true,acceptDownloads:true,viewport:{width:1300,height:930}}),page=await ctx.newPage(),errors=[],net=[];
  page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,'../dist/stepsculpt.html')).href);
  const q=x=>page.locator(x),wait=x=>page.waitForFunction(x=>document.querySelector('#status').textContent.includes(x),x,{timeout:25000}),metric=()=>q('#metrics').textContent();
  await q('#file').setInputFiles(fixture);await wait('STEP solid ready');const initial=await metric();assert.match(initial,/2 bodies/);
  await q('#select-face').click();await q('#rectthrough').click();
  assert.equal(await q('#size-label').textContent(),'Opening U width (mm)');assert.ok(await q('#pocket-height').isVisible());assert.ok(!(await q('#bore-depth').isVisible()));assert.ok(await q('#apply').isDisabled());
  const opts=await q('#edge-list option').evaluateAll(o=>o.map(e=>[e.value,e.textContent]));
  const faces=opts.filter(([k,s])=>s.includes('660.00')&&s.includes('rectangular recess'));assert.equal(faces.length,2);
  const selectTop=async()=>{await q('#edge-list').selectOption(faces[0][0]);if((await q('#selection-facts').textContent()).includes('Normal: 0, 0, -1'))await q('#edge-list').selectOption(faces[1][0]);assert.match(await q('#selection-facts').textContent(),/Normal: 0, 0, 1/);};
  await selectTop();assert.match(await q('#pocket-frame').textContent(),/30\.000 x 22\.000 mm; center \(15\.000, 11\.000, 8\.000\); U \(1\.000, 0\.000, 0\.000\); V \(0\.000, 1\.000, 0\.000\)/);
  await q('#size').fill('8');await q('#pocket-height').fill('6');await q('#pocket-u').fill('11');await q('#pocket-v').fill('-3');
  await q('#preview').click();await wait('positive face border');assert.equal(await metric(),initial);assert.ok(await q('#undo').isDisabled());
  await q('#pocket-u').fill('5');
  await q('#preset-panel summary').click();await q('#preset-name').fill('Offset seat');await q('#preset-save').click();await wait('Preset saved');
  const [preset]=await Promise.all([page.waitForEvent('download'),q('#preset-export').click()]);
  assert.deepEqual(JSON.parse(await fs.readFile(await preset.path(),'utf8')).params,{size:8,pocketHeight:6,offsetU:5,offsetV:-3});
  await q('#pocket-u').fill('0');await q('#preset-stage').click();await wait('Select fresh CAD geometry');assert.ok(await q('#apply').isDisabled());assert.equal(await q('#pocket-u').inputValue(),'5');assert.equal(await q('#pocket-v').inputValue(),'-3');
  await selectTop();await q('#preview').click();await wait('Thickness: 8.000 mm');assert.match(await q('#status').textContent(),/-384\.0000 mm\u00b3/);assert.equal(await metric(),initial);assert.ok(await q('#undo').isDisabled());
  await q('#preview').click();await wait('Preview dismissed');await q('#apply').click();await wait('Placed rectangle opening applied');const result=await metric();assert.notEqual(result,initial);assert.match(result,/2 bodies/);
  await q('#history-panel summary').click();assert.match(await q('#history-facts').textContent(),/V length 6 mm; center offsets U 5, V -3 mm/);
  const [download]=await Promise.all([page.waitForEvent('download'),q('#save').click()]);const bytes=await fs.readFile(await download.path());
  await q('#undo').click();await wait('Previous solid restored');assert.equal(await metric(),initial);await q('#redo').click();await wait('Edit restored');assert.equal(await metric(),result);
  await q('#file').setInputFiles({name:'placed-through.step',mimeType:'application/step',buffer:bytes});await wait('STEP solid ready');assert.equal(await metric(),result);
  await q('#select-edge').click();assert.ok(!(await q('#rectthrough').isVisible()));assert.ok(!(await q('#pocket-u').isVisible()));assert.equal(await q('#chamfer').getAttribute('aria-pressed'),'true');
  const {createStepSession}=await import('../src/session.js'),s=await createStepSession(await fs.readFile(require.resolve('replicad-opencascadejs/wasm')));
  try{const m=(await s.execute('open',{file:new Uint8Array(bytes)})).model;assert.equal(m.bodies.length,2);const lip=z=>m.faces.find(f=>f.normal&&Math.abs(f.normal[2])>.99&&f.wires?.some(w=>!w.outer&&w.complete&&w.edges.length===4&&w.edges.every(k=>m.edges.find(e=>e.key===k).tips.every(t=>Math.abs(t.point[2]-z)<1e-6))));
   assert.ok(lip(8));assert.ok(lip(0));assert.equal((await s.execute('thickness',{revision:m.revision,origin:[20,8,8],direction:[0,0,-1]})).parts.flatMap(p=>p.intervals).length,0);}finally{await s.dispose();}
  assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
  console.log('PASS actual offline placed rectangular through opening UI: native face frame, signed offsets, border refusal, preset staging, accurate volume preview, cancel/commit, history, undo/redo, STEP exported opposed rims and open material probe reimport, no network/page errors');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
