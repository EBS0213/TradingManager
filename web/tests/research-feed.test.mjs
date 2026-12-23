import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {applyReports,feedEnabled,parseFeedBundle,parseFeedIndex,syncReports} from '../lib/terminal/research-feed.mjs'
const BASE='https://github.com/EBS0213/TradingManager-reports/releases/download/'
const sha=value=>createHash('sha256').update(value).digest('hex')
const item=(change={})=>({key:'r7',code:'AAA',title:'[AAA Corp(AAA) 분석보고서]',body:'<p>본문</p>',report_date:'2026-12-01',
  created_at:'2026-12-01T00:00:00Z',updated_at:null,sha256:'a'.repeat(64),
  pdfs:[{filename:'a.pdf',bytes:3,url:BASE+'research-pdf-2026-12/a.pdf'}],...change})
function feed(items){
  const raw=JSON.stringify({version:1,items}),packed=gzipSync(raw)
  return {packed,index:{version:1,generated_at:'2026-12-01T00:00:00Z',count:items.length,sha256:sha(raw),url:BASE+'research-data/x.json.gz'}}
}
test('verified bundles are accepted; altered or foreign ones are refused',()=>{
  const {packed,index}=feed([item()])
  assert.equal(parseFeedBundle(packed,parseFeedIndex(index))[0].code,'AAA')
  assert.throws(()=>parseFeedBundle(feed([item({body:'다름'})]).packed,index),/검증값/)
  assert.throws(()=>parseFeedIndex({...index,url:'https://example.com/x'}),/형식/)
  const foreign=feed([item({pdfs:[{filename:'a.pdf',url:'javascript:alert(1)'}]})])
  assert.throws(()=>parseFeedBundle(foreign.packed,foreign.index),/형식/)
})
test('an unchanged feed is not downloaded or written again',async()=>{
  const {index}=feed([item()]),urls=[]
  const fetcher=async url=>{urls.push(url);return new Response(JSON.stringify(index))}
  const result=await syncReports({sql:()=>assert.fail('no database access'),ownerId:1,lastSha:index.sha256,fetcher})
  assert.equal(result.unchanged,true);assert.equal(urls.length,1)
})
test('only new and changed reports are written, withdrawn ones are removed',async()=>{
  const calls=[]
  const sql=async(parts)=>{const text=parts.join('?');calls.push(text)
    return text.startsWith('SELECT key')?[{key:'r7',sha:'a'.repeat(64),post_id:1},{key:'r8',sha:'old',post_id:2},{key:'r9',sha:'x',post_id:3}]:[{post_id:4}]}
  const result=await applyReports(sql,1,[item(),item({key:'r8'}),item({key:'r10'})])
  assert.deepEqual(result,{added:1,updated:1,removed:1,skipped:0,total:3})
  assert.equal(calls.length,4)
})
test('the feed can be turned off',()=>{assert.equal(feedEnabled({TM26_RESEARCH_FEED:'0'}),false);assert.equal(feedEnabled({}),true)})
