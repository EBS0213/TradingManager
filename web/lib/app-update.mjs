// 새 버전 확인. 공개 저장소의 main 최신 커밋을 보고, 이 운영체제의 자동 검사를 통과한 것만 알린다.
// 내려받기와 설치는 desktop/updater.py 가 하고, 여기서는 이용자가 누른 뒤에만 그 도구를 시작한다.
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {venvPython} from './local-ai.mjs'

const REPO='EBS0213/TradingManager',SHA=/^[0-9a-f]{40}$/
export const CHECK_EVERY=6*3600_000, PENDING_EVERY=3600_000, MANUAL_GAP=30_000

/** 시험할 때만 이 컴퓨터의 가짜 서버로 바꾼다. 다른 주소는 받지 않는다. */
export function apiBase(env=process.env){
  const test=env.TM26_UPDATE_TEST_URL||''
  if(!test)return 'https://api.github.com'
  if(!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(test))throw Error('TM26_UPDATE_TEST_URL은 시험용 로컬 주소만 쓸 수 있습니다.')
  return test+'/api'
}
const readJson=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return null}}

/** 설치 상태: 업데이트할 수 있는 폴더인지, 지금 어떤 커밋인지. */
export function installation(root,platform=process.platform){
  const has=name=>fs.existsSync(path.join(root,name))
  if(has('.git'))return {sha:null,blocked:'개발용 폴더(git)에서는 업데이트하지 않습니다.'}
  const marker=platform==='win32'?'data/windows-install.json':platform==='darwin'?'data/macos-install.json':null
  if(!marker||!has(marker))return {sha:null,blocked:'설치 프로그램으로 설치한 폴더가 아니어서 업데이트할 수 없습니다.'}
  let sha=''
  try{sha=fs.readFileSync(path.join(root,'web/.next/TM26_VERSION'),'utf8').trim()}catch{}
  if(!SHA.test(sha))return {sha:null,blocked:'지금 설치된 버전을 알 수 없습니다. README의 첫 업데이트 방법으로 한 번 업데이트하면 다음부터 여기에서 확인할 수 있습니다.'}
  return {sha,blocked:null}
}

async function github(route,{fetcher,env}){
  const response=await fetcher(`${apiBase(env)}/repos/${REPO}/${route}`,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15_000),
    headers:{Accept:'application/vnd.github+json','User-Agent':'TradingManager'}})
  if(response.status===403||response.status===429){
    const reset=Number(response.headers.get('x-ratelimit-reset'))*1000
    throw Object.assign(Error('GitHub 확인 횟수 한도에 걸렸습니다. 나중에 다시 확인합니다.'),{retryAt:reset>Date.now()?Math.min(reset,Date.now()+6*3600_000):Date.now()+3600_000})
  }
  if(!response.ok)throw Error('GitHub에서 새 버전을 확인하지 못했습니다.')
  return response.json()
}
/** 병합된 PR의 제목. 병합 커밋은 본문 첫 줄에, 스쿼시 병합은 제목에 있다. */
export function changeTitle(message=''){
  const [first,...rest]=message.split('\n')
  if(/^Merge pull request #\d+ /.test(first))return rest.find(line=>line.trim())?.trim().slice(0,200)||null
  return /^(.+) \(#\d+\)$/.exec(first)?.[1].slice(0,200)||null
}
/** 'passed' | 'waiting' | 'failed'. 맥은 깃허브의 맥이 부족해 취소된 검사를 실패로 보지 않는다. */
export function checksState(runs,platform){
  const latest=name=>runs.filter(run=>run.name===name&&run.app?.slug==='github-actions').sort((a,b)=>b.id-a.id)[0]
  // 'windows'는 반드시 있어야 하고, 'windows-update' 같은 나머지 윈도우 검사도 모두 통과해야 한다.
  const windows=new Set(['windows',...runs.map(run=>run.name).filter(name=>name?.startsWith('windows-'))])
  const one=(run,allowed)=>!run||run.status!=='completed'?'waiting':allowed.includes(run.conclusion)?'passed':'failed'
  const states=[...[...windows].map(name=>one(latest(name),['success'])),...(platform==='darwin'?[one(latest('macos'),['success','cancelled','neutral','skipped','stale'])]:[])]
  return states.includes('failed')?'failed':states.includes('waiting')?'waiting':'passed'
}
export async function findUpdate(installed,{fetcher=fetch,env=process.env,platform=process.platform}={}){
  const commits=await github('commits?sha=main&per_page=100',{fetcher,env}),sha=commits?.[0]?.sha
  if(!SHA.test(sha||''))throw Error('GitHub에서 새 버전을 확인하지 못했습니다.')
  if(sha===installed)return {state:'latest',sha,changes:[]}
  const checks=await github(`commits/${sha}/check-runs?per_page=100`,{fetcher,env})
  const at=commits.findIndex(row=>row.sha===installed)
  const changes=(at<0?commits:commits.slice(0,at)).map(row=>changeTitle(row.commit?.message)).filter(Boolean)
  const passed=checksState(checks.check_runs||[],platform)
  return {state:passed==='passed'?'available':passed,sha,changes:changes.slice(0,20),more:Math.max(0,changes.length-20),complete:at>=0}
}

const alive=pid=>{try{process.kill(pid,0);return true}catch(error){return error.code==='EPERM'}}
/** desktop/updater.py 가 남긴 진행 상태. 도구가 사라졌는데 진행 중으로 남아 있으면 끊긴 것이다. */
export function progress(root,isAlive=alive){
  const run=readJson(path.join(root,'.update/status.json'))
  if(!run)return null
  const {state,step,detail,error,startedAt,stepAt,finishedAt,sha,from,keptEdits}=run
  const cut=state==='running'&&!isAlive(run.pid)
  return {state:cut?'failed':state,step,detail,startedAt,stepAt,finishedAt,sha,from,keptEdits:keptEdits||[],error:cut?'업데이트가 중간에 끊겼습니다. 다시 시도하세요.':error||null}
}

export function createUpdater({root,fetcher=fetch,env=process.env,platform=process.platform,now=Date.now,start=spawn,isAlive=alive}){
  const file=path.join(root,'data/app-update.json')
  let checking=null,starting=0
  const load=()=>({auto:true,later:null,seen:null,checkedAt:0,retryAt:0,result:null,error:null,...readJson(file)})
  const save=values=>{const next={...load(),...values},temp=file+'.tmp';fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(temp,JSON.stringify(next));fs.renameSync(temp,file);return next}
  const running=()=>progress(root,isAlive)?.state==='running'||now()-starting<15_000

  async function lookup(){
    const {sha,blocked}=installation(root,platform)
    if(blocked)return
    try{save({result:await findUpdate(sha,{fetcher,env,platform}),checkedAt:now(),retryAt:0,error:null})}
    catch(error){save({checkedAt:now(),retryAt:error.retryAt||0,error:error.retryAt||/^GitHub/.test(error.message)?error.message:'인터넷에 연결되지 않아 새 버전을 확인하지 못했습니다.'})}
  }
  const check=()=>checking||=lookup().finally(()=>{checking=null})
  return {
    view(){
      const saved=load(),{sha,blocked}=installation(root,platform),run=progress(root,isAlive)
      const result=!saved.result||!sha?null:saved.result.sha===sha?{state:'latest',sha,changes:[]}:saved.result
      return {ok:true,installed:sha,blocked,auto:saved.auto,checkedAt:saved.checkedAt||null,error:saved.error,result,
        notify:result?.state==='available'&&saved.later!==result.sha,run:run?(run.finishedAt&&run.finishedAt===saved.seen?null:run):now()-starting<15_000?{state:'running',step:'download',detail:'',startedAt:null,stepAt:null,finishedAt:null,sha:null,from:sha,keptEdits:[],error:null}:null}
    },
    async check(){const saved=load();if(now()<saved.retryAt||now()-saved.checkedAt<MANUAL_GAP)return;await check()},
    async tick(){
      const saved=load(),wait=saved.error||saved.result?.state==='waiting'?PENDING_EVERY:CHECK_EVERY
      if(saved.auto&&!running()&&now()>=saved.retryAt&&now()-saved.checkedAt>=wait)await check()
    },
    setAuto:enabled=>save({auto:enabled}),
    later:sha=>save({later:sha}),
    seen:()=>save({seen:progress(root,isAlive)?.finishedAt||null}),
    async install(sha){
      const {blocked}=installation(root,platform)
      if(blocked)throw Error(blocked)
      if(running())throw Error('업데이트가 이미 진행 중입니다.')
      // 화면이 보여 준 커밋이 지금도 최신이고 검사를 통과한 상태인지 누른 순간에 다시 확인한다.
      starting=now()
      try{
        await check()
        const saved=load()
        if(saved.error)throw Error(saved.error)
        if(typeof sha!=='string'||saved.result?.state!=='available'||saved.result.sha!==sha)throw Error('그 사이 새 버전이 바뀌었습니다. 내용을 다시 확인하고 눌러 주세요.')
        fs.mkdirSync(path.join(root,'.update'),{recursive:true})
        fs.rmSync(path.join(root,'.update/status.json'),{force:true})
        const child=start(venvPython(root,platform),[path.join(root,'desktop/updater.py'),'prepare','--root',root,'--sha',sha],{cwd:root,detached:true,windowsHide:true,stdio:'ignore',env:{...env,PYTHONUTF8:'1'}})
        await new Promise((done,fail)=>{child.once('spawn',done);child.once('error',()=>fail(Error('업데이트 도구를 시작하지 못했습니다.')))})
        child.unref()
      }catch(error){starting=0;throw error}
    },
  }
}

const KEY=Symbol.for('tm26.appUpdate')
export const appUpdater=()=>globalThis[KEY]||=createUpdater({root:path.resolve(process.cwd(),'..')})
export function startUpdateChecks(){
  if(process.env.TM26_LOCAL_ONLY!=='1'||globalThis[KEY]?.timer)return
  const updater=appUpdater(),tick=()=>updater.tick().catch(error=>console.error('[업데이트 확인]',error.message))
  updater.timer=setInterval(tick,15*60_000);updater.timer.unref()
  setTimeout(tick,30_000).unref()
}
