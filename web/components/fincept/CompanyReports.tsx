"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import CallTranscript from "./CallTranscript";
import { CallDetail, type CallItem } from "./ResearchDesk";
import { ReportBody } from "./ResearchWorkspace";
import styles from "./CompanyReports.module.css";

type Post = { id: number; title: string; created_at?: string; report_date?: string };
type Detail = { post: Post & { body?: string; author?: string } };

async function json<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) throw new Error(`자료 조회 실패 (${response.status})`);
  return response.json();
}
const day = (value?: string) => value?.slice(0, 10) || "—";

/* 보고서 제목은 「[회사명(코드) 분석보고서]」 모양이므로 괄호 안 코드가 정확히 같은 글만 이 종목의 보고서로 본다. */
export function ownsReport(title: string, symbol: string) {
  return title.toUpperCase().includes(`(${symbol.toUpperCase()})`);
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className={styles.empty} role="status">{children}</p>;
}

export function CompanyResearch({ symbol, name, onNavigate }: { symbol: string; name: string; onNavigate: (page: string) => void }) {
  const [chosen, setChosen] = useState(0);
  const list = useQuery({
    queryKey: ["fincept", "company-research", symbol],
    queryFn: ({ signal }) => json<{ posts?: Post[] }>(`/api/board?${new URLSearchParams({ cat: "report", q: `(${symbol})`, code: symbol })}`, signal),
    staleTime: 60000, retry: 1,
  });
  const posts = (list.data?.posts || []).filter(post => ownsReport(post.title, symbol));
  const id = posts.some(post => post.id === chosen) ? chosen : posts[0]?.id || 0;
  const detail = useQuery({
    queryKey: ["fincept", "research", "post", id], enabled: id > 0,
    queryFn: ({ signal }) => json<Detail>(`/api/board/${id}`, signal), staleTime: 60000, retry: 1,
  });
  if (list.isPending) return <Empty>{name}의 리서치 보고서를 찾는 중…</Empty>;
  if (list.isError) return <Empty>리서치 보고서를 불러오지 못했습니다. ({list.error.message})</Empty>;
  if (!posts.length) return <Empty>이 종목({name} · {symbol})의 리서치 보고서가 없습니다.</Empty>;
  const post = detail.data?.post;
  return <section className={styles.wrap} aria-label={`${name} 리서치 보고서`}>
    <header className={styles.head}>
      {posts.length > 1 ? <select aria-label="보고서 선택" value={id} onChange={event => setChosen(Number(event.target.value))}>
        {posts.map(item => <option key={item.id} value={item.id}>{day(item.report_date || item.created_at)} · {item.title}</option>)}
      </select> : <strong>{posts[0].title}</strong>}
      <span>{post ? `보고서 기준일 ${post.report_date || day(post.created_at)}` : ""}</span>
      <button type="button" onClick={() => onNavigate(`research/${id}`)}>리서치 화면에서 열기</button>
    </header>
    {detail.isPending ? <Empty>본문을 불러오는 중…</Empty> : detail.isError ? <Empty>{detail.error.message}</Empty>
      : post ? <div className={styles.body}><ReportBody key={id} body={post.body || ""} title={post.title} /></div> : null}
  </section>;
}

const callViews = [["summary", "정리본"], ["ko", "한국어"], ["en", "English"]] as const;

export function CompanyCalls({ symbol, name }: { symbol: string; name: string }) {
  const [chosen, setChosen] = useState("");
  const [view, setView] = useState<"summary" | "ko" | "en">("summary");
  const list = useQuery({
    queryKey: ["fincept", "company-calls", symbol],
    queryFn: ({ signal }) => json<{ items?: CallItem[] }>(`/api/calls?${new URLSearchParams({ code: symbol })}`, signal),
    staleTime: 60000, retry: 1,
  });
  const items = (list.data?.items || []).filter(item => item.code?.toUpperCase() === symbol.toUpperCase());
  const call = items.find(item => item.quarter === chosen) || items[0];
  if (list.isPending) return <Empty>{name}의 컨퍼런스콜 보고서를 찾는 중…</Empty>;
  if (list.isError) return <Empty>컨퍼런스콜 보고서를 불러오지 못했습니다. ({list.error.message})</Empty>;
  if (!call) return <Empty>이 종목({name} · {symbol})의 컨퍼런스콜 보고서가 없습니다.</Empty>;
  return <section className={styles.wrap} aria-label={`${name} 컨퍼런스콜`}>
    <header className={styles.head}>
      {items.length > 1 ? <select aria-label="분기 선택" value={call.quarter} onChange={event => setChosen(event.target.value)}>
        {items.map(item => <option key={item.quarter} value={item.quarter}>{item.quarter} · {day(item.date)}</option>)}
      </select> : <strong>{call.quarter} · {day(call.date)}</strong>}
      <div className={styles.views} role="tablist" aria-label="컨퍼런스콜 자료 유형">
        {callViews.map(([value, label]) => <button key={value} type="button" role="tab" aria-selected={view === value} onClick={() => setView(value)}>{label}</button>)}
      </div>
    </header>
    <div key={`${call.quarter}:${view}`} className={styles.body}>{view === "summary" ? <CallDetail item={call} /> : <CallTranscript code={call.code} quarter={call.quarter} language={view} />}</div>
  </section>;
}
