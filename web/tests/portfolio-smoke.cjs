// Run after npm run build: node --env-file=.env.local tests/portfolio-smoke.cjs
// Uses explicit quote fixtures and a temporary PostgreSQL schema; never touches the owner's records.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const pg=require('pg');
const {chromium}=require('playwright-core');
const schema='tm26_portfolio_test_'+Date.now(),origin='http://127.0.0.1:8768',KEY='tm26.fincept.portfolio.v1';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const fixture={symbol:'IBM',name:'IBM test fixture',kind:'equity',currency:'USD',price:120,change:3,asOf:'2026-10-20',status:'delayed',history:[{time:'2026-10-01',value:100,isComplete:true},{time:'2026-10-02',value:105,isComplete:true}]};
const at='2026-10-01T00:00:00.000Z';
const lot=(id,changes={})=>({id,symbol:'IBM',name:'IBM test fixture',quantity:2,averageCost:100,acquiredOn:'2026-10-01',createdAt:at,updatedAt:at,...changes});
const stored=(...positions)=>JSON.stringify({version:1,positions,events:positions.map(position=>({id:'event-'+position.id,action:'add',at,position}))});
let server,browser,logs='';
async function api(body,headers={origin}){
  const response=await fetch(origin+'/api/portfolio',body?{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)}:{});
  return {status:response.status,...await response.json().catch(()=>({}))};
}
async function open(local){
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();
  page.on('pageerror',error=>{throw error});
  await page.route('**/api/terminal/equities?*',route=>route.fulfill({json:new URL(route.request().url()).searchParams.get('symbol')?{item:fixture}:{items:[fixture]}}));
  if(local)await page.addInitScript(([key,value])=>{if(!localStorage.getItem(key))localStorage.setItem(key,value)},[KEY,local]);
  await page.goto(origin+'/#terminal/portfolio');
  return page;
}
const rows=page=>page.locator('table[class*=positions] tbody tr');
async function count(page,n){await page.waitForFunction(n=>document.querySelectorAll('table[class*=positions] tbody tr').length===n,n,{timeout:15000});}
(async()=>{try{
  await pool.query(`CREATE SCHEMA ${schema}`);
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('options','-c search_path='+schema);
  server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','8768'],{env:{...process.env,NODE_ENV:'production',DATABASE_URL:url.href,TM26_LOCAL_ONLY:'1'},stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',d=>{logs=(logs+d).slice(-5000)});
  for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error('Test server failed: '+logs);try{if((await fetch(origin+'/api/auth/me')).ok)break;}catch{}await pause(200);}
  await fetch(origin+'/api/local/tour',{method:'POST',headers:{origin}}); // the first-run tour has its own test
  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});

  // The app and the browser hold different records: both must survive, and the originals stay.
  const appStore=stored(lot('app-1')),browserStore=stored(lot('web-1',{quantity:5}));
  const app=await open(appStore);await count(app,1);await app.getByText('1건을 데이터베이스로 옮겼습니다',{exact:false}).waitFor();
  const web=await open(browserStore);await count(web,2);await web.getByText('기존 기록에 합쳤습니다',{exact:false}).waitFor();
  assert.equal(await app.evaluate(key=>localStorage.getItem(key),KEY),appStore);
  assert.equal(await web.evaluate(key=>localStorage.getItem(key),KEY),browserStore);
  await app.reload();await count(app,2);

  // Add, edit and reload through the screen.
  await app.getByRole('button',{name:'보유 기록 추가',exact:true}).click();
  await app.getByLabel('종목 검색 또는 티커').fill('IBM');await app.getByRole('option',{name:/IBM/}).click();
  await app.getByLabel('보유 수량',{exact:true}).fill('7');await app.getByLabel(/평균 매입가/).fill('90');
  await app.getByLabel(/취득일 · 미국/).fill('2026-10-02');
  await app.getByRole('button',{name:'확인',exact:true}).click();await count(app,3);
  await app.getByRole('button',{name:'IBM 2026-10-02 기록 수정',exact:true}).click();
  await app.getByLabel('보유 수량',{exact:true}).fill('8');await app.getByRole('button',{name:'확인',exact:true}).click();
  await app.locator('dialog').waitFor({state:'detached'});await app.reload();await count(app,3);
  assert((await rows(app).allInnerTexts()).some(text=>text.includes('$960.00')));

  // A deleted record must not return from the untouched original store.
  const removed=(await api()).records.positions.find(p=>p.id==='app-1');
  assert.equal((await api({action:'change',entry:{id:'remove-1',action:'remove',at,position:removed}})).status,200);
  await app.reload();await count(app,2);
  assert.equal((await api({action:'import',records:JSON.parse(appStore)})).added,0);

  // Stale imports and stale edits never replace newer records.
  const current=(await api()).records.positions.find(p=>p.id==='web-1'),newer={...current,quantity:6,updatedAt:'2026-10-05T00:00:00.000Z'};
  const edit=(id,before,position)=>api({action:'change',entry:{id,action:'edit',at,position,before}});
  assert.equal((await edit('edit-1',current,newer)).status,200);
  assert.equal((await edit('edit-2',current,{...current,quantity:1})).status,409);
  await api({action:'import',records:JSON.parse(browserStore)});
  assert.equal((await api()).records.positions.find(p=>p.id==='web-1').quantity,6);
  assert.equal((await api({action:'import',records:{version:1,positions:[],events:[]}})).records.positions.length,2);
  assert.equal((await api({action:'import',records:{version:1,positions:[{id:'bad'}],events:[]}})).status,400);
  assert.equal((await api({action:'import',records:JSON.parse(appStore)},{origin:'https://evil.example'})).status,403);

  // Failures are shown and the typed values stay in the form.
  await app.reload();await count(app,2);
  await app.route('**/api/portfolio',route=>route.fulfill({status:503,json:{ok:false,error:'보유 기록을 저장하지 못했습니다.'}}));
  await app.getByRole('button',{name:'IBM 2026-10-02 기록 수정',exact:true}).click();await app.getByLabel('보유 수량',{exact:true}).fill('9');
  await app.getByRole('button',{name:'확인',exact:true}).click();await app.locator('dialog').getByRole('alert').waitFor();
  assert.equal(await app.getByLabel('보유 수량',{exact:true}).inputValue(),'9');
  await app.reload();await app.getByText('저장된 기록은 바뀌지 않았습니다',{exact:false}).waitFor({timeout:15000});
  assert.equal(await app.getByRole('button',{name:'보유 기록 추가',exact:true}).isDisabled(),true);
  await app.unroute('**/api/portfolio');await app.getByRole('button',{name:'다시 불러오기'}).click();await count(app,2);
  const broken=await open('{broken');await count(broken,2);await broken.getByText('읽지 못해 옮기지 않았습니다',{exact:false}).waitFor();
  assert.equal(await broken.evaluate(key=>localStorage.getItem(key),KEY),'{broken');
  console.log('PASS: two stores merged, originals kept, add/edit/reload, deletion stays deleted, stale writes rejected, failures shown.');
}finally{
  if(browser)await browser.close();
  if(server&&server.exitCode===null){const stopped=once(server,'exit');server.kill('SIGTERM');await Promise.race([stopped,pause(5000)]);}
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await pool.end();
}})().catch(error=>{console.error(error);process.exitCode=1});
