import {inflateRawSync} from 'node:zlib'
// 운용사가 공개하는 보유종목 .xlsx 를 읽는 최소 판독기(외부 패키지 없음). 첫 시트의 값만 문자열로 돌려준다.
function entries(buf){
 let eocd=-1;for(let i=buf.length-22;i>=Math.max(0,buf.length-70000);i--)if(buf.readUInt32LE(i)===0x06054b50){eocd=i;break}
 if(eocd<0)throw new Error('xlsx 형식 오류')
 const count=buf.readUInt16LE(eocd+10);let p=buf.readUInt32LE(eocd+16);const out=new Map()
 for(let n=0;n<count;n++){
  if(buf.readUInt32LE(p)!==0x02014b50)break
  const method=buf.readUInt16LE(p+10),csize=buf.readUInt32LE(p+20),nlen=buf.readUInt16LE(p+28),xlen=buf.readUInt16LE(p+30),clen=buf.readUInt16LE(p+32),off=buf.readUInt32LE(p+42)
  const name=buf.toString('utf8',p+46,p+46+nlen),ln=buf.readUInt16LE(off+26),lx=buf.readUInt16LE(off+28),start=off+30+ln+lx
  out.set(name,()=>{const raw=buf.subarray(start,start+csize);return method===0?raw:inflateRawSync(raw)})
  p+=46+nlen+xlen+clen
 }
 return out
}
const unesc=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&')
const colIndex=c=>[...c].reduce((a,ch)=>a*26+ch.charCodeAt(0)-64,0)-1
export function readXlsx(buf){
 if(buf.length>8_000_000)throw new Error('xlsx 크기 확인 실패')
 const files=entries(buf),get=n=>files.get(n)?.().toString('utf8')
 const shared=[...(get('xl/sharedStrings.xml')||'').matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m=>unesc([...m[1].matchAll(/<(?:\w+:)?t[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(x=>x[1]).join('')))
 const sheet=get('xl/worksheets/sheet1.xml');if(!sheet)throw new Error('xlsx 시트 없음')
 return [...sheet.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)].map(r=>{
  const row=[]
  for(const c of r[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)){
   const ref=c[1].match(/\br="([A-Z]+)\d+"/),type=c[1].match(/\bt="(\w+)"/)?.[1],v=c[2]?.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1]
   const is=c[2]?.match(/<(?:\w+:)?is>([\s\S]*?)<\/(?:\w+:)?is>/)?.[1]
   row[ref?colIndex(ref[1]):row.length]=type==='s'&&v!==undefined?shared[Number(v)]??'':is!==undefined?unesc(is.replace(/<[^>]+>/g,'')):v!==undefined?unesc(v):''
  }
  return Array.from(row,x=>x??'')
 })
}
