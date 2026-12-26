import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
const run=userAgent=>{
 const listeners=[],document={adoptedStyleSheets:[],documentElement:{}},window={}
 class CSSStyleSheet{replaceSync(text){this.text=text}}
 vm.runInNewContext(read('public/windows-scrollbar.js'),{navigator:{userAgent},document,window,CSSStyleSheet,addEventListener:name=>listeners.push(name),setTimeout,clearTimeout})
 return {document,window,listeners}
}
test('scrollbar rules are added on Windows only, so the Mac keeps its overlay scrollbars',()=>{
 for(const ua of ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15','Mozilla/5.0 (X11; Linux x86_64) Chrome/147.0.0.0']){
  const {document,window,listeners}=run(ua)
  assert.equal(document.adoptedStyleSheets.length,0);assert.equal(window.tmWindowsScrollbar,undefined);assert.deepEqual(listeners,[])
 }
 for(const tail of ['Chrome/147.0.0.0 Safari/537.36','Chrome/147.0.0.0 Safari/537.36 Edg/147.0.0.0']){
  const {document,window,listeners}=run('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) '+tail)
  assert.equal(document.adoptedStyleSheets.length,1);assert.equal(document.adoptedStyleSheets[0].text,window.tmWindowsScrollbar);assert.deepEqual(listeners,['scroll'])
 }
})
test('both the app and the embedded screener load the same scrollbar file before first paint',()=>{
 for(const file of ['app/layout.js','public/screener/app.html'])assert.match(read(file),/<script src="\/windows-scrollbar\.js"/)
})
