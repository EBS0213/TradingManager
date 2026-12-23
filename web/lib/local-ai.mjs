// 이 컴퓨터의 Ollama 상태를 읽고, 이용자가 확인한 모델만 내려받습니다.
// Ollama를 설치하거나 켜고 끄지 않습니다. 모델 설정은 workers/local_ai.py 와 같은 파일·순서를 씁니다.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DEFAULT_MODEL='gemma4:12b'
// 용량은 2026-12-23 Ollama 라이브러리 기준입니다. 컴퓨터에 따라 받는 파일이 달라 범위로 적습니다.
export const CHOICES=[
  {name:'gemma4:12b',label:'정확도 우선',size:'7.7~8.0GB',bytes:8.0e9},
  {name:'gemma4:e4b',label:'작은 모델',size:'6.6~9.5GB',bytes:9.5e9},
]
const MARGIN=2e9
const NAME=/^[A-Za-z0-9][\w.:/-]{0,119}$/
const valid=value=>typeof value==='string'&&NAME.test(value)?value:null
const settingFile=root=>path.join(root,'data','local-ai.json')

export function ollamaUrl(env=process.env){
  return /^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(env.TM26_OLLAMA_URL||'')?env.TM26_OLLAMA_URL:'http://127.0.0.1:11434'
}
export function currentModel(root,env=process.env){
  const fixed=valid(env.TM26_CHAT_MODEL)
  if(fixed)return {model:fixed,source:'env'}
  try{
    const saved=valid(JSON.parse(fs.readFileSync(settingFile(root),'utf8')).model)
    if(saved)return {model:saved,source:'saved'}
  }catch{}
  return {model:DEFAULT_MODEL,source:'default'}
}
export function saveModel(root,model){
  const file=settingFile(root),temp=`${file}.${process.pid}.tmp`
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(temp,JSON.stringify({model}))
  fs.renameSync(temp,file)
}
/** 실행 파일이 있는지만 봅니다. 실행하지 않습니다. */
export function ollamaInstalled({env=process.env,platform=process.platform,home=os.homedir(),exists=fs.existsSync}={}){
  const windows=platform==='win32',join=windows?path.win32.join:path.posix.join
  const known=windows?[env.LOCALAPPDATA&&join(env.LOCALAPPDATA,'Programs','Ollama','ollama.exe')]
    :['/Applications/Ollama.app',join(home,'Applications/Ollama.app'),'/opt/homebrew/bin/ollama','/usr/local/bin/ollama','/usr/bin/ollama']
  const onPath=(env.PATH||env.Path||'').split(windows?';':':').filter(Boolean).map(dir=>join(dir,windows?'ollama.exe':'ollama'))
  return [...known,...onPath].some(file=>file&&exists(file))
}
export const hasModel=(names,model)=>names.includes(model)||(!model.includes(':')&&names.includes(`${model}:latest`))

export async function installedModels({env=process.env,fetcher=fetch}={}){
  try{
    const response=await fetcher(ollamaUrl(env)+'/api/tags',{cache:'no-store',signal:AbortSignal.timeout(2500)})
    if(!response.ok)return null
    // 문장 비교 전용(임베딩) 모델은 번역이나 대화를 할 수 없습니다.
    return ((await response.json()).models||[]).filter(row=>valid(row.name)&&!/embed|bert/i.test(`${row.name} ${row.details?.family||''}`))
      .map(row=>({name:row.name,bytes:Number(row.size)||null}))
  }catch{return null}
}
export async function localAiStatus({root,env=process.env,fetcher=fetch,isInstalled=ollamaInstalled}){
  const models=await installedModels({env,fetcher}),current=currentModel(root,env)
  const state=!models?(isInstalled({env})?'stopped':'missing'):hasModel(models.map(row=>row.name),current.model)?'ready':'no-model'
  return {state,...current,models:models||[],choices:CHOICES.map(({name,label,size})=>({name,label,size}))}
}

/** 모델 저장 폴더가 있는 디스크의 여유 공간. 알 수 없으면 null. */
export async function freeBytes(env=process.env,home=os.homedir()){
  let folder=env.OLLAMA_MODELS||path.join(home,'.ollama','models')
  while(!fs.existsSync(folder)&&path.dirname(folder)!==folder)folder=path.dirname(folder)
  try{const disk=await fs.promises.statfs(folder);return disk.bavail*disk.bsize}catch{return null}
}

const GB=value=>(value/1e9).toFixed(1)+'GB'
/** 한 번에 하나만 내려받습니다. 화면을 닫아도 이어지고, 취소하면 Ollama가 받은 부분을 남겨 둡니다. */
export function createPuller({env=process.env,fetcher=fetch,space=freeBytes,onDone=()=>{},idleMs=120_000}={}){
  let job=null,controller=null
  async function run(current,signal,touch){
    const layers=new Map()
    const response=await fetcher(ollamaUrl(env)+'/api/pull',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:current.model,stream:true}),signal})
    if(!response.ok||!response.body)throw new Error('내려받기를 시작하지 못했습니다.')
    let rest='',success=false
    const read=line=>{
      if(!line.trim())return
      const row=JSON.parse(line)
      if(row.error)throw new Error(/no space/i.test(row.error)?'디스크 공간이 부족합니다.':'Ollama가 모델을 내려받지 못했습니다. 인터넷 연결과 Ollama 버전을 확인하세요.')
      if(row.digest&&row.total)layers.set(row.digest,[Math.min(row.completed||0,row.total),row.total])
      if(row.status==='success')success=true
      current.completed=0;current.total=0
      for(const [done,total] of layers.values()){current.completed+=done;current.total+=total}
      current.phase=/verif|writing|manifest$/.test(row.status||'')&&layers.size?'verifying':'downloading'
    }
    const decoder=new TextDecoder()
    for await(const chunk of response.body){
      touch();rest+=decoder.decode(chunk,{stream:true})
      const lines=rest.split('\n');rest=lines.pop();lines.forEach(read)
    }
    read(rest)
    if(!success)throw new Error('내려받기가 중간에 끊겼습니다. 다시 시도하면 이어서 받습니다.')
  }
  return {
    get:()=>job&&{...job},
    cancel(){if(job?.state!=='running')return false;job.state='cancelled';controller.abort();return true},
    async start(model){
      const choice=CHOICES.find(row=>row.name===model)
      if(!choice)throw new Error('내려받을 수 있는 모델이 아닙니다.')
      if(job?.state==='running')throw new Error('이미 내려받는 중입니다.')
      const current=job={model,state:'running',phase:'downloading',completed:0,total:0,error:null}
      const own=controller=new AbortController()
      const free=await space(env)
      if(current.state!=='running')return
      if(free!==null&&free<choice.bytes+MARGIN){
        current.state='failed';current.error=`디스크 여유 공간이 부족합니다. ${GB(choice.bytes+MARGIN)} 이상 필요하고 지금은 ${GB(free)}입니다.`
        return
      }
      let timer
      const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>own.abort(),idleMs);timer.unref?.()}
      touch()
      current.finished=run(current,own.signal,touch).then(()=>{if(current.state==='running'){onDone(model);current.state='done'}})
        .catch(error=>{if(current.state==='running'){current.state='failed';current.error=own.signal.aborted?'응답이 없어 중단했습니다. 다시 시도하면 이어서 받습니다.':error.name==='TypeError'?'Ollama에 연결하지 못했습니다.':error.message}})
        .finally(()=>clearTimeout(timer))
      Object.defineProperty(current,'finished',{enumerable:false})
    },
    wait:()=>job?.finished,
  }
}
export function venvPython(root,platform=process.platform){
  return platform==='win32'?path.win32.join(root,'.venv','Scripts','python.exe'):path.posix.join(root,'.venv','bin','python')
}
