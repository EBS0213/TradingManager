// Run after npm run build: node --env-file=.env.local tests/brief-smoke.cjs [screenshot folder]
// Uses a fake Ollama and a temporary PostgreSQL schema; market data and news are read from the public sources.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const pg=require('pg');
const {chromium}=require('playwright-core');
const schema='tm26_brief_test_'+Date.now(),origin='http://127.0.0.1:8795',shots=process.argv[2];
const data=fs.mkdtempSync(path.join(os.tmpdir(),'tm-brief-'));
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL}),pause=ms=>new Promise(r=>setTimeout(r,ms));
const plain='<b>오늘의 시장</b>\n시장은 방향을 고르는 모습이었다. 투자자들은 앞으로 나올 지표를 기다리며 관망했다.\n\n'.repeat(12);
const fake={models:[],text:plain,wait:3000,chats:[]};
const ollama=http.createServer(async(request,response)=>{
  if(request.url==='/api/tags')return response.end(JSON.stringify({models:fake.models}));
  let body='';for await(const chunk of request)body+=chunk;
  if(request.url!=='/api/chat')return response.writeHead(500).end();
  fake.chats.push(JSON.parse(body));await pause(fake.wait);response.end(JSON.stringify({message:{content:fake.text},done_reason:'stop'}));
});
let server,browser,logs='';
(async()=>{try{
  ollama.listen(0,'127.0.0.1');await once(ollama,'listening');
  await pool.query(`CREATE SCHEMA ${schema}`);
  const url=new URL(process.env.DATABASE_URL);url.searchParams.set('options','-c search_path='+schema);
  const env={...process.env,NODE_ENV:'production',DATABASE_URL:url.href,TM26_LOCAL_ONLY:'1',TM26_LOCAL_DATA:data,TM26_PAID_AI_ENABLED:'0',TM26_URL:origin,SITE_URL:origin,TM26_OLLAMA_URL:`http://127.0.0.1:${ollama.address().port}`,TM26_CHAT_MODEL:'fake:1b'};
  server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port','8795'],{env,stdio:['ignore','pipe','pipe']});
  for(const stream of [server.stdout,server.stderr])stream.on('data',d=>{logs=(logs+d).slice(-5000)});
  for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error('Test server failed: '+logs);try{if((await fetch(origin+'/api/auth/me')).ok)break;}catch{}await pause(200);}
  await fetch(origin+'/api/local/tour',{method:'POST',headers:{origin}});
  const post=(body,headers={origin})=>fetch(origin+'/api/brief/write',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)}).then(r=>r.status);
  assert.equal(await post({action:'write'},{}),403);assert.equal(await post({action:'write'},{origin:'http://evil.example'}),403);
  assert.equal(await post({action:'send'}),400);assert.equal(await post({action:'write'}),409);
  assert.equal((await fetch(origin+'/api/brief/write').then(r=>r.json())).auto,false);

  browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  const page=await (await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:2})).newPage();
  page.on('pageerror',error=>{throw error});
  const panel=page.getByRole('region',{name:'시장 브리핑'}),settings=page.getByRole('region',{name:'시황 브리핑'});
  const shot=async(name,target=panel)=>{if(shots)await target.screenshot({path:path.join(shots,name+'.png')});};
  // A fresh install without a model is sent to the settings.
  await page.goto(origin+'/#terminal/overview');
  await panel.getByRole('link',{name:'로컬 AI 준비'}).waitFor();assert.equal(await panel.getByRole('button',{name:'지금 만들기'}).count(),0);await shot('1-not-ready');

  // Ready: write one, show progress, then the text.
  fake.models=[{name:'fake:1b',size:1e9,details:{family:'fake'}}];await page.reload();
  await panel.getByRole('button',{name:'지금 만들기'}).click();await panel.getByRole('button',{name:'만드는 중…'}).waitFor();
  assert.equal(await post({action:'write'}),409);
  await panel.getByText('글을 쓰는 중…',{exact:false}).waitFor({timeout:90000});await shot('2-writing');
  await panel.getByText('투자자들은 앞으로 나올 지표를',{exact:false}).waitFor({timeout:60000});await shot('3-done');
  const call=fake.chats[0];assert.equal(call.model,'fake:1b');assert.equal(call.stream,false);
  console.log('prompt characters:',call.messages.map(m=>m.content.length).join(' + '));

  // An invented number is refused after one retry, and the saved brief stays.
  fake.text=plain+'코스피는 98,765.43으로 마감했다.';fake.wait=300;const before=fake.chats.length;
  await panel.getByRole('button',{name:'지금 만들기'}).click();
  await panel.getByRole('alert').getByText('자료에 없는 숫자가 있어 저장하지 않았습니다: 98,765.43',{exact:false}).waitFor({timeout:90000});await shot('4-refused');
  assert(await panel.evaluate(node=>[...node.querySelectorAll('.fc-brief-controls,.fc-brief-note,.fc-brief-meta')].every(row=>row.scrollHeight<=row.clientHeight+1)),'a row is squeezed');
  assert.equal(fake.chats.length,before+2);
  const items=(await fetch(origin+'/api/brief?view=dashboard').then(r=>r.json())).items;assert.equal(items.length,1);assert(!items[0].text.includes('98,765'));

  // The schedule is off by default and the choice is stored.
  await page.goto(origin+'/#terminal/admin');const box=settings.getByRole('checkbox',{name:'정해진 시간에 자동 작성'});
  await box.waitFor();assert.equal(await box.isChecked(),false);await box.click();
  await page.waitForFunction(()=>fetch('/api/brief/write').then(r=>r.json()).then(d=>d.auto));
  await page.reload();await box.waitFor();assert.equal(await box.isChecked(),true);await shot('5-settings',settings);
  await box.click();await page.waitForFunction(()=>fetch('/api/brief/write').then(r=>r.json()).then(d=>!d.auto));
  await page.setViewportSize({width:390,height:800});await page.goto(origin+'/#terminal/overview');await panel.getByRole('button',{name:'지금 만들기'}).waitFor();await shot('6-narrow');
  assert(await panel.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'panel overflows a narrow window');
  console.log('PASS: guidance, writing, progress, number check, schedule choice and request checks.');
}catch(error){console.error(error,logs);process.exitCode=1;}finally{
  await browser?.close().catch(()=>{});
  if(server&&server.exitCode===null){server.kill();await once(server,'exit');}
  ollama.closeAllConnections();ollama.close();fs.rmSync(data,{recursive:true,force:true});
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await pool.end();
}})();
