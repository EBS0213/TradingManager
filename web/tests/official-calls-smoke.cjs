// Run after npm run build: node --env-file=.env.local tests/official-calls-smoke.cjs [screenshot folder]
// Uses fake ROIC, SEC, Nasdaq and Ollama servers and a temporary PostgreSQL schema. No real key or model is used, and ROIC, SEC and Nasdaq are never contacted.
// The server's own market-data refresh still runs as in every other smoke test.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const pg=require('pg');
const {chromium}=require('playwright-core');
const schema='tm26_calls_test_'+Date.now(),origin='http://127.0.0.1:8793',shots=process.argv[2],GOOD='test-key-good-1',BAD='test-key-bad-1';
const saved=path.resolve(__dirname,'../../data/roic.json');
if(fs.existsSync(saved))throw Error('data/roic.json already holds a key; run this in a separate checkout.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(check,what)=>{for(let i=0;i<150;i++){if(await check())return;await pause(200);}throw Error('Timed out: '+what);};
const day=offset=>new Date(Date.now()+offset*864e5).toISOString().slice(0,10);

const wrong='Our cash balance was $3.5 billion at quarter end, which gives us room to invest.';
const story=['Good afternoon and welcome to the test company earnings call for the quarter.','Revenue was $1.25 billion, up 12% from the prior year, driven by strong demand.',wrong,'We expect revenue of $1.3 billion next quarter.','Thank you all for joining us on this call today, and we look forward to speaking again soon.'];
const text=story.join('\n\n')+'\n\n'+'We remain focused on our customers and on execution across every region. '.repeat(8).trim();
const korean={[story[1]]:'매출은 전년보다 12% 늘어난 12억 5,000만 달러였으며 수요가 강했습니다.',[wrong]:'분기 말 현금은 35억 달러가 아니라 350억 달러였습니다.',[story[3]]:'다음 분기 매출은 13억 달러로 예상합니다.'};
const quarter=(q,offset,symbol)=>({symbol,fiscal_year:2026,fiscal_quarter:q,release_date:day(offset),transcripts:[{id:`trraw_${symbol.split(':')[1]}_${q}`,type:'raw',language:'en'}]});
const requests=[],outside=http.createServer((request,response)=>{
  const url=new URL(request.url,'http://x'),[,host,...rest]=url.pathname.split('/'),route=rest.join('/');
  const send=(value,status=200)=>{response.writeHead(status,{'content-type':'application/json'});response.end(JSON.stringify(value));};
  if(host==='www.sec.gov')return send({0:{cik_str:12345,ticker:'NOKEY',title:'No Key'},1:{cik_str:777,ticker:'TEST',title:'Test'}});
  if(host==='data.sec.gov')return send({investorWebsite:'https://investor.example.com/',filings:{recent:{form:['10-Q','8-K'],items:['','2.02,9.01'],filingDate:[day(-9),day(-10)],accessionNumber:['0000012345-26-000002','0000012345-26-000001']}}});
  if(host==='api.nasdaq.com')return send({data:{rows:[]}});
  requests.push(route+url.search);
  if(request.headers.authorization!=='Bearer '+GOOD)return send({error:{type:'authentication_error'}},401);
  if(route.startsWith('v3.0.0/tickers/search')){const q=url.searchParams.get('query');return send({data:['TEST','OLD','WATCH'].includes(q)?[{symbol:'NASDAQ:'+q,name:q+' Company Inc.',exchange:'NASDAQ',type:'stock',status:'listed',listing_country_code:'US',is_primary:true}]:[]});}
  if(route.startsWith('v3.0.0/tickers/'))return send({symbol:'NASDAQ:AAPL'});
  if(route==='v3.0.0/company-events'){const symbol=url.searchParams.get('identifier');return send({data:[quarter(3,-10,symbol),quarter(2,-100,symbol)]});}
  const id=route.match(/transcripts\/(trraw_\w+)\/raw$/)?.[1];
  return id?send({id,fiscal_year:2026,fiscal_quarter:Number(id.at(-1)),text}):send({},404);
});
const asked=[],ollama=http.createServer(async(request,response)=>{
  if(request.url==='/api/tags')return response.end(JSON.stringify({models:modelReady?[{name:'gemma4:12b',size:8e9,details:{family:'gemma4'}}]:[]}));
  let body='';for await(const chunk of request)body+=chunk;
  if(request.url!=='/api/chat')return response.writeHead(500).end();
  const data=JSON.parse(body),source=data.messages[0].content.match(/\n<원문>\n([\s\S]*)\n<\/원문>$/)[1];asked.push(data.model);
  const content=data.format?JSON.stringify({points:[{topic:'실적',korean:korean[story[1]],quote:story[1]},{topic:'가이던스',korean:'다음 분기 매출은 99억 달러로 예상합니다.',quote:story[3]},{topic:'사업',korean:'신제품을 냈습니다.',quote:'We launched a brand new product line today.'}]}):korean[source]||'고객과 실행에 계속 집중하겠습니다. '.repeat(Math.ceil(source.length/72)).trim();
  response.end(JSON.stringify({message:{content},done_reason:'stop'}));
});
let modelReady=false,server,browser,logs='';
(async()=>{try{
  for(const fake of [outside,ollama]){fake.listen(0,'127.0.0.1');await once(fake,'listening');}
  await pool.query(`CREATE SCHEMA ${schema}`);
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('options','-c search_path='+schema);
  const db=new pg.Pool({connectionString:url.href,max:1});
  const env={...process.env,NODE_ENV:'production',DATABASE_URL:url.href,TM26_LOCAL_ONLY:'1',TM26_OLLAMA_URL:`http://127.0.0.1:${ollama.address().port}`,TM26_CALL_TEST_URL:`http://127.0.0.1:${outside.address().port}`,TELEGRAM_BOT_TOKEN:'',TELEGRAM_CHAT_ID:''};
  delete env.TM26_CHAT_MODEL;delete env.ROIC_API_KEY;
  server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','8793'],{env,stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',d=>{logs=(logs+d).slice(-5000)});
  for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error('Test server failed: '+logs);try{if((await fetch(origin+'/api/auth/me')).ok)break;}catch{}await pause(200);}
  await fetch(origin+'/api/local/tour',{method:'POST',headers:{origin}}); // the first-run tour has its own test
  const send=(body,headers={origin})=>fetch(origin+'/api/calls/official',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
  const get=route=>fetch(origin+route).then(r=>r.json()),calls=code=>get('/api/calls?code='+code).then(r=>r.items);
  for(const headers of [{},{origin:'http://evil.example'}])assert.equal((await send({action:'save-key',key:GOOD},headers)).status,403);
  assert.equal((await send({action:'save-key',key:'bad key'})).status,400);assert(!fs.existsSync(saved));

  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  const page=await (await browser.newContext({viewport:{width:1280,height:900}})).newPage();
  page.setDefaultTimeout(12000);page.on('pageerror',error=>{logs+='\nPAGE '+error.stack});
  const shot=async name=>{if(shots)await page.screenshot({path:path.join(shots,name+'.png')});};
  const asset=symbol=>({symbol,name:symbol+' Company',kind:'equity',currency:'USD',price:100,change:1,asOf:day(-1),status:'delayed',history:[{time:day(-3),value:99,isComplete:true},{time:day(-2),value:100,isComplete:true}]});
  await page.route('**/api/terminal/equities?*',route=>{const query=new URL(route.request().url()).searchParams,symbol=query.get('symbol');return route.fulfill({json:symbol?{item:asset(symbol)}:{items:['NOKEY','TEST'].filter(code=>code.includes(query.get('q')||'')).map(asset)}});});
  await page.route('**/api/terminal/equities/live?*',route=>route.fulfill({json:{items:{},status:'unavailable'}}));
  const open=async symbol=>{
    await page.goto('about:blank');await page.goto(origin+'/#terminal/equities');
    await page.getByLabel('조회 시장').selectOption('US');await page.getByRole('searchbox').first().fill(symbol);
    await page.waitForFunction(symbol=>document.querySelector('[aria-label="선택 종목 시세"]')?.textContent.includes(symbol),symbol);
    await page.getByRole('tab',{name:'컨퍼런스콜'}).click();
  };

  // Without a key nothing is requested from ROIC; only addresses given by the SEC are linked.
  await open('NOKEY');
  await page.getByText('ROIC.ai 무료 키를 넣으면',{exact:false}).waitFor();
  assert.equal(await page.getByRole('link',{name:/회사 IR 홈페이지/}).getAttribute('href'),'https://investor.example.com/');
  assert.equal(await page.getByRole('link',{name:/실적 발표 공시/}).getAttribute('href'),'https://www.sec.gov/Archives/edgar/data/12345/000001234526000001/');
  await shot('1-no-key');assert.equal(requests.length,0);

  // The link leads to the key area; a refused key is explained and stops every request.
  await page.getByRole('link',{name:'컨퍼런스콜 키 준비'}).click();
  const panel=page.getByRole('region',{name:'컨퍼런스콜 키'});await panel.getByText('키 없음',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='컨퍼런스콜 키');await shot('2-key-panel');
  const enter=async key=>{await panel.getByLabel('ROIC.ai API 키').fill(key);await panel.getByRole('button',{name:'저장',exact:true}).click();};
  await enter(BAD);await panel.getByText('키 거절됨',{exact:true}).waitFor();await shot('3-refused');
  const refused=requests.length;await send({action:'open',code:'TEST'});await pause(500);assert.equal(requests.length,refused);

  // Existing records win: OLD already holds a published call for one of the two quarters.
  const published={code:'OLD',name:'Old Company',market:'해외',quarter:'2026년 3분기',date:day(-10),headline:'기존 자료',summary:'기존 요약',call:'기존 해설',pipeline:{id:'foolcalls-codex-v1'}};
  await db.query('INSERT INTO conference_call_archive(code,quarter,call_date,payload) VALUES($1,$2,$3,$4)',[published.code,published.quarter,published.date,published]);
  const owner=(await db.query("SELECT id FROM screener_user WHERE role='admin' ORDER BY id LIMIT 1")).rows[0].id;
  await db.query("INSERT INTO screener_user_data(user_id,data) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET data=EXCLUDED.data",[owner,{watchlist:[{코드:'WATCH'},{코드:'005930'},{코드:'OLD'}]}]);
  await enter(GOOD);await panel.getByText('사용 중',{exact:true}).waitFor();await shot('4-key-ok');
  if(process.platform!=='win32')assert.equal(fs.statSync(saved).mode&0o777,0o600);
  await until(async()=>(await calls('WATCH')).length===2&&(await calls('TEST')).length===2&&(await calls('OLD')).length===2,'collected calls');
  const old=await calls('OLD');assert.equal(old[0].headline,'기존 자료');assert.equal(old[1].quarter,'2026 회계연도 2분기');
  assert.equal(requests.filter(route=>route.includes('trraw_OLD_3')).length,0);
  assert(!requests.some(route=>route.includes('005930')));

  // Saved calls are not downloaded again, even when the page is opened repeatedly.
  await pause(500);const before=requests.length;
  for(let i=0;i<3;i++)await send({action:'open',code:'TEST',favorites:['TEST','WATCH']});
  await pause(800);assert.equal(requests.length,before);
  assert.equal(new Set(requests.filter(route=>route.includes('/raw'))).size,requests.filter(route=>route.includes('/raw')).length);

  // Without a model the English original is readable.
  assert.equal(asked.length,0);await open('TEST');await page.getByText('영어 원문만 저장됨').waitFor();await shot('5-original');
  await page.getByRole('tab',{name:'English'}).click();await page.getByText(story[1]).waitFor();
  await page.getByRole('tab',{name:'한국어'}).click();await page.getByText('아직 저장된 한국어 전문이 없습니다.').waitFor();

  // With a model: ungrounded points are dropped and a paragraph with a wrong number stays in English.
  modelReady=true;await send({action:'open',code:'TEST'});
  await until(async()=>(await calls('TEST')).every(item=>item.official.stage==='done')&&(await calls('TEST')).length===2,'finished translations');
  const [call]=await calls('TEST');
  assert.equal(call.summary,'[실적] '+korean[story[1]]);assert.equal(call.call,'[실적] '+story[1]);
  assert.deepEqual(call.official.models,['gemma4:12b']);assert.equal(call.official.kept,1);
  await open('TEST');await page.getByText('번역·요약 gemma4:12b').waitFor();await shot('6-summary');
  await page.getByRole('tab',{name:'한국어'}).click();await page.getByText(korean[story[1]]).waitFor();
  await page.getByText(wrong,{exact:false}).waitFor();assert.equal(await page.getByText('350억',{exact:false}).count(),0);await shot('7-korean');
  await page.setViewportSize({width:390,height:800});await shot('8-narrow');

  // The key never leaves the server, and collected originals stay out of exports, the public index and alerts.
  const status=await fetch(origin+'/api/calls/official?code=TEST').then(r=>r.text());
  assert(!status.includes(GOOD)&&!logs.includes(GOOD));
  assert((await get('/api/calls?view=index')).items.every(item=>item.code==='OLD'));
  const exported=await fetch(origin+'/api/calls?export=1',{headers:{'x-screener-key':process.env.SCREENER_KEY}}).then(r=>r.json());
  assert.deepEqual(exported.items.map(item=>item.code),['OLD']);
  assert.equal((await get('/api/calls?archive=1&q=WATCH')).total,2);
  assert.equal((await db.query("SELECT to_regclass('conference_call_alerts') AS t")).rows[0].t,null);
  assert.equal((await send({action:'remove-key'})).status,200);assert(!fs.existsSync(saved));
  await db.end();assert(!logs.includes('\nPAGE '),logs);
  console.log('PASS: no key, refused key, collection, existing records first, no repeats, original only, checked translation, privacy.');
}catch(error){
  console.error(error,logs,requests.slice(-15));process.exitCode=1;
  if(shots)await browser?.contexts()[0]?.pages()[0]?.screenshot({path:path.join(shots,'failed.png')}).catch(()=>{});
}finally{
  await browser?.close().catch(()=>{});
  if(server&&server.exitCode===null){server.kill();await once(server,'exit');}
  for(const fake of [outside,ollama]){fake.closeAllConnections();fake.close();}
  fs.rmSync(saved,{force:true});
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await pool.end();
}})();
