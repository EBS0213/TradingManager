import test from 'node:test'
import assert from 'node:assert/strict'
import {highlightParts,isIndexTerm,searchEntry,searchSecurities,securityPage} from '../lib/terminal/security-search.mjs'

const kr=(symbol,name,marketCap,kind='stock',exchange='KOSPI')=>searchEntry({symbol,name,marketCap,kind,exchange},'KR')
const us=(symbol,name,marketCap,kind='stock',exchange='Q')=>searchEntry({symbol,name,marketCap,kind,exchange},'US')
const entries=[kr('218410','RFHIC',2e12,'stock','KOSDAQ'),kr('005935','삼성전자우',1e14),kr('005930','삼성전자',5e14),kr('0126Z0','삼성에피스홀딩스',1e13),kr('000660','SK하이닉스',4e14),
  kr('069500','KODEX 200',2e13,'etf'),us('AAPL','Apple Inc. - Common Stock',4e12),us('APLE','Apple Hospitality REIT, Inc. Common Stock',3e9,'stock','N'),us('A','Agilent Technologies, Inc. Common Stock',4e10,'stock','N'),
  us('AA','Alcoa Corporation Common Stock',1e10,'stock','N'),us('SPY','State Street SPDR S&P 500 ETF Trust',null,'etf','P'),us('NVDA','NVIDIA Corporation - Common Stock',4e12)]
const codes=q=>searchSecurities(entries,q).map(item=>item.symbol)

test('one search finds both markets regardless of case and spaces',()=>{
  for(const q of ['RFHIC','rfhic','Rfhic',' rfhic ','218410'])assert.deepEqual(searchSecurities(entries,q),[{symbol:'218410',name:'RFHIC',market:'KR',kind:'stock',exchange:'코스닥'}])
  assert.equal(codes('sk 하이닉스')[0],'000660')
  assert.deepEqual(searchSecurities(entries,'aapl')[0],{symbol:'AAPL',name:'Apple Inc.',market:'US',kind:'stock',exchange:'나스닥'})
})
test('exact, then prefix, then contained matches, larger companies first',()=>{
  assert.deepEqual(codes('a').slice(0,4),['A','AAPL','AA','APLE'])
  assert.deepEqual(codes('삼성'),['005930','005935','0126Z0'])
  assert.deepEqual(codes('apple'),['AAPL','APLE'])
  assert.equal(codes('삼성전자')[0],'005930')
  assert.deepEqual(codes('500').slice(0,2),['069500','SPY'])
})
test('nothing is invented for empty or unknown input, and suffix words do not match',()=>{
  for(const q of ['','  ','없는종목이름','commonstock'])assert.deepEqual(codes(q),[])
  assert.equal(searchSecurities(entries,'s',2).length,2)
  assert.equal(us('X','X',1,'stock','?').exchange,'미국')
})
test('ETFs open the ETF screen; stocks and ETNs open the equity screen',()=>{
  assert.equal(securityPage({kind:'etf'}),'etfs');assert.equal(securityPage({kind:'stock'}),'equities');assert.equal(securityPage({kind:'etn'}),'equities')
})
test('index names still open the dashboard without catching index products',()=>{
  for(const key of ['kospi','kosdaq','nasdaq','sp500','dow'])assert.equal(isIndexTerm(key),true)
  assert.equal(isIndexTerm('kodexkosdaq150'),false)
})
test('every matching part is highlighted and symbols are treated literally',()=>{
  assert.deepEqual(highlightParts('SK하이닉스','sk 하이'),[{text:'SK하이',match:true},{text:'닉스',match:false}])
  assert.equal(highlightParts('Alcoa','a').filter(part=>part.match).length,2)
  assert.deepEqual(highlightParts('S&P (500)','(5'),[{text:'S&P ',match:false},{text:'(5',match:true},{text:'00)',match:false}])
})
