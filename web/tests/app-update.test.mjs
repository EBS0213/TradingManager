import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {EventEmitter} from 'node:events'
import {CHECK_EVERY,PENDING_EVERY,apiBase,changeTitle,checksState,createUpdater,findUpdate,installation,progress} from '../lib/app-update.mjs'

const A='a'.repeat(40),B='b'.repeat(40),C='c'.repeat(40)
const commit=(sha,message)=>({sha,commit:{message}})
const COMMITS=[commit(C,'Merge pull request #17 from x/y\n\n둘째 변경'),commit('d'.repeat(40),'작업 커밋'),commit(B,'첫째 변경 (#16)'),commit(A,'Merge pull request #15 from x/z\n\n예전 변경')]
const run=(name,conclusion,status='completed',id=1)=>({id,name,status,conclusion,app:{slug:'github-actions'}})
function github(checks,commits=COMMITS,seen=[]){
  return async(url,options)=>{seen.push([url,options]);return Response.json(url.includes('/check-runs')?{check_runs:checks}:commits)}
}
function install(t,sha=A,marker='data/windows-install.json'){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tm-update-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  for(const [name,text] of [[marker,'{}'],['web/.next/TM26_VERSION',sha]]){fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});fs.writeFileSync(path.join(root,name),text)}
  return root
}

test('only a version whose Windows check passed is offered, with the merged changes since the installed one',async()=>{
  const seen=[],found=await findUpdate(A,{fetcher:github([run('windows','success')],COMMITS,seen),env:{},platform:'win32'})
  assert.deepEqual(found,{state:'available',sha:C,changes:['둘째 변경','첫째 변경'],more:0,complete:true})
  for(const [url,options] of seen){
    assert.match(url,/^https:\/\/api\.github\.com\/repos\/EBS0213\/TradingManager\//)
    assert.deepEqual(Object.keys(options.headers).sort(),['Accept','User-Agent']);assert.equal(options.headers['User-Agent'],'TradingManager')
  }
  const state=async(checks,platform='win32')=>(await findUpdate(A,{fetcher:github(checks),env:{},platform})).state
  assert.equal(await state([]),'waiting')
  assert.equal(await state([run('windows',null,'in_progress')]),'waiting')
  assert.equal(await state([run('windows','failure')]),'failed')
  assert.equal(await state([run('windows','cancelled')]),'failed')
  assert.equal(await findUpdate(C,{fetcher:github([]),env:{}}).then(value=>value.state),'latest')
})
test('on a Mac a cancelled macOS check is accepted and a failed one is not',()=>{
  const windows=run('windows','success')
  assert.equal(checksState([windows,run('macos','cancelled')],'darwin'),'passed')
  assert.equal(checksState([windows,run('macos','failure')],'darwin'),'failed')
  assert.equal(checksState([windows,run('macos',null,'queued')],'darwin'),'waiting')
  assert.equal(checksState([windows,run('macos','failure')],'win32'),'passed')
  assert.equal(checksState([run('windows','failure'),run('windows','success','completed',2)],'win32'),'passed')
  assert.equal(checksState([windows,run('windows-update','failure')],'win32'),'failed')
  assert.equal(checksState([windows,run('windows-update',null,'queued')],'win32'),'waiting')
  assert.equal(checksState([run('windows-update','success')],'win32'),'waiting')
  assert.equal(checksState([{...windows,app:{slug:'someone-else'}}],'win32'),'waiting')
})
test('titles come from merge and squash commits only',()=>{
  assert.equal(changeTitle('Merge pull request #1 from a/b\n\n제목\n\n본문'),'제목')
  assert.equal(changeTitle('제목 (#2)\n\n본문'),'제목');assert.equal(changeTitle('작업 커밋'),null)
})
test('a development folder, an unmarked folder and an unknown version are never updated',t=>{
  const root=install(t)
  assert.deepEqual(installation(root,'win32'),{sha:A,blocked:null})
  assert.match(installation(root,'darwin').blocked,/설치 프로그램으로/)
  assert.match(installation(root,'linux').blocked,/설치 프로그램으로/)
  fs.writeFileSync(path.join(root,'web/.next/TM26_VERSION'),'unknown')
  assert.match(installation(root,'win32').blocked,/버전을 알 수 없습니다/)
  fs.writeFileSync(path.join(root,'.git'),'gitdir: x')
  assert.match(installation(root,'win32').blocked,/개발용/)
})
test('checks run a few times a day, stop when switched off, and wait for the GitHub limit',async t=>{
  const root=install(t),seen=[];let time=1e12,fetcher=github([run('windows','success')],COMMITS,seen)
  const updater=createUpdater({root,platform:'win32',env:{},now:()=>time,fetcher:(...args)=>fetcher(...args)})
  await updater.tick();assert.equal(seen.length,2);assert.equal(updater.view().notify,true)
  time+=CHECK_EVERY-1;await updater.tick();assert.equal(seen.length,2)
  time+=1;await updater.tick();assert.equal(seen.length,4)
  updater.later(C);assert.equal(updater.view().notify,false);assert.equal(updater.view().result.state,'available')
  updater.setAuto(false);time+=CHECK_EVERY;await updater.tick();assert.equal(seen.length,4)
  updater.setAuto(true)
  fetcher=async()=>{throw new TypeError('fetch failed')}
  await updater.tick();assert.match(updater.view().error,/인터넷/);assert.equal(updater.view().result.state,'available')
  let calls=0;fetcher=async()=>{calls++;return new Response('{}',{status:403,headers:{'x-ratelimit-reset':String((time+PENDING_EVERY*2)/1000)}})}
  time+=PENDING_EVERY;await updater.tick();assert.equal(calls,1);assert.match(updater.view().error,/한도/)
  time+=PENDING_EVERY;await updater.tick();await updater.check();assert.equal(calls,1)
})
test('pressing update re-checks GitHub, then starts the fixed local tool with that commit only',async t=>{
  const root=install(t),started=[];let checks=[run('windows','success')],time=1e12
  const start=(...args)=>{started.push(args);const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child}
  const updater=createUpdater({root,platform:'win32',env:{},now:()=>time,start,isAlive:()=>true,fetcher:(...args)=>github(checks)(...args)})
  for(const sha of [undefined,B,'https://example.com/x.zip'])await assert.rejects(updater.install(sha),/바뀌었습니다/)
  checks=[run('windows','failure')];await assert.rejects(updater.install(C),/바뀌었습니다/)
  assert.equal(started.length,0)
  checks=[run('windows','success')];await updater.install(C)
  assert.equal(started[0][0],path.win32.join(root,'.venv','Scripts','python.exe'))
  assert.deepEqual(started[0][1].slice(1),['prepare','--root',root,'--sha',C]);assert.equal(started[0][2].shell,undefined)
  assert.equal(updater.view().run.state,'running');await assert.rejects(updater.install(C),/이미 진행 중/)
  time+=20_000;fs.writeFileSync(path.join(root,'.update/status.json'),JSON.stringify({state:'running',step:'build',pid:1}))
  await assert.rejects(updater.install(C),/이미 진행 중/)
  fs.writeFileSync(path.join(root,'.git'),'');await assert.rejects(updater.install(C),/개발용/)
  assert.equal(started.length,1)
})
test('a tool that disappeared is reported as cut off, and a finished run can be dismissed',t=>{
  const root=install(t),updater=createUpdater({root,platform:'win32',env:{},isAlive:()=>false}),file=path.join(root,'.update/status.json')
  assert.equal(progress(root),null)
  fs.mkdirSync(path.dirname(file));fs.writeFileSync(file,JSON.stringify({state:'running',step:'build',pid:1}))
  assert.equal(updater.view().run.state,'failed');assert.match(updater.view().run.error,/끊겼습니다/)
  fs.writeFileSync(file,JSON.stringify({state:'done',step:'verify',pid:1,finishedAt:'2026-12-27T00:00:00Z'}))
  assert.equal(updater.view().run.state,'done');updater.seen();assert.equal(updater.view().run,null)
})
test('the test address accepts this computer only',()=>{
  assert.equal(apiBase({}),'https://api.github.com');assert.equal(apiBase({TM26_UPDATE_TEST_URL:'http://127.0.0.1:81'}),'http://127.0.0.1:81/api')
  for(const value of ['https://example.com','http://127.0.0.1.example.com','http://127.0.0.1:80/x'])assert.throws(()=>apiBase({TM26_UPDATE_TEST_URL:value}))
})
test('the route refuses requests that did not come from the app screen',()=>{
  const route=fs.readFileSync(new URL('../app/api/app-update/route.js',import.meta.url),'utf8')
  assert.match(route,/headers\.get\('origin'\)!==requestOrigin\(request\)/);assert.match(route,/TM26_LOCAL_ONLY!=='1'/);assert.match(route,/adminUser\(\)/)
})
