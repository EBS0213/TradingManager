'use client';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {getJSON} from './data';
import styles from './MaritimeDesk.module.css';
type Freight={code:string;name:string;group:string;unit:string;frequency:string;value:number|null;asOf:string|null;previousAsOf:string|null;change:number|null;pctChange:number|null;status:string};
type Snapshot={ok:boolean;freight:Freight[]};
const number=(n:number|null,digits=2)=>n===null?'—':n.toLocaleString('en-US',{maximumFractionDigits:digits});
const change=(n:number|null)=>n===null?'—':`${n>0?'+':''}${number(n)}`;
export default function MaritimeDesk(){
 const [group,setGroup]=useState('전체');
 const query=useQuery({queryKey:['maritime-freight'],queryFn:({signal})=>getJSON<Snapshot>('/api/terminal/maritime',signal),staleTime:300000,refetchOnWindowFocus:false,retry:1});
 const freight=(query.data?.freight.filter(row=>group==='전체'||row.group===group)||[]).toSorted((a,b)=>Number(b.value!==null)-Number(a.value!==null));
 return <div className={`fc-desk ${styles.desk}`}><header className="fc-desk-title"><div><h1>해운 운임</h1><span>FREIGHT RATES</span></div><button className="fc-button" onClick={()=>void query.refetch()} disabled={query.isFetching}>{query.isFetching?'갱신 중…':'새로고침'}</button></header>
  <section className={`fc-panel ${styles.freight}`}><div className="fc-panel-head"><h2>운임지수</h2><span>직전 발표 대비 · 일간 / 주간 구분</span></div><div className={styles.tabs}>{['전체','벌크선','컨테이너','유조선'].map(g=><button key={g} aria-pressed={group===g} className={`fc-button ${group===g?styles.active:''}`} onClick={()=>setGroup(g)}>{g}</button>)}</div><div className="fc-table-wrap"><table className="fc-table"><thead><tr><th>지수</th><th>시장</th><th>현재값</th><th>변동</th><th>등락률</th><th>비교 기준일</th><th>발표 기준일</th><th>상태</th></tr></thead><tbody>{freight.map(row=><tr key={row.code}><th><strong>{row.code}</strong><small>{row.name}</small></th><td>{row.group}</td><td>{number(row.value)}<small>{row.unit}</small></td><td className={(row.change??0)>0?styles.up:(row.change??0)<0?styles.down:''}>{change(row.change)}</td><td className={(row.pctChange??0)>0?styles.up:(row.pctChange??0)<0?styles.down:''}>{row.pctChange===null?'—':change(row.pctChange)+'%'}</td><td>{row.previousAsOf?.slice(0,10)||'—'}<small>{row.frequency==='daily'?'일간':'주간'}</small></td><td>{row.asOf?.slice(0,10)||'—'}</td><td>{row.status==='key_required'?'미연결':row.status==='stale'?'이전 자료':'발표값'}</td></tr>)}</tbody></table>{query.isPending&&<p className={styles.empty}>운임지수 확인 중…</p>}{query.isError&&<p className={styles.empty}>운임지수를 불러오지 못했습니다. 새로고침해 주세요.</p>}</div></section>
 </div>;
}
