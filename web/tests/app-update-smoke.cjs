// Run after npm run build: node tests/app-update-smoke.cjs [screenshot folder]
// 업데이트 알림과 설정 화면을 가짜 응답으로 확인한다. 실제로 내려받거나 설치하지 않는다.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {chromium}=require('playwright-core');
const PORT=8798,origin=`http://127.0.0.1:${PORT}`,shots=process.argv[2],pause=ms=>new Promise(r=>setTimeout(r,ms));
const A='a'.repeat(40),B='b'.repeat(40);
const fresh=()=>({ok:true,installed:A,blocked:null,auto:true,checkedAt:Date.now(),error:null,notify:true,run:null,result:{state:'available',sha:B,changes:['윈도우 스크롤 막대를 맥과 같은 모양으로 맞춘다','트레이딩 평가 기준 표시, 한국 정규장 종가 적용'],more:0,complete:true}});
(async()=>{let server,browser,logs='';
  try{
    server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(PORT)],{env:{...process.env,NODE_ENV:'production',TM26_LOCAL_ONLY:'1',DATABASE_URL:'',TM26_OLLAMA_URL:'http://127.0.0.1:19',TM26_CALL_TEST_URL:'http://127.0.0.1:19',TM26_UPDATE_TEST_URL:'http://127.0.0.1:19'},stdio:['ignore','pipe','pipe']});
    for(const s of [server.stdout,server.stderr])s.on('data',d=>{logs=(logs+d).slice(-4000)});
    for(let i=0;;i++){if(server.exitCode!==null||i>100)throw Error('Test server failed: '+logs);try{if((await fetch(origin)).ok)break;}catch{}await pause(200);}
    browser=await chromium.launch({...(process.env.TEST_CHROME_PATH?{executablePath:process.env.TEST_CHROME_PATH}:{channel:'chrome'}),headless:true});
    const page=await (await browser.newContext({viewport:{width:1280,height:900}})).newPage(),errors=[],sent=[];
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
    let state=fresh(),down=false,loads=0;
    page.on('load',()=>{loads++});
    await page.route('**/api/**',route=>{
      const request=route.request(),url=new URL(request.url()),json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
      if(url.pathname==='/api/app-update'){
        if(down)return route.abort('connectionrefused');
        if(request.method()==='POST'){
          const body=request.postDataJSON();sent.push(body);
          if(body.action==='later')state.notify=false;
          if(body.action==='seen')state.run=null;
          if(body.action==='auto')state.auto=body.enabled;
          if(body.action==='install')state.run={state:'running',step:'download',detail:'12MB 받음',error:null,finishedAt:null,keptEdits:[]};
        }
        return json(state);
      }
      if(url.pathname==='/api/local/tour')return json({ok:true,show:false});
      if(url.pathname==='/api/auth/me')return json({ok:true,signedIn:true,local:true,admin:true,email:'local@tm26.invalid'});
      return route.fulfill({status:503,contentType:'application/json',body:'{"error":"시험"}'});
    });
    const shot=async name=>{if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:path.join(shots,name+'.png')});}};
    await page.goto(origin+'/#terminal/overview',{waitUntil:'domcontentloaded'});
    const notice=page.getByRole('complementary',{name:'업데이트 알림'}),panel=page.getByRole('region',{name:'프로그램 업데이트'});
    await notice.getByText('새 버전이 있습니다').waitFor();await notice.getByText('외 1건').waitFor();await shot('notice');
    assert.deepEqual(sent,[],'보기만 해서는 아무 요청도 보내지 않아야 합니다');
    await notice.getByText('자세히').click();await panel.getByText('윈도우 스크롤 막대를').waitFor();await notice.waitFor({state:'detached'});await shot('panel');
    const open=hash=>page.evaluate(value=>{location.hash=value},hash);
    await open('#terminal/overview');await notice.getByRole('button',{name:'나중에'}).click();await notice.waitFor({state:'detached'});await open('#terminal/admin');
    await panel.getByRole('button',{name:'업데이트',exact:true}).click();assert.equal(sent.some(b=>b.action==='install'),false,'한 번 더 확인한 뒤에만 시작해야 합니다');
    await shot('confirm');await panel.getByRole('button',{name:'시작',exact:true}).click();
    await panel.getByText('12MB 받음').waitFor();assert.deepEqual(sent.at(-1),{action:'install',sha:B});await shot('running');
    await open('#terminal/overview');await notice.getByText('1/4').waitFor();state.run={...state.run,step:'restart'};await notice.getByText('4/4').waitFor();
    down=true;await notice.getByText('저절로 다시 열립니다').waitFor();await open('#terminal/admin');await panel.getByText('다시 시작하는 중…').waitFor();await shot('restarting');
    const before=loads;down=false;state={...fresh(),installed:B,notify:false,result:{state:'latest',sha:B,changes:[]},run:{state:'done',step:'verify',error:null,finishedAt:'x',keptEdits:[]}};
    await panel.getByText('최신 버전을 쓰고 있습니다').waitFor();await pause(1000);assert.equal(loads,before+1,'끝나면 화면을 한 번 다시 열어야 합니다');await shot('done');
    await open('#terminal/overview');await notice.getByText('업데이트 완료').waitFor();await notice.getByRole('button',{name:'닫기'}).click();await notice.waitFor({state:'detached'});
    state={...fresh(),run:{state:'rolledback',step:'rollback',error:'새 버전이 정상으로 열리지 않았습니다.',finishedAt:'y',keptEdits:[]}};
    await page.reload();await notice.getByText('업데이트 실패').waitFor();await shot('failed');await open('#terminal/admin');await panel.getByText('지금은 이전 버전이며 기록은 그대로입니다').waitFor();
    state={...fresh(),installed:null,notify:false,result:null,blocked:'지금 설치된 버전을 알 수 없습니다.'};
    await page.reload();await panel.getByText('버전을 알 수 없습니다').waitFor();assert.equal(await panel.getByRole('button').count(),0);
    assert.deepEqual(errors,[]);console.log('PASS app update');
  }finally{await browser?.close();if(server&&server.exitCode===null){server.kill();await once(server,'exit');}}
})().catch(e=>{console.error(e);process.exitCode=1});
