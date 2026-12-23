// logo.svg에서 앱 아이콘과 브라우저 아이콘을 만듭니다: node desktop/logo/make-icons.cjs (macOS, Chrome 필요)
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const {chromium}=require(path.join(root,'web/node_modules/playwright-core'));
const source=fs.readFileSync(path.join(__dirname,'logo.svg'),'utf8');
// 작은 크기에서는 선을 굵게 해야 모양이 남습니다.
const stroke=size=>size<=16?11:size<=32?10:size<=48?9:8;
const draw=(size,{square=false,view='0 0 100 100'}={})=>source.replace('viewBox="0 0 100 100"',`viewBox="${view}" width="${size}" height="${size}"`)
  .replace('stroke-width="8"',`stroke-width="${stroke(size)}"`).replace('rx="22.5"',square?'':'rx="22.5"');
// macOS 규격: 1024 가운데 824가 그림이고 나머지는 바깥 여백입니다.
const inset=100*100/824,MAC_VIEW=`${-inset} ${-inset} ${100+2*inset} ${100+2*inset}`;
const wordmark=color=>`<div style="display:flex;align-items:center;gap:34px;width:977px;height:216px;font:700 98px 'Helvetica Neue';letter-spacing:-3px;color:${color}">${draw(190,{view:'12 12 76 76'}).replace(/<rect[^>]*>/,'').replace('stroke-width="8"','stroke-width="10"')}<span>TradingManager</span></div>`;

(async()=>{
  const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
  const set=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'tm-icons-')),'AppIcon.iconset');fs.mkdirSync(set);
  try{
    const save=async(file,width,height,html)=>{
      // 크기를 바꾸며 재사용하면 이전 그림이 겹쳐 찍힐 수 있어 매번 새 화면을 씁니다.
      const page=await browser.newPage({viewport:{width,height}});
      await page.setContent(`<style>body{margin:0}svg{display:block;flex:none}</style>${html}`);
      await page.screenshot({path:file,omitBackground:true});
      await page.close();
    };
    for(const point of [16,32,128,256,512])for(const scale of [1,2]){
      const size=point*scale;
      await save(path.join(set,`icon_${point}x${point}${scale===2?'@2x':''}.png`),size,size,draw(size,{view:MAC_VIEW}));
    }
    execFileSync('iconutil',['-c','icns',set,'-o',path.join(root,'desktop/AppIcon.icns')]);
    await save(path.join(root,'web/app/icon.png'),32,32,draw(32));
    await save(path.join(root,'web/app/apple-icon.png'),180,180,draw(180,{square:true}));
    await save(path.join(root,'web/public/screener/logo.png'),977,216,wordmark('#111'));
    await save(path.join(root,'web/public/screener/logo-dark.png'),977,216,wordmark('#f5f5f5'));
  }finally{await browser.close();fs.rmSync(path.dirname(set),{recursive:true,force:true})}
})().catch(error=>{console.error(error);process.exitCode=1});
