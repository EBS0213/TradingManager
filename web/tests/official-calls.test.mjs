import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterCheck,afterFailure,createRoicClient,currentKey,nextCheck,pickTicker,recentCalls,removeKey,saveKey,shouldRecheck,transcriptText,upstream,withEvent} from '../lib/terminal/roic.mjs'
import {groundedPoints,numbersIn,numbersMatch,sections,splitParagraphs,translateParagraph,validTranslation} from '../lib/terminal/call-gemma.mjs'

const HOUR=3_600_000
test('the key is kept in a private file, the environment wins, and it is sent only as a header',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tm-roic-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  assert.equal(currentKey(root,{}).key,null)
  saveKey(root,' test-key-12345 ')
  assert.deepEqual(currentKey(root,{}),{key:'test-key-12345',source:'saved'})
  if(process.platform!=='win32')assert.equal(fs.statSync(path.join(root,'data/roic.json')).mode&0o777,0o600)
  assert.deepEqual(currentKey(root,{ROIC_API_KEY:'env-key-12345'}),{key:'env-key-12345',source:'env'})
  for(const bad of ['','short','has space in it','줄바꿈\n키입니다123'])assert.throws(()=>saveKey(root,bad))
  let seen
  const client=createRoicClient({getKey:()=>'test-key-12345',env:{},fetcher:async(url,init)=>{seen={url,init};return Response.json({data:[]})}})
  await client.get('company-events',{identifier:'NASDAQ:AAPL'})
  assert.equal(seen.url,'https://api.roic.ai/v3.0.0/company-events?identifier=NASDAQ%3AAAPL')
  assert.equal(seen.init.headers.Authorization,'Bearer test-key-12345')
  removeKey(root);assert.equal(currentKey(root,{}).key,null)
  assert.equal(upstream('api.roic.ai',{TM26_CALL_TEST_URL:'http://evil.example:80'}),'https://api.roic.ai')
})
test('no 60 second window holds more than five requests and Retry-After is obeyed',async()=>{
  let clock=0,status=200;const sent=[]
  const client=createRoicClient({getKey:()=>'k',env:{},now:()=>clock,fetcher:async()=>{sent.push(clock);return new Response('{}',{status,headers:{'retry-after':'90'}})}})
  for(;clock<300_000;clock+=500)if(!client.readyIn())await client.get('x')
  for(const start of sent)assert(sent.filter(at=>at>=start&&at<start+60_000).length<=5)
  await assert.rejects(async()=>{await client.get('x');await client.get('x')},{kind:'limit'})
  clock+=20_000;status=429
  await assert.rejects(client.get('x'),{kind:'limit'});assert.equal(client.readyIn(),90_000)
  for(const [code,kind] of [[401,'key'],[402,'plan'],[404,'missing'],[500,'server']]){clock+=4e6;status=code;await assert.rejects(client.get('x'),{kind})}
})
test('only the exact US listed company is used and transcript ids come from the list',()=>{
  const row=(symbol,extra={})=>({symbol,name:symbol,exchange:symbol.split(':')[0],type:'stock',status:'listed',listing_country_code:'US',is_primary:true,...extra})
  const data=[row('NYSE:BRK.A'),row('NYSE:BRK.B',{name:'Berkshire'}),row('LSE:BRKB',{listing_country_code:'GB'})]
  assert.deepEqual(pickTicker({data},'BRK-B'),{symbol:'NYSE:BRK.B',name:'Berkshire'})
  assert.equal(pickTicker({data},'BRK'),null)
  assert.equal(pickTicker({data:[row('NYSE:SPY',{type:'fund'})]},'SPY'),null)
  const event=(quarter,date,transcripts,symbol='NASDAQ:TEST')=>({symbol,fiscal_year:2026,fiscal_quarter:quarter,release_date:date,transcripts})
  const calls=recentCalls({data:[event(1,'2026-04-20',[{id:'trraw_1'}]),event(3,'2026-10-20',[{id:'tredit_3'},{id:'trraw_3',language:'en'}]),event(2,'2026-07-20',[]),event(3,'2026-10-21',[{id:'trraw_x'}],'NASDAQ:OTHER')]},'NASDAQ:TEST')
  assert.deepEqual(calls.map(call=>[call.quarter,call.id]),[[3,'trraw_3'],[2,null]])
  const text='word '.repeat(200)
  assert.equal(transcriptText({id:'trraw_3',fiscal_year:2026,fiscal_quarter:3,text},calls[0]),text)
  assert.throws(()=>transcriptText({id:'trraw_3',fiscal_year:2026,fiscal_quarter:2,text},calls[0]))
})
test('calls are checked only after an announcement, six times at growing intervals',()=>{
  assert.equal(nextCheck({}),0)
  let state=afterCheck({},[{id:'a',date:'2026-07-20'}],Date.parse('2026-08-01'))
  assert.equal(nextCheck(state),null)
  assert.equal(withEvent(state,'2026-07-21'),state)
  state=withEvent(state,'2026-10-20')
  const times=[]
  for(let at;(at=nextCheck(state))!==null;){times.push((at-Date.parse('2026-10-20T23:00:00Z'))/HOUR);state=afterCheck(state,[{id:'a',date:'2026-07-20'}],at)}
  assert.deepEqual(times,[0,6,18,42,90,186])
  const found=afterCheck(withEvent({...state,tries:0},'2026-10-22'),[{id:'b',date:'2026-10-22'}],Date.parse('2026-10-23'))
  assert.equal(nextCheck(found),null)
})
test('failures stop after a few retries and reopening a page does not add requests',()=>{
  let state={},now=0
  const waits=[]
  for(let i=0;i<5;i++){state=afterFailure(state,'server',now);waits.push(state.retryAt?(state.retryAt-now)/60_000:null)}
  assert.deepEqual(waits,[5,15,45,135,null])
  assert.equal(nextCheck(afterFailure({},'missing',5)),null)
  const checked=afterCheck({},[{id:'a',date:'2026-10-20'}],Date.parse('2026-10-21'))
  assert.equal(shouldRecheck({},1),true);assert.equal(shouldRecheck({retryAt:99},1),false)
  assert.equal(shouldRecheck(checked,Date.parse('2026-11-30')),false)
  assert.equal(shouldRecheck(checked,Date.parse('2027-01-20')),true)
})
test('splitting keeps every word of the transcript',()=>{
  const text=('Revenue grew 12% to $1.25 billion. Mr. Smith will now speak. '.repeat(60)+'\n\nShort part.').trim()
  const parts=splitParagraphs(text)
  assert(parts.length>3&&parts.every(part=>part.length<=1200))
  assert.equal(parts.join(' '),text.replace(/\s+/g,' '))
  assert.equal(sections(parts).join(' ').replace(/\n/g,' '),parts.join(' '))
  assert(splitParagraphs('x'.repeat(50)+' '+'word '.repeat(900)).every(part=>part.length<=1200))
})
test('Korean and English quantities are compared by value',()=>{
  assert.deepEqual(numbersIn('1조 2,345억 달러와 12억 5,000만, 3만 5,000개, 10억 달러 2026년'),[1.2345e12,1.25e9,35000,1e9,2026])
  assert.deepEqual(numbersIn("$1.25 billion, 30 million, 50 basis points, FY26, 10-K, $3B, Q3"),[1.25e9,3e7,50,2026,10,3e9,3])
  const pairs=[['Revenue was $1.25 billion, up 12%.','매출은 12억 5,000만 달러로 12% 늘었습니다.'],['We hired 25,000 people in the third quarter.','3분기에 2만 5천 명을 채용했습니다.'],
    ['Twenty-five stores opened in March.','3월에 25개 매장을 열었습니다.'],['Guidance is $30 million to $35 million.','가이던스는 3,000만~3,500만 달러입니다.'],['About two hundred million users.','약 2억 명의 이용자입니다.']]
  for(const [english,korean] of pairs)assert(numbersMatch(english,korean),english)
  assert(!numbersMatch('Revenue was $1.25 billion.','매출은 125억 달러였습니다.'))
  assert(!numbersMatch('Revenue was $1.25 billion, up 12%.','매출은 12억 5,000만 달러였습니다.'))
  assert(!numbersMatch('Revenue grew.','매출이 8% 늘었습니다.'))
  assert(!validTranslation('Revenue was strong across every region this year.','Revenue was strong across every region this year.'))
})
test('a translation that fails twice is dropped, and summary points need a verbatim quote',async()=>{
  const replies=['매출은 5억 달러입니다.','매출은 12억 5,000만 달러로 강했습니다.'],prompts=[]
  const fetcher=async(_,init)=>{prompts.push(JSON.parse(init.body));return Response.json({message:{content:replies.shift()||'매출은 9억 달러입니다.'}})}
  const source='Revenue was $1.25 billion and strong.'
  assert.equal(await translateParagraph(source,{model:'m',fetcher,env:{}}),'매출은 12억 5,000만 달러로 강했습니다.')
  assert.equal(await translateParagraph(source,{model:'m',fetcher,env:{}}),null)
  assert.equal(prompts.length,4)
  const point=(korean,quote,topic='실적')=>({topic,korean,quote}),good=point('매출은 12억 5,000만 달러였습니다.','Revenue was $1.25 billion and strong.')
  const raw=JSON.stringify({points:[good,point('매출은 20억 달러였습니다.',good.quote),point('이익이 늘었습니다.','Profit increased a lot during the year.'),point('좋습니다.',good.quote,'기타')]})
  assert.deepEqual(groundedPoints(raw,'Hello. Revenue was  $1.25 billion and strong. Bye.'),[good])
  assert.deepEqual(groundedPoints('not json','x'),[])
})
