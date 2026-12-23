import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createPuller,currentModel,freeBytes,hasModel,localAiStatus,ollamaInstalled,ollamaUrl,saveModel,venvPython} from '../lib/local-ai.mjs'

const temp=t=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'tm-ai-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root}
const tags=(...names)=>async()=>Response.json({models:names.map(name=>({name,size:8e9,details:{family:'gemma4'}}))})
const down=async()=>{throw new TypeError('fetch failed')}
const lines=(...rows)=>new Response(rows.map(row=>JSON.stringify(row)+'\n').join(''))
const plenty=async()=>1e12

test('the model comes from the environment, then the saved choice, then the default',t=>{
  const root=temp(t)
  assert.deepEqual(currentModel(root,{}),{model:'gemma4:12b',source:'default'})
  saveModel(root,'gemma4:e4b')
  assert.deepEqual(currentModel(root,{}),{model:'gemma4:e4b',source:'saved'})
  assert.deepEqual(currentModel(root,{TM26_CHAT_MODEL:'mine:7b'}),{model:'mine:7b',source:'env'})
  fs.writeFileSync(path.join(root,'data/local-ai.json'),'{"model":"--bad; rm"}')
  assert.equal(currentModel(root,{}).source,'default')
})
test('each state is told apart without starting anything',async t=>{
  const root=temp(t),status=(fetcher,installed)=>localAiStatus({root,env:{},fetcher,isInstalled:()=>installed}).then(value=>value.state)
  assert.equal(await status(down,false),'missing')
  assert.equal(await status(down,true),'stopped')
  assert.equal(await status(tags('other:1b'),true),'no-model')
  assert.equal(await status(tags('gemma4:12b'),true),'ready')
  const listed=await localAiStatus({root,env:{},fetcher:tags('gemma4:12b','nomic-embed-text:latest'),isInstalled:()=>true})
  assert.deepEqual(listed.models.map(row=>row.name),['gemma4:12b'])
  assert.equal(hasModel(['mine:latest'],'mine'),true)
})
test('Windows and macOS locations are recognised',()=>{
  const only=file=>({exists:value=>value===file})
  assert.equal(ollamaInstalled({platform:'win32',env:{LOCALAPPDATA:'C:\\U\\Local'},home:'C:\\U',...only('C:\\U\\Local\\Programs\\Ollama\\ollama.exe')}),true)
  assert.equal(ollamaInstalled({platform:'win32',env:{Path:'C:\\a;D:\\ollama'},home:'C:\\U',...only('D:\\ollama\\ollama.exe')}),true)
  assert.equal(ollamaInstalled({platform:'darwin',env:{},home:'/Users/a',...only('/Applications/Ollama.app')}),true)
  assert.equal(ollamaInstalled({platform:'darwin',env:{},home:'/Users/a',exists:()=>false}),false)
  assert.equal(venvPython('C:\\tm','win32'),'C:\\tm\\.venv\\Scripts\\python.exe')
  assert.equal(venvPython('/tm','darwin'),'/tm/.venv/bin/python')
})
test('only a loopback test address can replace the Ollama address',()=>{
  assert.equal(ollamaUrl({TM26_OLLAMA_URL:'http://127.0.0.1:9999'}),'http://127.0.0.1:9999')
  for(const value of ['http://example.com:11434','http://127.0.0.1:1@evil.com','https://127.0.0.1:1',undefined])assert.equal(ollamaUrl({TM26_OLLAMA_URL:value}),'http://127.0.0.1:11434')
})
test('a confirmed download reports progress and becomes the chosen model only on success',async()=>{
  const done=[],sent=[]
  const pull=createPuller({env:{},space:plenty,onDone:model=>done.push(model),fetcher:async(url,options)=>{sent.push([url,JSON.parse(options.body)]);return lines({status:'pulling manifest'},{status:'pulling a',digest:'a',total:100,completed:40},{status:'pulling b',digest:'b',total:50,completed:50},{status:'pulling a',digest:'a',total:100,completed:100},{status:'success'})}})
  await pull.start('gemma4:e4b');await pull.wait()
  assert.deepEqual(sent,[['http://127.0.0.1:11434/api/pull',{model:'gemma4:e4b',stream:true}]])
  const {state,completed,total}=pull.get();assert.deepEqual({state,completed,total},{state:'done',completed:150,total:150});assert.deepEqual(done,['gemma4:e4b'])
})
test('unknown models, low disk space, errors and cut connections never count as success',async()=>{
  const done=[],make=(fetcher,space=plenty)=>createPuller({env:{},space,fetcher,onDone:model=>done.push(model)})
  let called=0
  await assert.rejects(make(()=>{called++}).start('evil:latest'),/내려받을 수 있는/)
  const small=make(()=>{called++},async()=>3e9);await small.start('gemma4:12b');assert.match(small.get().error,/여유 공간/);assert.equal(called,0)
  for(const [fetcher,message] of [[async()=>lines({error:'pull model manifest: file does not exist'}),/내려받지 못했습니다/],[async()=>lines({error:'write: no space left on device'}),/공간이 부족/],[async()=>lines({status:'pulling a',digest:'a',total:9,completed:3}),/끊겼습니다/],[down,/연결하지 못했습니다/]]){
    const pull=make(fetcher);await pull.start('gemma4:12b');await pull.wait();assert.equal(pull.get().state,'failed');assert.match(pull.get().error,message)
  }
  assert.deepEqual(done,[])
})
test('cancelling closes the Ollama request, and a second download cannot start meanwhile',async()=>{
  let closed=false
  const pull=createPuller({env:{},space:plenty,fetcher:async(url,{signal})=>new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('{"status":"pulling a","digest":"a","total":10,"completed":1}\n'));signal.addEventListener('abort',()=>{closed=true;controller.error(signal.reason)})}}))})
  await pull.start('gemma4:12b');await assert.rejects(pull.start('gemma4:e4b'),/이미/)
  assert.equal(pull.cancel(),true);await pull.wait();assert.equal(closed,true);assert.equal(pull.get().state,'cancelled');assert.equal(pull.cancel(),false)
})
test('a stalled download stops with an explanation',async()=>{
  const pull=createPuller({env:{},space:plenty,idleMs:20,fetcher:async(url,{signal})=>new Promise((resolve,reject)=>{const hold=setTimeout(()=>{},5000);signal.addEventListener('abort',()=>{clearTimeout(hold);reject(signal.reason)})})})
  await pull.start('gemma4:12b');await pull.wait();assert.match(pull.get().error,/응답이 없어/)
})
test('free space is read from the nearest existing folder',async t=>{
  assert.ok(await freeBytes({OLLAMA_MODELS:path.join(temp(t),'not','made','yet')})>0)
})
