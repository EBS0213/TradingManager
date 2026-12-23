"use client";
import {useEffect,useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {ArrowUpRight,Bookmark,Copy} from 'lucide-react';
import {asOf,getJSON,type NewsItem} from './data';
import LocalAiLink from '../app/LocalAiLink';
import styles from './NewsDesk.module.css';

type Article={status:'available'|'restricted'|'unavailable';title:string;byline?:string;paragraphs:string[];url:string;source:string;note?:string;mode?:'embed';embedUrl?:string};
function isTelegram(item: Pick<NewsItem,'category'|'url'>) {try{return item.category==='telegram'||['t.me','www.t.me','telegram.me','www.telegram.me'].includes(new URL(item.url).hostname);}catch{return item.category==='telegram';}}
export default function NewsDesk({items,search,loading,error,onRetry}:{items:NewsItem[];search:string;loading:boolean;error:boolean;onRetry:()=>void}) {
  const [selectedUrl,setSelectedUrl]=useState(''),[sector,setSector]=useState('all'),[period,setPeriod]=useState(0),[saved,setSaved]=useState<string[]>([]),[onlySaved,setOnlySaved]=useState(false),[copyStatus,setCopyStatus]=useState(''),[lang,setLang]=useState<'orig'|'ko'>('orig'),[filtersOpen,setFiltersOpen]=useState(false),[topic,setTopic]=useState('all'),[country,setCountry]=useState('all');
  useEffect(()=>{try{const parsed=JSON.parse(localStorage.getItem('tm26_news_saved')||'[]');if(Array.isArray(parsed)){const retained=parsed.filter(x=>typeof x==='string'&&!isTelegram({url:x}));setSaved(retained);if(retained.length!==parsed.length)localStorage.setItem('tm26_news_saved',JSON.stringify(retained));}}catch{}},[]);
  const visibleItems=items.filter(item=>!isTelegram(item));
  const filtered=visibleItems.filter(item=>`${item.title} ${item.source}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())&&(!onlySaved||saved.includes(item.url))&&(!period||!!item.publishedAt&&Date.parse(item.publishedAt)>=Date.now()-period*3600000)&&(sector==='all'||item.sectors?.includes(sector))&&(topic==='all'||item.topic===topic)&&(country==='all'||item.country===country));
  const selected=filtered.find(item=>item.url===selectedUrl)||filtered[0];
  const foreign=filtered.filter(item=>(item.language==='en'||item.language==='ja'||item.language==='zh'||!/[가-힣]/.test(item.title))).slice(0,40).map(item=>item.url);
  const [koMap,setKoMap]=useState<Record<string,string>>({}),[koSumMap,setKoSumMap]=useState<Record<string,string>>({}),[trBusy,setTrBusy]=useState(false),[trStatus,setTrStatus]=useState('ok');
  const foreignKey=foreign.join('|');
  const callTranslate=async(urls:string[],titlesOnly:boolean)=>{const r=await fetch('/api/terminal/news/translate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({urls,titlesOnly})});if(!r.ok)throw new Error('translate');return await r.json() as {status:string;translations:Record<string,string>;summaries?:Record<string,string>}};
  // 목록 위쪽(화면에 보이는 기사)부터 8개씩 번역해 끝나는 대로 한 줄씩 바꿔 보여 준다.
  useEffect(()=>{if(lang!=='ko'||!foreign.length)return;let dead=false;const todo=foreign.filter(u=>!koMap[u]);if(!todo.length){setTrBusy(false);return;}
    (async()=>{setTrBusy(true);setTrStatus('ok');let failed=0;const chunks:string[][]=[todo.slice(0,3)];for(let i=3;i<todo.length;i+=6)chunks.push(todo.slice(i,i+6));for(const chunk of chunks){if(dead)break;let ok=false;for(let tryNo=0;tryNo<2&&!ok&&!dead;tryNo++){try{const d=await callTranslate(chunk,true);if(dead)return;if(d.status==='off'||d.status==='no-model'){setTrStatus(d.status);setTrBusy(false);return;}if(d.status==='fail'){continue;}setKoMap(m=>({...m,...d.translations}));ok=true;}catch{/* 한 번 더 시도 */}}if(!ok&&!dead)failed++;}if(!dead&&failed)setTrStatus('fail');if(!dead)setTrBusy(false);})();
    return()=>{dead=true;setTrBusy(false);};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[lang,foreignKey]);
  // 열어 둔 기사의 요약은 따로 번역한다.
  useEffect(()=>{const u=selected?.url;if(lang!=='ko'||!u||!foreign.includes(u)||koSumMap[u])return;let dead=false;callTranslate([u],false).then(d=>{if(dead)return;setKoMap(m=>({...m,...d.translations}));setKoSumMap(m=>({...m,...(d.summaries||{})}));}).catch(()=>{});return()=>{dead=true;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[lang,selected?.url]);
  const translation={isFetching:trBusy,isError:false,data:{status:trStatus}};
  const ko=lang==='ko'?koMap:{};const koSum=lang==='ko'?koSumMap:{};const pending=(url:string)=>lang==='ko'&&foreign.includes(url)&&!ko[url]&&trBusy;
  const shown=(item:{url:string;title:string})=>ko[item.url]||item.title;
  const reader=useQuery({queryKey:['fincept','news-article',selected?.url],queryFn:({signal})=>getJSON<Article>('/api/terminal/news/article?url='+encodeURIComponent(selected!.url),signal),enabled:!!selected,staleTime:600000,retry:false,refetchOnWindowFocus:false});
  const article=reader.data;
  const originalUrl=article?.url||selected?.url||'';
  const toggleSaved=()=>{if(!selected)return;setSaved(old=>{const next=old.includes(selected.url)?old.filter(x=>x!==selected.url):[...old,selected.url];try{localStorage.setItem('tm26_news_saved',JSON.stringify(next));}catch{}return next;});};
  const copy=async()=>{if(!selected)return;try{await navigator.clipboard.writeText(originalUrl);setCopyStatus('복사됨');}catch{setCopyStatus('복사할 수 없습니다');}};
  const L:Record<string,string>={semiconductor:'반도체',automotive:'자동차',refining:'정유/화학',renewable:'신재생',telecom:'통신',space:'우주',finance:'금융시장',policy:'산업 정책',company:'대표 기업',KR:'한국',JP:'일본',CN:'중국',US:'미국',EU:'유럽'};
  return <div className={styles.root}>
    <div className={styles.toolbar}><b>NEWS INTELLIGENCE</b><button className={`fc-button ${styles.toggle}`} aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(v=>!v)}>{filtersOpen?'필터 접기 ▲':'필터 펼치기 ▼'}</button><span className={styles.summary}>{[sector!=='all'&&L[sector],topic!=='all'&&L[topic],country!=='all'&&L[country],lang==='ko'&&'번역',period===24&&'24H',period===168&&'7D',onlySaved&&'저장만'].filter(Boolean).join(' · ')||'전체'}</span><button className={`fc-button ${styles.translate} ${lang==='ko'?'active':''}`} aria-pressed={lang==='ko'} title="외신 제목을 한글로 번역해 보여줍니다" onClick={()=>setLang(lang==='ko'?'orig':'ko')}>{lang==='ko'?'원문':'번역'}</button>{filtersOpen&&<div className={styles.panel}><div className={styles.filters} aria-label="뉴스 업종">{[['all','전체 업종'],['semiconductor','반도체'],['automotive','자동차'],['refining','정유/화학'],['renewable','신재생'],['telecom','통신'],['space','우주'],['finance','금융시장']].map(([id,label])=><button key={id} className={`fc-button ${sector===id?'active':''}`} aria-pressed={sector===id} onClick={()=>setSector(id)}>{label}</button>)}</div><div className={styles.filters} aria-label="뉴스 종류">{[['all','전체 종류'],['policy','산업 정책'],['company','대표 기업']].map(([id,label])=><button key={id} className={`fc-button ${topic===id?'active':''}`} aria-pressed={topic===id} onClick={()=>setTopic(id)}>{label}</button>)}</div><div className={styles.filters} aria-label="뉴스 국가">{[['all','전체 국가'],['KR','한국'],['JP','일본'],['CN','중국'],['US','미국'],['EU','유럽']].map(([id,label])=><button key={id} className={`fc-button ${country===id?'active':''}`} aria-pressed={country===id} onClick={()=>setCountry(id)}>{label}</button>)}</div><div className={styles.filters} aria-label="기간">{[[24,'24H'],[168,'7D'],[0,'ALL']].map(([hours,label])=><button key={hours} className={`fc-button ${period===hours?'active':''}`} aria-label={`뉴스 기간 ${label}`} aria-pressed={period===hours} onClick={()=>setPeriod(Number(hours))}>{label}</button>)}</div><div className={styles.filters} aria-label="저장"><button className={`fc-button ${onlySaved?'active':''}`} aria-pressed={onlySaved} onClick={()=>setOnlySaved(!onlySaved)}>저장 {saved.length}</button></div></div>}</div>
    <div className={styles.stats}><span>ARTICLES <b>{filtered.length}</b></span>{lang==='ko'&&(translation.isFetching?<span role="status"> · 외신 제목·요약 번역 중…</span>:translation.data?.status==='off'||translation.data?.status==='no-model'?<span role="status"> · {translation.data.status==='off'?'번역 서버(Ollama)가 꺼져 있어':'번역 모델이 없어'} 원문으로 표시합니다 <LocalAiLink/></span>:translation.isError||translation.data?.status==='fail'?<span role="status"> · 번역하지 못했습니다</span>:null)}</div>
    <div className={`fc-news-layout ${styles.layout}`}>
      <section className={styles.listPane} aria-label="뉴스 피드"><div className={styles.listHeader}><span>기사 제목</span></div><div className={`fc-news-feed ${styles.feed}`}>
        {filtered.map(item=><button key={item.url} className={`${styles.row} ${selected?.url===item.url?'active':''}`} aria-pressed={selected?.url===item.url} title={item.title} onClick={()=>{setSelectedUrl(item.url);setCopyStatus('');}}><span>{pending(item.url)?'(번역 중…) ':''}{shown(item)}</span></button>)}
        {!filtered.length&&<div className="fc-empty" role="status">{loading?'뉴스를 불러오는 중…':error?<span>뉴스 조회 실패 <button className="fc-button" onClick={onRetry}>다시 조회</button></span>:'선택한 조건에 맞는 뉴스가 없습니다.'}</div>}
      </div></section>
      <section className={styles.detailPane} aria-label="기사 상세"><div className="fc-panel-head"><h2>ARTICLE DETAIL</h2><span>원문 읽기</span></div>{selected?<article className={`fc-article ${styles.article}`}>
        <div className={styles.top}><div className={styles.source}>{(selected as {stateMedia?:boolean}).stateMedia&&<b>관영 매체</b>}{selected.kind==='leadership'&&<b>CEO 인터뷰·강연{selected.speakers?.length?' · '+selected.speakers.join(', '):''}</b>}<time>{asOf(selected.publishedAt)}</time></div><h2>{shown(selected)}</h2>{lang==='ko'&&ko[selected.url]&&<p className={styles.notice}>원문 제목: {selected.title}</p>}
        <div className={styles.actions}><a className="fc-button active" href={originalUrl} target="_blank" rel="noopener noreferrer">원문 열기 <ArrowUpRight size={13}/></a><button className="fc-button" onClick={copy}><Copy size={13}/>{copyStatus||'URL 복사'}</button><button className={`fc-button ${saved.includes(selected.url)?'active':''}`} aria-pressed={saved.includes(selected.url)} onClick={toggleSaved}><Bookmark size={13}/>{saved.includes(selected.url)?'저장됨':'저장'}</button></div></div><div className={styles.bodyZone} key={selected.url}>
        {reader.isPending?<p role="status">공개 기사 원문을 불러오는 중…</p>:reader.isError?<p className={styles.notice}>본문을 불러오지 못했습니다. 발행처 원문에서 확인할 수 있습니다.</p>:article?.mode==='embed'&&article.embedUrl?<iframe className={styles.embed} src={article.embedUrl} title={`${selected.source} 공개 게시물 원문`} sandbox="allow-scripts allow-same-origin allow-popups" referrerPolicy="strict-origin-when-cross-origin"/>:<>
          {article?.status!=='available'&&<p className={styles.notice} role="status">{article?.note||'본문을 확보하지 못했습니다. 원문 열기에서 전체 내용을 확인할 수 있습니다.'} <button className="fc-button" onClick={()=>void reader.refetch()}>다시 불러오기</button></p>}
          <div className={styles.body}>{(article?.paragraphs?.length?article.paragraphs:selected.summary?[koSum[selected.url]||selected.summary]:[]).map((paragraph,index)=><p key={index}>{paragraph}</p>)}</div>
        </>}
        </div>
        <div className={styles.related}><h3>관련 기사</h3>{filtered.filter(item=>item.source===selected.source&&item.url!==selected.url).slice(0,6).map(item=><button key={item.url} onClick={()=>setSelectedUrl(item.url)}>{item.title}</button>)}</div>
      </article>:<div className="fc-empty">뉴스를 선택하세요.</div>}</section>
    </div>
  </div>;
}
