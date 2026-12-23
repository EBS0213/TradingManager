// Read-only browser check of the header search: node tests/global-search-smoke.cjs [origin] [screenshot folder]
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright-core');
const origin=process.argv[2]||'http://127.0.0.1:8766',shots=process.argv[3];
(async()=>{
  const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  try{
    const page=await (await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:2})).newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/#terminal/equities');
    const box=page.getByRole('combobox',{name:'종목 또는 기능 검색'}),options=page.getByRole('listbox',{name:'종목 검색 결과'}).getByRole('option'),market=page.getByLabel('조회 시장'),quote=page.locator('[aria-label="선택 종목 시세"]');
    await market.waitFor();
    const shows=async(symbol,value)=>{
      await page.waitForFunction(([symbol,value])=>document.querySelector('[aria-label="조회 시장"]')?.value===value&&document.querySelector('[aria-label="선택 종목 시세"]')?.textContent.includes(symbol),[symbol,value],{timeout:40000});
    };
    for(const name of ['autocorrect','autocapitalize','spellcheck'])assert(['off','none','false'].includes(await box.getAttribute(name)),name);
    for(const [term,file] of [['a','a'],['RFHIC','rfhic'],['삼성','samsung']]){
      await box.fill(term);await options.first().waitFor({timeout:60000});await page.waitForTimeout(500);
      const count=await options.count();assert(count>0&&count<=50);console.log(term,count,(await options.first().innerText()).replace(/\n/g,' '));
      if(shots)await page.screenshot({path:path.join(shots,`search-${file}.png`)});
    }
    await box.press('Escape');assert.equal(await options.count(),0);
    await page.getByRole('button',{name:'검색어 지우기'}).click();assert.equal(await box.inputValue(),'');

    // The selected market must not limit the header search.
    for(const [from,terms,symbol,to] of [['US',['RFHIC','rfhic','Rfhic','218410'],'218410','KR'],['US',['삼성전자'],'005930','KR'],['KR',['AAPL','Apple'],'AAPL','US']])for(const term of terms){
      await page.goto(origin+'/#terminal/news');await page.goto(origin+'/#terminal/equities');await market.waitFor();await market.selectOption(from);
      await box.fill(term);await box.press('Enter');await shows(symbol,to);console.log(from,term,'->',to,symbol);
    }
    // Back restores the earlier market; searching the same stock again reopens it.
    await page.getByRole('button',{name:'뒤로 가기'}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="조회 시장"]')?.value==='KR');
    await page.getByRole('button',{name:'앞으로 가기'}).click();await shows('AAPL','US');
    await market.selectOption('KR');await box.fill('AAPL');await box.press('Enter');await shows('AAPL','US');
    // Arrow keys and the mouse choose a specific row; ETFs open the ETF screen.
    await box.fill('삼성');await page.waitForTimeout(500);await box.press('ArrowDown');await box.press('ArrowDown');
    assert.equal(await options.nth(1).getAttribute('aria-selected'),'true');
    await box.fill('069500');await options.filter({hasText:'069500'}).first().click();await page.waitForURL('**/#terminal/etfs');await shows('069500','KR');
    // Enter that only confirms a Korean syllable must not search.
    await box.fill('삼');await box.dispatchEvent('keydown',{key:'Enter',keyCode:229,isComposing:true});assert.equal(await box.inputValue(),'삼');
    await box.fill('없는종목이름');await page.getByText('한국과 미국 목록 모두에',{exact:false}).waitFor();await box.press('Enter');assert.equal(await box.inputValue(),'없는종목이름');
    await page.getByRole('button',{name:'닫기',exact:true}).click();assert.equal(await page.getByRole('listbox',{name:'종목 검색 결과'}).count(),0);
    await box.fill('뉴스');await box.press('Enter');await page.waitForURL('**/#terminal/news');
    await box.fill('코스피');await box.press('Enter');await page.waitForURL('**/#terminal/overview');
    // The lower search stays inside the chosen market.
    await page.goto(origin+'/#terminal/equities');await market.selectOption('KR');const lower=page.getByRole('searchbox').first();
    for(const term of ['Rfhic','rfhic','RFHIC','218410']){await lower.fill(term);await shows('218410','KR');}
    assert.deepEqual(errors,[]);console.log('PASS');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
