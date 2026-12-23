// Run after npm run build: node --env-file=.env.local tests/local-ai-smoke.cjs [screenshot folder]
// Uses a fake Ollama and a temporary PostgreSQL schema; no real model is started, downloaded or removed.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const pg=require('pg');
const {chromium}=require('playwright-core');
const schema='tm26_ai_test_'+Date.now(),origin='http://127.0.0.1:8792',shots=process.argv[2];
const saved=path.resolve(__dirname,'../../data/local-ai.json');
if(fs.existsSync(saved))throw Error('data/local-ai.json already holds a choice; run this in a separate checkout.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const fake={models:[{name:'other:1b',size:1.2e9,details:{family:'other'}}],pull:'slow',closed:0};
const ollama=http.createServer(async(request,response)=>{
  if(request.url==='/api/tags')return response.end(JSON.stringify({models:fake.models}));
  let body='';for await(const chunk of request)body+=chunk;
  if(request.url!=='/api/pull')return response.writeHead(500).end();
  const line=value=>response.write(JSON.stringify(value)+'\n');
  line({status:'pulling manifest'});
  if(fake.pull==='fail'){line({error:'pull model manifest: Get registry: no such host'});return response.end();}
  line({status:'pulling a',digest:'a',total:8e9,completed:3.4e9});
  if(fake.pull==='slow'){response.on('close',()=>fake.closed++);return;}
  await pause(1500);fake.models.push({name:JSON.parse(body).model,size:8e9,details:{family:'gemma4'}});
  line({status:'pulling a',digest:'a',total:8e9,completed:8e9});line({status:'success'});response.end();
});
let server,browser,logs='';
(async()=>{try{
  ollama.listen(0,'127.0.0.1');await once(ollama,'listening');
  await pool.query(`CREATE SCHEMA ${schema}`);
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('options','-c search_path='+schema);
  const env={...process.env,NODE_ENV:'production',DATABASE_URL:url.href,TM26_LOCAL_ONLY:'1',TM26_OLLAMA_URL:`http://127.0.0.1:${ollama.address().port}`};delete env.TM26_CHAT_MODEL;
  server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','8792'],{env,stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',d=>{logs=(logs+d).slice(-5000)});
  for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error('Test server failed: '+logs);try{if((await fetch(origin+'/api/auth/me')).ok)break;}catch{}await pause(200);}
  await fetch(origin+'/api/local/tour',{method:'POST',headers:{origin}}); // the first-run tour has its own test
  const post=(body,headers={origin})=>fetch(origin+'/api/local-ai',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)}).then(r=>r.status);
  assert.equal(await post({action:'pull',model:'gemma4:12b'},{}),403);
  assert.equal(await post({action:'pull',model:'gemma4:12b'},{origin:'http://evil.example'}),403);
  assert.equal(await post({action:'pull',model:'evil:latest'}),400);
  assert.equal(await post({action:'select',model:'gemma4:e4b'}),400);

  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  const page=await (await browser.newContext({viewport:{width:1280,height:900}})).newPage();
  page.on('pageerror',error=>{throw error});
  const panel=page.getByRole('region',{name:'로컬 AI 준비'}),shot=async name=>{if(shots)await page.screenshot({path:path.join(shots,name+'.png')});};
  const refresh=async text=>{await panel.getByRole('button',{name:'다시 확인'}).click();await panel.getByText(text,{exact:true}).waitFor();};

  // The chatbot sends an unprepared user to the settings area.
  await page.goto(origin+'/#terminal/overview');
  await page.getByRole('button',{name:'AI 챗봇 열기'}).click();
  await page.getByText('로컬 AI가 준비되지 않아 답변할 수 없습니다').waitFor();await shot('1-chat');
  await page.getByLabel('TradingManager AI 챗봇').getByRole('link',{name:'로컬 AI 준비'}).click();
  await panel.getByText('모델 없음',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='로컬 AI 준비');await shot('2-no-model');

  // Nothing downloads before the size is confirmed; cancelling closes the request to Ollama.
  const start=async()=>{await panel.getByRole('button',{name:'gemma4:12b 내려받기',exact:true}).click();await panel.getByText('이 컴퓨터에 내려받을까요?',{exact:false}).waitFor();};
  await start();await shot('3-confirm');assert.equal(fake.closed,0);
  await panel.getByRole('button',{name:'확인',exact:true}).click();
  await panel.getByText(/내려받는 중 42%/).waitFor();await shot('4-progress');
  await panel.getByRole('button',{name:'내려받기 취소'}).click();await panel.getByText('내려받기를 취소했습니다',{exact:false}).waitFor();
  for(let i=0;i<20&&!fake.closed;i++)await pause(100);assert.equal(fake.closed,1);
  fake.pull='fail';await start();await panel.getByRole('button',{name:'확인',exact:true}).click();
  await panel.getByRole('alert').getByText('Ollama가 모델을 내려받지 못했습니다',{exact:false}).waitFor();await shot('5-failed');
  fake.pull='ok';await start();await panel.getByRole('button',{name:'확인',exact:true}).click();
  await panel.getByText('gemma4:12b 내려받기를 마쳤습니다',{exact:false}).waitFor();await panel.getByText('준비됨',{exact:true}).waitFor();await shot('6-ready');
  assert.deepEqual(JSON.parse(fs.readFileSync(saved,'utf8')),{model:'gemma4:12b'});

  // Another installed model can be chosen and stays chosen after a reload.
  await panel.getByRole('button',{name:'other:1b 사용',exact:true}).click();await panel.getByRole('button',{name:'other:1b 사용 중',exact:true}).waitFor();
  await page.reload();await panel.getByRole('button',{name:'other:1b 사용 중',exact:true}).waitFor();

  // Ollama stopped, then not installed (this computer has it, so that answer is supplied here).
  ollama.closeAllConnections();await new Promise(r=>ollama.close(r));await refresh('Ollama 꺼짐');await shot('7-stopped');
  await page.route('**/api/local-ai',async route=>{const response=await route.fetch();await route.fulfill({json:{...await response.json(),state:'missing'}});});
  await refresh('Ollama 없음');
  assert.equal(await panel.getByRole('link',{name:'Ollama 공식 설치 페이지'}).getAttribute('href'),'https://ollama.com/download');await shot('8-missing');
  await page.setViewportSize({width:390,height:800});await shot('9-narrow');
  assert(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'panel overflows a narrow window');
  await page.setViewportSize({width:1280,height:900});

  // The news translate button explains a missing model and links to the same area.
  await page.route('**/api/terminal/news/translate',route=>route.fulfill({json:{status:'no-model',translations:{},summaries:{}}}));
  await page.route(url=>url.pathname==='/api/terminal/news',route=>route.fulfill({json:{items:[{title:'Chip exports rise',url:'https://example.com/a',source:'Test',publishedAt:new Date().toISOString(),language:'en',sectors:[]}]}}));
  await page.goto(origin+'/#terminal/news');await page.reload();
  await page.getByRole('button',{name:'번역',exact:true}).click();
  await page.getByText('번역 모델이 없어 원문으로 표시합니다').waitFor();await shot('10-news');
  await page.getByRole('status').getByRole('link',{name:'로컬 AI 준비'}).click();await panel.waitFor();
  console.log('PASS: states, confirmation, progress, cancel, failure, choice, guidance and request checks.');
}catch(error){console.error(error,logs);process.exitCode=1;}finally{
  await browser?.close().catch(()=>{});
  if(server&&server.exitCode===null){server.kill();await once(server,'exit');}
  ollama.closeAllConnections();ollama.close();fs.rmSync(saved,{force:true});
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await pool.end();
}})();
