"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import SettingsLink from "../app/SettingsLink";
import { useBriefWriter } from "./useBriefWriter";

type Brief = { day: string; slot: string; at?: string; title?: string; text: string; writer?: string };
type Response = { ok: boolean; items: Brief[] };
const slots: Record<string, string> = { am: "장전", mid: "장중", close: "장마감", pm: "해외" };
const phases = { facts: "시세와 뉴스를 모으는 중…", writing: "글을 쓰는 중… 컴퓨터에 따라 몇 분 걸립니다.", checking: "숫자를 자료와 맞춰 보는 중…" };
const key = (item: Brief) => `${item.day}:${item.slot}`;
function plainText(value: string) {
  return value.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/?b>/gi, "").replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").trim();
}

export default function BriefingPanel() {
  const [selectedKey, setSelectedKey] = useState("");
  const briefings = useQuery({
    queryKey: ["fincept", "dashboard-briefings"],
    queryFn: async ({ signal }): Promise<Brief[]> => {
      const response = await fetch("/api/brief?view=dashboard", { signal, cache: "no-store" });
      if (!response.ok) throw new Error(`브리핑 조회 실패 (${response.status})`);
      const data = await response.json() as Response;
      if (!Array.isArray(data.items)) throw new Error("브리핑 목록 형식이 올바르지 않습니다.");
      return data.items.filter(item => item.day && item.slot && item.text);
    },
    staleTime: 60_000, retry: 1, refetchOnWindowFocus: false,
  });
  const { query: writer, action } = useBriefWriter(), status = writer.data, job = status?.job, running = job?.state === "running";
  const { refetch } = briefings, wasRunning = useRef(false);
  // 쓰던 글이 끝나면 목록을 다시 받아 새 글을 보여 준다.
  useEffect(() => {
    if (wasRunning.current && job?.state === "done") { setSelectedKey(""); void refetch(); }
    wasRunning.current = running;
  }, [running, job?.state, refetch]);
  const items = briefings.data || [];
  const selected = items.find(item => key(item) === selectedKey) || items[0];
  const make = status?.ai === "ready" ? <button className="fc-button active" type="button" disabled={running || action.isPending} onClick={() => action.mutate({ action: "write" })}>{running ? "만드는 중…" : "지금 만들기"}</button> : null;
  const failure = action.isError ? action.error.message : job?.state === "failed" ? `${job.automatic ? "자동 작성" : "브리핑"} 실패: ${job.error}` : null;
  const note = !status ? null : status.ai !== "ready" ? <div className="fc-brief-note" role="status">브리핑은 이 컴퓨터의 로컬 AI가 씁니다. <SettingsLink area="local-ai">로컬 AI 준비</SettingsLink></div>
    : running ? <div className="fc-brief-note" role="status">{slots[job.slot]} 브리핑 · {phases[job.phase]}</div>
    : failure ? <div className="fc-brief-note is-error" role="alert">{failure}</div> : null;
  return <section className={`fc-panel fc-dash-briefing ${items.length ? "has-content" : "is-empty"}`} aria-label="시장 브리핑">
    <div className="fc-panel-head"><h2>브리핑</h2><span>한국 · 해외</span></div>
    {items.length ? <>
      <div className="fc-brief-controls"><select aria-label="브리핑 선택" value={key(selected)} onChange={event => setSelectedKey(event.target.value)}>
        {items.map(item => <option key={key(item)} value={key(item)}>{item.day} · {item.title || slots[item.slot] || item.slot} {item.at || ""}</option>)}
      </select><button className="fc-button" type="button" disabled={briefings.isFetching} onClick={() => { void briefings.refetch(); }}>새로고침</button>{make}</div>
      {note}
      <div className="fc-brief-body">{plainText(selected.text)}</div>
      <div className="fc-brief-meta">{selected.day} {selected.at || ""} · {selected.title || slots[selected.slot] || selected.slot}</div>
    </> : <>{note}<div className="fc-empty" role="status">{briefings.isPending ? "브리핑을 불러오는 중…" : briefings.isError ? <span>{briefings.error.message} <button className="fc-button" type="button" onClick={() => { void briefings.refetch(); }}>다시 조회</button></span> : <span>저장된 브리핑이 없습니다. {make}</span>}</div></>}
  </section>;
}
