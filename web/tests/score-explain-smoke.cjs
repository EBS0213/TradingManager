// Run after npm run build: node --env-file=.env.local tests/score-explain-smoke.cjs [스크린샷 폴더] [행 JSON]
// 트레이딩 점수 화면이 기준과 실제 값을 마우스를 올리지 않아도 보여 주고, 좁은 창에서도 잘리지 않는지 확인한다.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {spawn}=require('node:child_process');
const {chromium,webkit}=require('playwright-core');
const PORT=8798,origin=`http://127.0.0.1:${PORT}`,shots=process.argv[2];
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const base={종합점수:57.2,통과개수:5,RS:95,판정:'탈락',실적판정:'충족',감점:5,감점사유:'20일선 +20% 확장 (−5)',점수내역:'[16,14,3,3,4.2,6,1,8,7]',현재가:80000,'50일선':60000,'150일선':58000,'200일선':64000,'200일선_1개월전':62000,저점대비:1.5,고점대비:-.3,EPS증가율:1.2,매출증가율:.5,수급판정:'기관',일중변동5:.065,범위10:.4,고가20근접:-.02,거래량5_50:.65,c1:true,c2:false,c3:true,c4:false,c5:true,c6:true,c7:false,c8:true};
const all={c1:true,c2:true,c3:true,c4:true,c5:true,c6:true,c7:true,c8:true};
const rows=process.argv[3]?JSON.parse(fs.readFileSync(process.argv[3],'utf8')):{
  fail:base,pass:{...base,...all,통과개수:8,판정:'통과',감점:0,감점사유:null},
  nofin:{...base,실적판정:'실적?',EPS증가율:null,매출증가율:null,점수내역:'[8,7,3,3,4.2,6,1,8,7]'},
  us:{...base,...all,통과개수:8,판정:'통과',편입상태:'유지',잔류일:12,수축비:.9,수급판정:'해당없음',점수내역:'[16,14,12,6,2.18,14,8.8,4,1.9]',현재가:320.25,'50일선':310.5,'150일선':290.75,'200일선':280.4,'200일선_1개월전':270.1},
  excluded:{제외사유:'우선주 — 보통주만 봅니다'}};
async function visit(browser,name,row,width,height){
  const market=name.startsWith('us')?'US':'KR',symbol=market==='US'?'TEST':'111111';
  const quote={symbol,name:row.종목명||'점수시험',kind:'stock',securityType:'CS',price:100,currency:market==='US'?'USD':'KRW',changePercent:1,change:1,volume:1,asOf:'2026-12-24',status:'delayed',exchange:'X'};
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:shots?2:1});page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{try{localStorage.setItem('tm26_first_run_tour','done')}catch{}});
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url()),json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
    if(url.pathname==='/api/terminal/equities')return url.searchParams.has('symbol')?json({item:{...quote,history:[],fundamentals:{},profile:{}}}):json({items:[quote],total:1,matched:1,page:1,pageSize:50,status:'delayed',source:'test'});
    if(url.pathname==='/api/screener/latest')return json({ok:true,market,symbol,stamp:'2026-12-24 14:03 스크리닝 결과',row});
    if(url.pathname==='/api/local/tour')return json({ok:true,show:false});
    return route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'});
  });
  await page.goto(origin+'/#terminal/equities',{waitUntil:'domcontentloaded'});
  await page.getByLabel('조회 시장').selectOption(market);
  await page.getByRole('heading',{name:quote.name,exact:true}).waitFor();
  await page.getByRole('tab',{name:'트레이딩',exact:true}).click();
  const panel=page.locator('[aria-label$="트레이딩 점수"]');await panel.locator('dl, p').first().waitFor();await pause(150);
  const text=await panel.innerText();
  if(row.제외사유){assert.match(text,/제외된 종목/);assert(text.includes(row.제외사유));assert.equal(await panel.locator('table').count(),0);}
  else{
    assert.equal(await panel.locator('tbody tr').count(),8);assert.equal(await panel.locator('article').count(),9);
    for(const need of ['순위를 매기는 점수','추세 조건 8가지','52주 최고가보다 −25% 이내','만점'])assert(text.includes(need),`${name}: ${need}`);
    assert(!/NaN|undefined|null/.test(text),name);
    if(row.감점>0)assert(text.includes(`감점 −${row.감점}점`));
  }
  const over=await panel.evaluate(e=>[e,...e.querySelectorAll('*')].filter(x=>x.scrollWidth>x.clientWidth+1&&getComputedStyle(x).display!=='inline'&&x.clientWidth).map(x=>x.tagName+' '+x.textContent.slice(0,40)));
  assert.deepEqual(over,[],`${name} ${width}: 옆으로 넘친 칸`);assert.deepEqual(errors,[]);
  if(shots){fs.mkdirSync(shots,{recursive:true});await panel.screenshot({path:path.join(shots,`score-${name}-${width}.png`)});}
  await page.close();
}
async function check(label,browser){
  try{
    for(const [name,row] of Object.entries(rows).filter(([,row])=>row))for(const width of name==='fail'?[1710,1280,800,390]:[1710,390])await visit(browser,name,row,width,shots?2600:1100);
    console.log(label,'통과');
  }finally{await browser.close();}
}
(async()=>{
  const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(PORT)],{stdio:'ignore',env:process.env});
  try{
    for(let i=0;;i++){try{if((await fetch(origin)).ok)break}catch{}if(i>80)throw new Error('서버가 뜨지 않습니다');await pause(250);}
    const webkitPath=path.join(os.homedir(),'Library/Caches/ms-playwright/webkit-2370/pw_run.sh');
    const jobs=[chromium.launch({channel:'chrome'}).then(b=>check('chrome',b))];
    if(fs.existsSync(webkitPath))jobs.push(webkit.launch({executablePath:webkitPath}).then(b=>check('webkit',b)));
    await Promise.all(jobs);console.log('PASS score explain');
  }finally{server.kill();}
})().catch(error=>{console.error(error);process.exitCode=1;});
