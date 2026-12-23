import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
const root=fileURLToPath(new URL('..',import.meta.url))
const domain=`gui/${process.getuid()}`
const disabledList=spawnSync('launchctl',['print-disabled',domain],{encoding:'utf8'}).stdout||''
const isDisabled=n=>new RegExp('"'+n.replace(/\./g,'\\.')+'" => disabled').test(disabledList)
const required=['com.tm26.local.postgres','com.tm26.local.web']
for(const name of ['com.tm26.local.postgres','com.tm26.local.web','com.tm26.local.screener','com.tm26.local.chat']){
 const file=path.join(os.homedir(),'Library/LaunchAgents',name+'.plist')
 if(!fs.existsSync(file)){
  if(['com.tm26.local.postgres','com.tm26.local.web'].includes(name))throw new Error('로컬 서비스가 설치되지 않았습니다. desktop/install.py를 실행하세요.')
  continue
 }
 if(isDisabled(name)&&!required.includes(name)){console.log('건너뜀(꺼 둔 서비스):',name);continue}
 const loaded=spawnSync('launchctl',['print',domain+'/'+name],{stdio:'ignore'}).status===0
 if(!loaded){const result=spawnSync('launchctl',['bootstrap',domain,file],{stdio:'inherit'});if(result.status){if(required.includes(name))throw new Error(name+' service start failed');console.log('선택 서비스 시작 실패, 계속 진행:',name)}}
}
console.log('Local services ready:',root)
