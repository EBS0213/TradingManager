// Run after npm run build: node --env-file=.env.local tests/first-run-tour-smoke.cjs [screenshot folder]
// Uses temporary PostgreSQL schemas only; the owner's records are never read or changed.
const assert=require('node:assert/strict'),path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const pg=require('pg');
const {chromium}=require('playwright-core');
const PORT=8794,origin=`http://127.0.0.1:${PORT}`,shots=process.argv[2],stamp=Date.now();
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL}),schemas=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let server,browser,db,logs='';
async function stop(){
  if(server&&server.exitCode===null){server.kill();await once(server,'exit');}
  await db?.end();db=null;
}
async function install(name){
  await stop();
  const schema=`tm26_tour_test_${stamp}_${name}`,url=new URL(process.env.DATABASE_URL);
  schemas.push(schema);await pool.query(`CREATE SCHEMA ${schema}`);url.searchParams.set('options','-c search_path='+schema);
  db=new pg.Pool({connectionString:url.href,max:1});
  server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(PORT)],{env:{...process.env,NODE_ENV:'production',DATABASE_URL:url.href,TM26_LOCAL_ONLY:'1',TM26_RESEARCH_FEED:'0',TM26_OLLAMA_URL:'http://127.0.0.1:19',TM26_CALL_TEST_URL:'http://127.0.0.1:19'},stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',d=>{logs=(logs+d).slice(-5000)});
  for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error('Test server failed: '+logs);try{if((await fetch(origin+'/api/auth/me')).ok)break;}catch{}await pause(200);}
}
const saved=async()=>(await db.query("SELECT value->>'reason' AS reason FROM screener_settings WHERE key='first_run_tour'")).rows[0]?.reason;
const status=()=>fetch(origin+'/api/local/tour').then(r=>r.json()).then(r=>r.show);
const until=async(check,what)=>{for(let i=0;i<50;i++){if(await check())return;await pause(100);}throw Error('Timed out: '+what);};
async function visit({width=1280,height=850,hash='#terminal/overview',store}={}){
  const context=await browser.newContext({viewport:{width,height}});
  if(store)await context.addInitScript(([key,value])=>localStorage.setItem(key,value),store);
  const page=await context.newPage();page.setDefaultTimeout(12000);
  page.on('pageerror',error=>{logs+='\nPAGE '+error.stack});
  const answered=page.waitForResponse(response=>response.url().endsWith('/api/local/tour')&&response.request().method()==='GET');
  await page.goto(origin+'/'+hash);await answered;await pause(300);
  return {page,tour:page.getByRole('dialog'),close:()=>context.close()};
}
const inside=(page,selector)=>page.evaluate(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return r.top>=0&&r.left>=0&&r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5;},selector);
const card='dialog[open] > div:last-child',spot='dialog[open] > div:first-child';

(async()=>{try{
  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  await install('new');
  // A new installation opens the tour by itself. Every step names a visible part of the real screen.
  const first=await visit(),{page,tour}=first;
  await tour.waitFor();const depth=await page.evaluate(()=>[history.length,location.hash]);
  const outside=[];page.on('request',request=>{if(!request.url().startsWith(origin)&&!request.url().startsWith('data:'))outside.push(request.url());});
  const total=8,names=[];
  for(let i=1;i<=total;i++){
    await page.getByText(`${i} / ${total}`,{exact:true}).waitFor();await pause(80);
    names.push(await tour.getByRole('heading').innerText());assert(await inside(page,card),'card '+i);
    const box=await page.locator(spot).boundingBox();
    if(i>1){assert(box.width<=1280&&box.height<200,'spot '+i);const c=await page.locator(card).boundingBox();assert(c.y>=box.y+box.height||c.y+c.height<=box.y,'card covers its target '+i);}
    if(shots)await page.screenshot({path:path.join(shots,`step-${i}.png`)});
    if(i<total)await (i%2?page.keyboard.press('Enter'):page.keyboard.press('ArrowRight'));
  }
  assert.equal(new Set(names).size,total);assert(!await tour.getByRole('button',{name:'건너뛰기'}).count());
  await tour.getByRole('button',{name:'이전'}).click();await page.getByText(`7 / ${total}`).waitFor();
  // Tab stays inside, and the page behind cannot be used.
  for(let i=0;i<8;i++){await page.keyboard.press('Tab');assert(await page.evaluate(()=>document.activeElement===document.body||!!document.activeElement.closest('dialog[open]')));}
  assert.equal(await saved(),undefined);
  await tour.getByRole('button',{name:'다음'}).click();await tour.getByRole('button',{name:'시작하기'}).click();await tour.waitFor({state:'detached'}).catch(async()=>assert.equal(await tour.count(),0));
  await until(async()=>await saved()==='done','saved completion');
  assert.deepEqual(await page.evaluate(()=>[history.length,location.hash]),depth);assert.deepEqual(outside,[]);
  assert.equal(await page.getByRole('button',{name:'뒤로 가기'}).isDisabled(),true);
  await first.close();
  // Another browser shares the answer; the settings button shows it again without touching history.
  const again=await visit({hash:'#terminal/admin'});assert.equal(await again.tour.count(),0);
  const before=await again.page.evaluate(()=>history.length);
  await again.page.getByRole('button',{name:'튜토리얼 다시 보기'}).click();await again.tour.waitFor();
  if(shots)await again.page.screenshot({path:path.join(shots,'replay.png')});
  await again.page.keyboard.press('Escape');await until(async()=>!await again.tour.count(),'closed by Esc');
  assert.equal(await again.page.evaluate(()=>document.activeElement?.textContent),'튜토리얼 다시 보기');
  assert.equal(await again.page.evaluate(()=>history.length),before);await again.close();

  // Skipping counts as seen, and a small window keeps every step on screen (also from the trading area).
  await db.query("DELETE FROM screener_settings WHERE key='first_run_tour'");
  for(const [width,height,hash] of [[360,520,'#terminal/overview'],[700,420,'#trading/log']]){
    const small=await visit({width,height,hash});await small.tour.waitFor();
    for(let i=1;i<=total;i++){await small.page.getByText(`${i} / ${total}`,{exact:true}).waitFor();await pause(80);assert(await inside(small.page,card),`${width} card ${i}`);
      if(shots&&[3,6].includes(i))await small.page.screenshot({path:path.join(shots,`small-${width}-${i}.png`)});if(i<total)await small.page.keyboard.press('ArrowRight');}
    await small.close();assert.equal(await status(),true);
  }
  const skip=await visit();await skip.tour.getByRole('button',{name:'건너뛰기'}).click();await until(async()=>await saved()==='done','saved skip');
  await skip.page.reload();await pause(800);assert.equal(await skip.tour.count(),0);await skip.close();
  assert.equal(await fetch(origin+'/api/local/tour',{method:'POST',headers:{origin:'http://evil.example'}}).then(r=>r.status),403);

  // Reports downloaded automatically are not the user's own records; a post the user wrote is.
  await db.query("DELETE FROM screener_settings WHERE key='first_run_tour'");
  assert((await fetch(origin+'/api/board')).ok);
  await db.query('CREATE TABLE IF NOT EXISTS screener_report_import (key TEXT PRIMARY KEY,post_id BIGINT NOT NULL,sha TEXT NOT NULL)');
  const post=async()=>(await db.query("INSERT INTO screener_post(user_id,title,body,cat) SELECT id,'t','b','report' FROM screener_user WHERE role='admin' RETURNING id")).rows[0].id;
  await db.query("INSERT INTO screener_report_import(key,post_id,sha) VALUES('r1',$1,'x')",[await post()]);assert.equal(await status(),true);
  await post();assert.equal(await status(),false);assert.equal(await saved(),'existing');
  await db.query('DELETE FROM screener_post');

  // Records kept only in this browser by an older version also mean an existing installation.
  await db.query("DELETE FROM screener_settings WHERE key='first_run_tour'");
  const older=await visit({store:['tm26_fincept_watchlist','["AAPL"]']});assert.equal(await older.tour.count(),0);await until(async()=>await saved()==='done','older browser');await older.close();
  const made=(await db.query("SELECT (SELECT count(*) FROM screener_user_data)::int AS n")).rows[0].n;assert.equal(made,0,'the tour must not create records');

  // An installation that already holds records never sees it, even after those records are removed.
  await install('used');
  const owner=(await db.query("SELECT id FROM screener_user WHERE role='admin'")).rows[0].id;
  await db.query('INSERT INTO screener_user_data(user_id,data) VALUES($1,$2)',[owner,{watchlist:[{코드:'005930'}]}]);
  const used=await visit();assert.equal(await used.tour.count(),0);assert.equal(await saved(),'existing');
  await db.query('DELETE FROM screener_user_data');assert.equal(await status(),false);await used.close();
  assert(!logs.includes('\nPAGE '),logs);
  console.log('PASS: first run, steps, keyboard, history, skip, replay, small windows, existing installations.');
}catch(error){console.error(error,logs);process.exitCode=1;
  if(shots)for(const context of browser?.contexts()||[])await context.pages()[0]?.screenshot({path:path.join(shots,'failed.png')}).catch(()=>{});
}finally{
  await browser?.close().catch(()=>{});await stop();
  for(const schema of schemas)await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await pool.end();
}})();
