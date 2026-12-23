import test from 'node:test'
import assert from 'node:assert/strict'
import {liveQuote,liveQuotes,candidateCodes,symbolOk} from '../lib/terminal/live-quotes-data.mjs'
const row={symbolCode:'ANT',closePriceRaw:'148.50',compareToPreviousClosePriceRaw:'-6.57',fluctuationsRatioRaw:'-4.24',openPriceRaw:'150.56',highPriceRaw:'150.71',lowPriceRaw:'136.66',accumulatedTradingVolumeRaw:'229609570',localTradedAt:'2026-12-21T16:00:00-05:00',marketStatus:'CLOSE',delayTime:0,
  overMarketPriceInfo:{tradingSessionType:'AFTER_MARKET',overMarketStatus:'OPEN',overPrice:'147.60',compareToPreviousClosePrice:'-0.90',fluctuationsRatio:'-0.61',localTradedAt:'2026-12-21T17:20:54-05:00'}}
test('live quote keeps price, change, previous close and trade time from one response',()=>{
  const q=liveQuote(row)
  assert.equal(q.price,148.5);assert.equal(q.change,-6.57);assert.equal(q.changePercent,-4.24);assert.equal(q.previousClose,155.07)
  assert.equal(q.asOf,'2026-12-21T16:00:00-05:00');assert.equal(q.delayMinutes,0);assert.equal(q.extended.session,'after');assert.equal(q.extended.price,147.6)
})
test('incomplete rows are dropped instead of mixing old and new values',()=>{
  assert.equal(liveQuote({...row,localTradedAt:null}),null)
  assert.equal(liveQuote({...row,fluctuationsRatioRaw:''}),null)
  assert.equal(liveQuote({...row,closePriceRaw:'0'}),null)
  assert.deepEqual(Object.keys(liveQuotes({datas:[row,{...row,symbolCode:'ZZZ'}]},['ANT'])),['ANT'])
})
test('symbols are validated and exchange code candidates cover NASDAQ, NYSE and ARCA',()=>{
  assert.deepEqual(candidateCodes('SOXL'),['SOXL','SOXL.O','SOXL.K'])
  assert.ok(symbolOk('BRK.B'));assert.equal(symbolOk('../x'),false);assert.equal(symbolOk('aapl'),false)
})
