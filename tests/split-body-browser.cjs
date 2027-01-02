// SPDX-License-Identifier: AGPL-3.0-only
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{pathToFileURL}=require('node:url');
const [dep,fixture,executablePath]=process.argv.slice(2),{chromium}=require(path.resolve(dep));
(async()=>{
 const browser=await chromium.launch({executablePath,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--use-gl=angle','--disable-background-networking']});
 try{
  const ctx=await browser.newContext({offline:true,locale:"en-US",acceptDownloads:true,viewport:{width:1300,height:930}}),page=await ctx.newPage(),errors=[],net=[];
  page.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.url())});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.resolve(__dirname,'../dist/stepsculpt.html')).href);
  const q=x=>page.locator(x),wait=x=>page.waitForFunction(x=>document.querySelector('#status').textContent.includes(x),x,{timeout:25000}),metric=()=>q('#metrics').textContent();
  await q('#file').setInputFiles(fixture);await wait('STEP solid ready');const initial=await metric();assert.match(initial,/2 bodies/);
  assert.ok(await q('#split-preview').isDisabled());assert.ok(await q('#split-apply').isDisabled());
  const bodies=await q('#body-filter option').evaluateAll(os=>os.map(o=>({key:o.value,text:o.textContent})));
  const scope=bodies.find(b=>/5[,.]?053[,.]81/.test(b.text));assert.ok(scope,JSON.stringify(bodies));await q('#body-filter').selectOption(scope.key);
  await q('#split-axis').selectOption('z');await q('#split-coordinate').fill('0');
  await q('#split-preview').click();await wait('must cross the interior');assert.equal(await metric(),initial);assert.ok(await q('#undo').isDisabled());
  await q('#split-coordinate').fill('3');await q('#split-preview').click();await wait('Native split preview only');
  assert.match(await q('#split-facts').textContent(),/1895\.1770 \/ 3158\.6283 mm³; matching cut-face area 631\.7257 mm²/);
  assert.equal(await metric(),initial);assert.ok(!(await q('#split-apply').isDisabled()));assert.ok(await q('#apply').isDisabled());assert.ok(await q('#export-body').isDisabled());
  await q('#split-preview').click();await wait('Split preview cancelled');assert.equal(await metric(),initial);assert.ok(await q('#split-apply').isDisabled());
  await q('#split-preview').click();await wait('Native split preview only');await q('#split-apply').click();await wait('Native body split applied');
  const result=await metric();assert.match(result,/3 bodies/);assert.ok(await q('#split-apply').isDisabled());
  await q('#history-panel summary').click();assert.match(await q('#history-facts').textContent(),/splitbody.*Z coordinate: 3 mm.*matching interface/);
  const [full]=await Promise.all([page.waitForEvent('download'),q('#save').click()]);const fullBytes=await fs.readFile(await full.path());
  const halves=(await q('#body-filter option').evaluateAll(os=>os.map(o=>({key:o.value,text:o.textContent})))).filter(b=>/1[,.]?895|3[,.]?158/.test(b.text));
  assert.equal(halves.length,2);const exports=[];
  for(const b of halves){await q('#body-filter').selectOption(b.key);
   const [file]=await Promise.all([page.waitForEvent('download'),q('#export-body').click()]);exports.push(await fs.readFile(await file.path()));
  }
  await q('#undo').click();await wait('Previous solid restored');assert.equal(await metric(),initial);
  await q('#redo').click();await wait('Edit restored');assert.equal(await metric(),result);
  await q('#file').setInputFiles({name:'split.step',mimeType:'application/step',buffer:fullBytes});await wait('STEP solid ready');assert.match(await metric(),/3 bodies/);
  const {createStepSession}=await import('../src/session.js'),s=await createStepSession(await fs.readFile(require.resolve('replicad-opencascadejs/wasm')));
  try{const vs=[];for(const file of exports){const m=(await s.execute('open',{file:new Uint8Array(file)})).model;assert.equal(m.bodies.length,1);vs.push(m.volume);assert.ok(m.edges.some(e=>e.bore?.kind==='through'&&Math.abs(e.radius-3)<1e-5));}
   vs.sort((a,b)=>a-b);assert.ok(Math.abs(vs[0]-1895.1769983530755)<1e-5&&Math.abs(vs[1]-3158.628330588459)<1e-5);
  }finally{await s.dispose();}
  assert.deepEqual(net,[]);assert.deepEqual(errors,[]);console.log('PASS offline native body split UI: explicit scope, refusal, preview/cancel/commit, history, undo/redo and individual STEP reimport');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
