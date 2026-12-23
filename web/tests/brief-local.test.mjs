import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {once} from 'node:events'
import {askOllama,cleanArticle,compactFacts,createBriefWriter,currentSlot,dueSlot,unsupportedNumbers,writeBrief} from '../lib/brief-local.mjs'

const facts={slot:'close',day:'2026-12-23',errors:[],scout:{x:1},kr:[{name:'코스피',price:4105.93,diff:-12.4,rate:-0.31,거래대금_억:123456,수급_억:{외국인:-2345}}],
  world:[],headlines:[{제목:'수출 7.5% 증가',언론사:'가',url:'https://example.com/98765'}],예정지표:[{날짜:'2026-12-24',시각:'21:30',지표:'GDP',예상:'2.1%'}]}
const kst=text=>Date.parse(text+'+09:00')
const good='코스피는 4,105.93으로 0.31% 내렸고 외국인은 2,345억원을 팔았다. 수출은 7.5% 늘었다. '.repeat(12)

test('numbers in the article must exist in the facts',()=>{
  assert.deepEqual(unsupportedNumbers(good,facts),[])
  assert.deepEqual(unsupportedNumbers('거래대금은 12조 3,456억원, S&P500과 나스닥100, 24일 밤 9시 30분 GDP 예상 2.1%',facts),[])
  assert.deepEqual(unsupportedNumbers('코스피는 4,200.10으로 3.3% 올랐다',facts),['4,200.10','3.3'])
  assert.deepEqual(unsupportedNumbers('외국인은 2,345만원',facts),['2,345만'])
})
test('compact facts stay under the limit and keep market figures',()=>{
  const big={...facts,headlines:Array.from({length:60},(_,i)=>({제목:'제목'.repeat(40)+i,url:'u'})),텔레그램:Array.from({length:40},()=>({요지:'가'.repeat(300),본문:'나'.repeat(900)}))}
  const out=compactFacts(big)
  assert(JSON.stringify(out).length<=7000)
  assert.deepEqual(out.kr,facts.kr);assert.equal(out.scout,undefined);assert(out.headlines.length>1&&out.텔레그램.length>1)
})
test('markdown becomes plain bold text and other tags are removed',()=>{
  assert.equal(cleanArticle('## 증시\n**코스피** <a href="x">하락</a>\n- 항목'),'<b>증시</b>\n<b>코스피</b> 하락\n· 항목')
})
const run=(answers,extra={})=>{const saved=[],prompts=[];return {saved,prompts,done:writeBrief({slot:'close',gather:async()=>facts,prompt:()=>({system:'s',prompt:'p'}),model:'m',
  assemble:(slot,f,text,writer,meta)=>({slot,day:f.day,text,meta}),save:async item=>{saved.push(item);return true},ask:async r=>{prompts.push(r.prompt);return answers.shift()},...extra})}}
test('a wrong number is retried once and then refused without saving',async()=>{
  const fixed=run([good+' 9,999.99',good]);assert.deepEqual(await fixed.done,{day:'2026-12-23',slot:'close'})
  assert.equal(fixed.saved.length,1);assert.match(fixed.prompts[1],/9,999\.99/);assert.deepEqual(fixed.saved[0].meta,{provider:'ollama',model:'m'})
  const bad=run([good+' 9,999.99',good+' 8,888.88']);await assert.rejects(bad.done,/자료에 없는 숫자.*8,888\.88/);assert.equal(bad.saved.length,0)
  const short=run(['짧다','짧다']);await assert.rejects(short.done,/저장하지 않았습니다/);assert.equal(short.saved.length,0)
  const empty=run([],{gather:async()=>({kr:[],world:[],headlines:[]})});await assert.rejects(empty.done,/받지 못해/);assert.equal(empty.prompts.length,0)
})
test('the paid writer gets the full facts and no local rules',async()=>{
  const seen=[];const job=run([],{paid:async r=>{seen.push(r.prompt);return good}});await job.done
  assert.deepEqual(seen,['p']);assert.equal(job.saved[0].meta.provider,'anthropic')
})
test('one brief at a time',async()=>{
  let finish;const writer=createBriefWriter(()=>new Promise((_,reject)=>{finish=reject}))
  const first=writer.start('am');assert.equal(writer.start('am'),null)
  finish(new Error('사유'));await first
  assert.equal(writer.get().state,'failed');assert.equal(writer.get().error,'사유')
})
test('automatic slots: weekdays, within an hour, once',()=>{
  assert.equal(dueSlot([],kst('2026-12-23T07:59')),null)
  assert.deepEqual(dueSlot([],kst('2026-12-23T08:00')),{day:'2026-12-23',slot:'am'})
  assert.equal(dueSlot([{day:'2026-12-23',slot:'am'}],kst('2026-12-23T08:10')),null)
  assert.equal(dueSlot([],kst('2026-12-23T09:00')),null)
  assert.equal(dueSlot([],kst('2026-12-23T16:30')).slot,'close');assert.equal(dueSlot([],kst('2026-12-23T23:59')).slot,'pm')
  assert.equal(dueSlot([],kst('2026-12-26T08:00')),null)
  assert.equal(currentSlot(kst('2026-12-23T03:00')),'am');assert.equal(currentSlot(kst('2026-12-23T13:00')),'mid');assert.equal(currentSlot(kst('2026-12-26T13:00')),'pm')
})
test('Ollama errors and cut-off answers are refused',async t=>{
  let answer={message:{content:'글'}},status=200,body
  const server=http.createServer(async(q,r)=>{body='';for await(const c of q)body+=c;r.writeHead(status).end(JSON.stringify(answer))})
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.listening&&server.close())
  const env={TM26_OLLAMA_URL:`http://127.0.0.1:${server.address().port}`},ask=()=>askOllama({model:'m',system:'s',prompt:'p',env})
  assert.equal(await ask(),'글');assert.equal(JSON.parse(body).options.num_ctx,16384)
  answer={message:{content:'글'},done_reason:'length'};await assert.rejects(ask(),/끊겨/)
  status=500;await assert.rejects(ask(),/500/)
  // 닫은 가짜 서버의 주소를 그대로 씁니다. 형식이 틀린 주소는 실제 Ollama로 바뀝니다.
  server.closeAllConnections();await new Promise(done=>server.close(done));await assert.rejects(ask(),/응답하지 않습니다/)
})
