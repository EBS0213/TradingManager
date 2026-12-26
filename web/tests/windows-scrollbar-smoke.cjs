// Run after npm run build: node tests/windows-scrollbar-smoke.cjs [screenshot folder]
// 윈도우 사용자 에이전트에서 스크롤 막대가 맥처럼 얇고, 평소에 숨고, 마우스로 잡히는지 확인한다.
// 맥에서는 아무 규칙도 들어가지 않아야 한다. 종목 자료는 모두 가짜 응답이다.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {chromium}=require('playwright-core');
const PORT=8799,origin=`http://127.0.0.1:${PORT}`,shots=process.argv[2],pause=ms=>new Promise(r=>setTimeout(r,ms));
const WINDOWS='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36';
const row=i=>({symbol:`TEST${i}`,name:`Sample Company ${i} - Common Stock`,kind:'stock',securityType:'CS',price:1349.81,currency:'USD',changePercent:.95,change:3.2,volume:116821516,marketCap:5.02e12,asOf:'2026-12-24',status:'delayed',exchange:'Q'});
const report='<h1>시험 보고서</h1>'+'<p>본문</p>'.repeat(120);
async function open(browser,userAgent){
  const context=await browser.newContext({viewport:{width:1710,height:1000},...(userAgent?{userAgent}:{})}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/hydrat/i.test(m.text()))errors.push(m.text());});
  await page.addInitScript(()=>{try{localStorage.setItem('tm26_first_run_tour','done')}catch{}});
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url()),json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
    if(url.pathname==='/api/terminal/equities')return url.searchParams.has('symbol')?json({item:{...row(0),candles:[],history:[]}}):json({items:Array.from({length:50},(_,i)=>row(i)),total:50,matched:50,page:1,pageSize:50,status:'delayed',source:'fixture'});
    if(url.pathname==='/api/board')return json({posts:[{id:1,title:'시험 보고서',cat:'report'}],total:1,page:1,pages:1,counts:{}});
    if(url.pathname==='/api/board/1')return json({post:{id:1,title:'시험 보고서',cat:'report',body:report},files:[],canWrite:false});
    if(url.pathname==='/api/local/tour')return json({ok:true,show:false});
    return route.request().method()==='GET'?route.continue():route.abort();
  });
  await page.goto(origin+'/#terminal/equities',{waitUntil:'domcontentloaded'});
  const list=page.locator('section[aria-label$="종목 검색 결과"] table').first().locator('xpath=..');
  await page.getByText('TEST49',{exact:true}).waitFor();await pause(300);
  return {context,page,list,errors};
}
const size=list=>list.evaluate(e=>({gutter:e.offsetWidth-e.clientWidth,sideways:e.scrollWidth-e.clientWidth,top:e.scrollTop,rules:document.adoptedStyleSheets.length}));
(async()=>{let server,browser,logs='';
  try{
    server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(PORT)],{env:{...process.env,NODE_ENV:'production',TM26_LOCAL_ONLY:'1',TM26_OLLAMA_URL:'http://127.0.0.1:19',TM26_CALL_TEST_URL:'http://127.0.0.1:19'},stdio:['ignore','pipe','pipe']});
    for(const s of [server.stdout,server.stderr])s.on('data',d=>{logs=(logs+d).slice(-4000)});
    for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error('Test server failed: '+logs);try{if((await fetch(origin)).ok)break;}catch{}await pause(200);}
    browser=await chromium.launch({channel:'chrome',headless:true,ignoreDefaultArgs:['--hide-scrollbars']});
    const mac=await open(browser);assert.equal((await size(mac.list)).rules,0,'맥에는 규칙이 없어야 합니다');assert.deepEqual(mac.errors,[]);await mac.context.close();

    const {page,list,errors}=await open(browser,WINDOWS);
    let now=await size(list);assert.equal(now.gutter,11);assert.equal(now.sideways,0,'막대 때문에 가로 스크롤이 생기면 안 됩니다');
    const box=await list.boundingBox(),bar={x:box.x+box.width-14,y:box.y+2,width:14,height:80},look=()=>page.screenshot({clip:bar});
    await page.mouse.move(5,5);await pause(1000);const hidden=await look();
    await page.mouse.move(box.x+100,box.y+200);await pause(300);const hover=await look();
    assert(!hidden.equals(hover),'마우스를 올리면 막대가 보여야 합니다');
    if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:path.join(shots,'windows-hover.png')});}
    await page.mouse.move(5,5);await pause(300);assert(hidden.equals(await look()),'마우스가 떠나면 막대가 숨어야 합니다');
    await page.mouse.move(box.x+box.width-6,box.y+20);await page.mouse.down();await page.mouse.move(box.x+box.width-6,box.y+220,{steps:5});await page.mouse.up();
    now=await size(list);assert(now.top>200,'막대를 마우스로 끌 수 있어야 합니다');

    await page.goto('about:blank');await page.goto(origin+'/#terminal/research',{waitUntil:'domcontentloaded'});
    const frame=await (await page.waitForSelector('iframe[title$="본문"]')).contentFrame();await frame.waitForSelector('h1');
    assert.equal(await frame.evaluate(()=>innerWidth-document.documentElement.clientWidth),11,'보고서 본문도 같은 막대여야 합니다');
    await page.goto(origin+'/screener/view#home',{waitUntil:'domcontentloaded'});
    assert.equal(await page.evaluate(()=>document.adoptedStyleSheets.length),1,'스크리너 화면도 같은 규칙을 써야 합니다');
    assert.deepEqual(errors,[]);console.log('PASS windows scrollbar');
  }finally{await browser?.close();if(server&&server.exitCode===null){server.kill();await once(server,'exit');}}
})().catch(e=>{console.error(e);process.exitCode=1});
