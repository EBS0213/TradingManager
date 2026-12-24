// Run after npm run build: node --env-file=.env.local tests/equity-scroll-smoke.cjs [screenshot folder]
// 종목 화면 왼쪽 열이 끝까지 스크롤되는지 Chrome과 WebKit(맥 앱과 같은 엔진)에서 확인한다.
// TM26_SCROLL_URL을 주면 서버를 띄우지 않고 그 주소를 읽기만 한다. 종목 자료는 모두 가짜 응답이다.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {chromium,webkit}=require('playwright-core');
const PORT=8797,origin=process.env.TM26_SCROLL_URL||`http://127.0.0.1:${PORT}`,shots=process.argv[2];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const day=i=>new Date(Date.UTC(2025,0,1)+i*864e5).toISOString().slice(0,10);
const candles=Array.from({length:500},(_,i)=>({time:day(i),open:1000+i,high:1020+i,low:990+i,close:1010+i,value:1010+i,volume:1e5}));
const row={symbol:'111111',name:'스크롤시험',kind:'stock',securityType:'CS',price:1509,currency:'KRW',changePercent:1,change:15,volume:1e5,asOf:day(499),status:'delayed',exchange:'KOSPI'};
const item={...row,previousClose:1494,open:1500,high:1520,low:1490,candles,history:candles,fundamentals:{high52:1520},profile:{exchange:'KOSPI'}};
const score={ok:true,market:'KR',symbol:row.symbol,stamp:'2026-12-24 14:03 스크리닝 결과',row:{종합점수:83,통과개수:8,RS:97,판정:'통과',실적판정:'충족',점수내역:'[16,14,6,12,12,6,6,8,3]'}};
const news={ok:true,items:Array.from({length:40},(_,i)=>({title:`시험 기사 ${i+1}`,url:`https://example.com/${i}`,day:'2026-12-24',time:'10:00'}))};
async function visit(browser,width,height){
  const page=await browser.newPage({viewport:{width,height}});page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{try{localStorage.setItem('tm26_first_run_tour','done')}catch{}});
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url()),json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
    if(url.pathname==='/api/terminal/equities')return url.searchParams.has('symbol')?json({item}):json({items:Array.from({length:50},(_,i)=>i?{...row,symbol:String(111111+i),name:`시험${i}`}:row),total:50,matched:50,page:1,pageSize:50,status:'delayed',source:'test'});
    if(url.pathname==='/api/screener/latest')return json(score);
    if(url.pathname==='/api/stocknews')return json(news);
    if(url.pathname==='/api/local/tour')return json({ok:true,show:false});
    return route.request().method()==='GET'?route.continue():route.abort();
  });
  await page.goto(origin+'/#terminal/equities',{waitUntil:'domcontentloaded'});
  await page.getByLabel('조회 시장').selectOption('KR');
  await page.getByRole('heading',{name:row.name,exact:true}).waitFor();
  return {page,errors};
}
const column=page=>page.evaluateHandle(()=>document.querySelector('[role=tabpanel]').parentElement);
async function open(page,name){await page.getByRole('tab',{name,exact:true}).click();await pause(900);const col=await column(page);await col.evaluate(e=>{e.scrollTop=0});return col;}
// 내용이 잘린 칸이 없고, 마우스가 어디에 있든 휠로 마지막 내용까지 내려가는지 본다.
async function reachesEnd(page,name,where){
  const col=await open(page,name);
  const clipped=await col.evaluate(e=>[...e.querySelectorAll('section')].filter(s=>getComputedStyle(s).overflowY==='hidden'&&s.scrollHeight>s.clientHeight+3).map(s=>s.querySelector('h2')?.textContent));
  assert.deepEqual(clipped,[],`${name}: 잘린 칸`);
  assert(await col.evaluate(e=>e.scrollHeight>e.clientHeight+20),`${name}: 스크롤할 내용이 있어야 합니다`);
  for(const selector of where){
    // 첫 화면 아래에 있는 칸은 윗부분이 보일 만큼만 내린 뒤 그 위에서 굴린다.
    await col.evaluate((e,q)=>{e.scrollTop=0;const r=e.querySelector(q).getBoundingClientRect(),v=e.getBoundingClientRect();if(r.top>v.bottom-120)e.scrollTop=r.top-v.bottom+200;},selector);await pause(100);
    const box=await page.locator(selector).first().boundingBox(),view=await col.evaluate(e=>{const r=e.getBoundingClientRect();return {top:r.top,bottom:r.bottom}});
    const top=Math.max(box.y,view.top),bottom=Math.min(box.y+box.height,view.bottom);assert(bottom-top>40,`${name}: ${selector}이 화면에 보여야 합니다`);
    await page.mouse.move(box.x+box.width*.4,(top+bottom)/2);
    for(let i=0;i<12;i++){await page.mouse.wheel(0,400);await pause(60);}
    const left=await col.evaluate(e=>e.scrollHeight-e.clientHeight-e.scrollTop);
    assert(left<3,`${name}: ${selector} 위에서 휠을 굴려도 끝까지 내려가지 않습니다 (남은 높이 ${left})`);
  }
}
async function check(label,launch){
  const browser=await launch();
  try{
    for(const [width,height] of [[1710,1112],[1280,800]]){
      const {page,errors}=await visit(browser,width,height);
      await reachesEnd(page,'트레이딩',['[aria-label$="트레이딩 점수"]',...(height>1000?['[aria-label$="가격 차트"]']:[])]);
      if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:path.join(shots,`scroll-${label}-${width}.png`)});}
      await reachesEnd(page,'뉴스',['article']);
      await reachesEnd(page,'개요',['[aria-label$="가격 차트"]']);
      // ⌘/Ctrl+휠 확대는 그대로다: 보이는 봉 수가 줄고 화면은 움직이지 않는다.
      const col=await open(page,'개요'),chart=page.locator('[aria-label$="가격 차트"]').first(),box=await chart.boundingBox();
      const bars=()=>page.getByText(/\d+ \/ [\d,]+봉/).first().innerText();const before=await bars();
      await page.mouse.move(box.x+box.width*.4,box.y+120);await page.keyboard.down('Control');for(let i=0;i<4;i++){await page.mouse.wheel(0,-240);await pause(80);}await page.keyboard.up('Control');await pause(300);
      assert(parseInt(await bars())<parseInt(before),`Ctrl+휠 확대: ${before} → ${await bars()}`);
      assert.equal(await col.evaluate(e=>e.scrollTop),0);
      // 오른쪽 종목 목록은 따로 스크롤된다.
      const table=page.locator('section[aria-label$="종목 검색 결과"] table').first(),tb=await table.boundingBox();
      await page.mouse.move(tb.x+tb.width/2,tb.y+150);await page.mouse.wheel(0,300);await pause(300);
      assert(await table.evaluate(e=>e.parentElement.scrollTop)>0,'종목 목록 스크롤');assert.equal(await col.evaluate(e=>e.scrollTop),0);
      assert.deepEqual(errors,[]);await page.close();
    }
    // 작은 창(한 열)에서는 페이지 전체가 스크롤된다. 차트 위에서도 움직인다.
    const {page}=await visit(browser,800,900);await open(page,'트레이딩');
    const chart=page.locator('[aria-label$="가격 차트"]').first();await chart.scrollIntoViewIfNeeded();
    const spot=()=>chart.evaluate(e=>e.getBoundingClientRect().top);await page.evaluate(()=>{const e=document.querySelector('[aria-label$="가격 차트"]');e.scrollIntoView({block:'center'})});await pause(200);
    const from=await spot(),box=await chart.boundingBox();await page.mouse.move(box.x+box.width*.4,450);await page.mouse.wheel(0,-300);await pause(400);
    assert(await spot()>from+50,'작은 창에서 차트 위 휠로 페이지가 움직여야 합니다');
    await page.close();console.log(label,'통과');
  }finally{await browser.close();}
}
(async()=>{let server,logs='';
  try{
    if(!process.env.TM26_SCROLL_URL){
      server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(PORT)],{env:{...process.env,NODE_ENV:'production',TM26_LOCAL_ONLY:'1',TM26_OLLAMA_URL:'http://127.0.0.1:19',TM26_CALL_TEST_URL:'http://127.0.0.1:19'},stdio:['ignore','pipe','pipe']});
      for(const s of [server.stdout,server.stderr])s.on('data',d=>{logs=(logs+d).slice(-4000)});
      for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error('Test server failed: '+logs);try{if((await fetch(origin)).ok)break;}catch{}await pause(200);}
    }
    const engines=[['chrome',()=>chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})]];
    const cache=path.join(os.homedir(),'Library/Caches/ms-playwright'),kit=(fs.existsSync(cache)?fs.readdirSync(cache):[]).filter(n=>/^webkit-\d+$/.test(n)).sort().at(-1);
    if(kit)engines.push(['webkit',()=>webkit.launch({executablePath:path.join(cache,kit,'pw_run.sh')})]);else console.log('WebKit이 없어 Chrome만 확인합니다');
    const failed=(await Promise.allSettled(engines.map(([n,l])=>check(n,l)))).map((r,i)=>r.reason&&`${engines[i][0]}: ${r.reason.message}`).filter(Boolean);
    assert.deepEqual(failed,[]);console.log('PASS equity scroll');
  }finally{if(server&&server.exitCode===null){server.kill();await once(server,'exit');}}
})().catch(e=>{console.error(e);process.exitCode=1});
