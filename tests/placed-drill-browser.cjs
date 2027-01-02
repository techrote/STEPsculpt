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
  await q('#select-face').click();await q('#placeddrill').click();
  assert.equal(await q('#size-label').textContent(),'Bore diameter (mm)');assert.ok(!(await q('#pocket-height').isVisible()));assert.ok(await q('#bore-depth').isVisible());assert.ok(await q('#apply').isDisabled());
  const opts=await q('#edge-list option').evaluateAll(o=>o.map(e=>[e.value,e.textContent]));
  const faces=opts.filter(([k,s])=>s.includes('660.00')&&s.includes('rectangular recess'));assert.equal(faces.length,2);
  const selectTop=async()=>{await q('#edge-list').selectOption(faces[0][0]);if((await q('#selection-facts').textContent()).includes('Normal: 0, 0, -1'))await q('#edge-list').selectOption(faces[1][0]);assert.match(await q('#selection-facts').textContent(),/Normal: 0, 0, 1/);};
  await selectTop();assert.match(await q('#pocket-frame').textContent(),/30\.000 x 22\.000 mm; center \(15\.000, 11\.000, 8\.000\); U \(1\.000, 0\.000, 0\.000\); V \(0\.000, 1\.000, 0\.000\)/);
  await q('#size').fill('6');await q('#bore-depth').fill('2.5');await q('#pocket-u').fill('12');await q('#pocket-v').fill('-3');
  await q('#preview').click();await wait('positive face border');assert.equal(await metric(),initial);assert.ok(await q('#undo').isDisabled());
  await q('#pocket-u').fill('5');await q('#bore-depth').fill('8');await q('#preview').click();await wait('native floor margin');assert.equal(await metric(),initial);assert.ok(await q('#undo').isDisabled());await q('#bore-depth').fill('2.5');
  await q('#preset-panel summary').click();await q('#preset-name').fill('Offset seat');await q('#preset-save').click();await wait('Preset saved');
  const [preset]=await Promise.all([page.waitForEvent('download'),q('#preset-export').click()]);
  assert.deepEqual(JSON.parse(await fs.readFile(await preset.path(),'utf8')).params,{size:6,depth:2.5,offsetU:5,offsetV:-3});
  await q('#pocket-u').fill('0');await q('#preset-stage').click();await wait('Select fresh CAD geometry');assert.ok(await q('#apply').isDisabled());assert.equal(await q('#pocket-u').inputValue(),'5');assert.equal(await q('#pocket-v').inputValue(),'-3');assert.equal(await q('#bore-depth').inputValue(),'2.5');
  await selectTop();await q('#preview').click();await wait('Depth: 2.500 mm');assert.match(await q('#status').textContent(),/-70\.6858 mm\u00b3/);assert.equal(await metric(),initial);assert.ok(await q('#undo').isDisabled());
  await q('#preview').click();await wait('Preview dismissed');await q('#apply').click();await wait('Placed circular pocket applied');const result=await metric();assert.notEqual(result,initial);assert.match(result,/2 bodies/);
  await q('#history-panel summary').click();assert.match(await q('#history-facts').textContent(),/center offsets U 5, V -3 mm/);
  const [download]=await Promise.all([page.waitForEvent('download'),q('#save').click()]);const bytes=await fs.readFile(await download.path());
  await q('#undo').click();await wait('Previous solid restored');assert.equal(await metric(),initial);await q('#redo').click();await wait('Edit restored');assert.equal(await metric(),result);
  await q('#file').setInputFiles({name:'placed-pocket.step',mimeType:'application/step',buffer:bytes});await wait('STEP solid ready');assert.equal(await metric(),result);
  await q('#select-edge').click();assert.ok(!(await q('#placeddrill').isVisible()));assert.ok(!(await q('#pocket-u').isVisible()));assert.equal(await q('#chamfer').getAttribute('aria-pressed'),'true');
  const {createStepSession}=await import('../src/session.js'),s=await createStepSession(await fs.readFile(require.resolve('replicad-opencascadejs/wasm')));
  try{const m=(await s.execute('open',{file:new Uint8Array(bytes)})).model;assert.equal(m.bodies.length,2);const lip=m.edges.find(e=>e.bore?.kind==='blind'&&Math.abs(e.bore.depth-2.5)<1e-6&&Math.abs(e.radius-3)<1e-6&&e.center.every((x,i)=>Math.abs(x-[20,8,8][i])<1e-6));
   const floor=m.faces.find(g=>g.circularRecess&&Math.abs(g.circularRecess.radius-3)<1e-6&&g.circularRecess.center.every((x,i)=>Math.abs(x-[20,8,5.5][i])<1e-6));assert.ok(lip);assert.ok(floor);const intervals=(await s.execute('thickness',{revision:m.revision,origin:[20,8,8],direction:[0,0,-1]})).parts.flatMap(p=>p.intervals);assert.equal(intervals.length,1);assert.ok(Math.abs(intervals[0].start-2.5)<1e-6&&Math.abs(intervals[0].end-8)<1e-6);}finally{await s.dispose();}
  assert.deepEqual(net,[]);assert.deepEqual(errors,[]);
  console.log('PASS actual offline placed circular blind pocket UI: native face frame, signed offsets, border refusal, preset staging, accurate volume preview, cancel/commit, history, undo/redo, STEP exported blind rim, floor and retained material probe reimport, no network/page errors');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
