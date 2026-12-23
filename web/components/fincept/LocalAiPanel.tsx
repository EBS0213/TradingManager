"use client";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import styles from "./LocalAiPanel.module.css";

type Pull = { model: string; state: "running" | "done" | "failed" | "cancelled"; phase: "downloading" | "verifying"; completed: number; total: number; error: string | null };
type Status = { state: "missing" | "stopped" | "no-model" | "ready"; model: string; source: "env" | "saved" | "default"; models: { name: string; bytes: number | null }[]; choices: { name: string; label: string; size: string }[]; pull: Pull | null };
const KEY = ["settings", "local-ai"] as const;
const STATE = {
  missing: ["Ollama 없음", "번역과 챗봇을 쓰려면 Ollama가 필요합니다. 공식 페이지에서 설치하고 실행한 뒤 다시 확인하세요."],
  stopped: ["Ollama 꺼짐", "Ollama가 설치되어 있지만 실행 중이 아닙니다. Ollama를 켠 뒤 다시 확인하세요."],
  "no-model": ["모델 없음", "Ollama는 실행 중이지만 쓰기로 한 모델이 없습니다. 아래에서 내려받거나 설치된 모델을 고르세요."],
  ready: ["준비됨", "뉴스 번역과 챗봇을 쓸 수 있습니다. 모델을 바꾸면 챗봇에는 30초 안에 반영됩니다."],
} as const;
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)}GB`;

async function send(body?: { action: string; model?: string }, signal?: AbortSignal): Promise<Status> {
  const response = await fetch("/api/local-ai", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store", signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) throw new Error(data.error || "로컬 AI 상태를 확인하지 못했습니다.");
  return data;
}

export default function LocalAiPanel() {
  const client = useQueryClient(), root = useRef<HTMLElement>(null), [confirm, setConfirm] = useState("");
  const query = useQuery({ queryKey: KEY, queryFn: ({ signal }) => send(undefined, signal), staleTime: 0, retry: 1, refetchInterval: q => q.state.data?.pull?.state === "running" ? 1000 : false });
  const action = useMutation({ mutationFn: send, onMutate: () => client.cancelQueries({ queryKey: KEY }), onSuccess: data => { client.setQueryData(KEY, data); setConfirm(""); } });
  const data = query.data, pull = data?.pull, running = pull?.state === "running";
  // 번역·챗봇의 안내를 누르고 왔으면 이 영역을 바로 보여 준다.
  useEffect(() => {
    const show = () => { try { if (!sessionStorage.getItem("tm-open-local-ai")) return; sessionStorage.removeItem("tm-open-local-ai"); } catch { return; } root.current?.scrollIntoView({ block: "start" }); root.current?.focus(); };
    show(); addEventListener("tm-open-local-ai", show); return () => removeEventListener("tm-open-local-ai", show);
  }, []);
  const percent = pull?.total ? Math.floor(pull.completed / pull.total * 100) : null;
  const has = (name: string) => !!data?.models.some(row => row.name === name);
  const rows = data ? [...data.choices.map(choice => ({ ...choice, installed: has(choice.name) })), ...data.models.filter(row => !data.choices.some(choice => choice.name === row.name)).map(row => ({ name: row.name, label: "설치된 다른 모델", size: row.bytes ? gb(row.bytes) : "—", installed: true }))] : [];
  const online = data?.state === "ready" || data?.state === "no-model", locked = data?.source === "env";

  return <section ref={root} tabIndex={-1} className={`fc-panel ${styles.panel}`} aria-label="로컬 AI 준비">
    <div className="fc-panel-head"><h2>로컬 AI 준비</h2><button type="button" className="fc-button" disabled={query.isFetching} onClick={() => { action.reset(); void query.refetch(); }}>{query.isFetching && !running ? "확인 중…" : "다시 확인"}</button></div>
    <div className={styles.body}>
      {query.isError ? <p className={styles.error} role="alert">{query.error.message}</p> : !data ? <p role="status">로컬 AI 상태를 확인하고 있습니다…</p> : <>
        <p role="status"><b className={data.state === "ready" ? styles.ready : styles.waiting}>{STATE[data.state][0]}</b>{STATE[data.state][1]}</p>
        {data.state === "missing" ? <p><a className="fc-button active" href="https://ollama.com/download" target="_blank" rel="noopener noreferrer">Ollama 공식 설치 페이지</a></p> : null}
        <p>지금 쓰는 모델 <b className={styles.model}>{data.model}</b>{locked ? " · 환경 변수 TM26_CHAT_MODEL로 정해져 있어 여기서 바꿀 수 없습니다." : ""}</p>
        <ul className={styles.models} aria-label="모델 선택">{rows.map(row => {
          const using = data.model === row.name;
          return <li key={row.name}>
            <div><b>{row.name}</b><span>{row.label} · {row.size}{row.installed ? " · 설치됨" : ""}</span></div>
            {row.installed ? <button type="button" className={`fc-button ${using ? "active" : ""}`} aria-label={`${row.name} ${using ? "사용 중" : "사용"}`} disabled={using || locked || action.isPending} onClick={() => action.mutate({ action: "select", model: row.name })}>{using ? "사용 중" : "사용"}</button>
              : confirm === row.name ? <div className={styles.confirm} role="group" aria-label={`${row.name} 내려받기 확인`}><span>{row.size}를 이 컴퓨터에 내려받을까요?</span><button type="button" className="fc-button active" disabled={action.isPending} onClick={() => action.mutate({ action: "pull", model: row.name })}>확인</button><button type="button" className="fc-button" onClick={() => setConfirm("")}>취소</button></div>
              : <button type="button" className="fc-button" aria-label={`${row.name} 내려받기`} disabled={!online || running || action.isPending} onClick={() => { action.reset(); setConfirm(row.name); }}>내려받기</button>}
          </li>;
        })}</ul>
        {running ? <div className={styles.progress}><span role="status">{pull.model} {pull.phase === "verifying" ? "파일 확인 중…" : percent === null ? "내려받기 준비 중…" : `내려받는 중 ${percent}% · ${gb(pull.completed)} / ${gb(pull.total)}`}</span><progress max={100} value={percent ?? undefined} aria-label="모델 내려받기 진행률"/><button type="button" className="fc-button" disabled={action.isPending} onClick={() => action.mutate({ action: "cancel" })}>내려받기 취소</button></div>
          : pull?.state === "failed" ? <p className={styles.error} role="alert">{pull.error}</p>
          : pull?.state === "cancelled" ? <p role="status">내려받기를 취소했습니다. 다시 받으면 이어서 받습니다.</p>
          : pull?.state === "done" ? <p role="status">{pull.model} 내려받기를 마쳤습니다.</p> : null}
        {action.isError ? <p className={styles.error} role="alert">{action.error.message}</p> : null}
        <p className={styles.hint}>로컬 AI는 선택 사항입니다. 준비하지 않아도 번역과 챗봇을 뺀 모든 기능을 쓸 수 있습니다. 번역할 글과 질문은 이 컴퓨터 안에서만 처리합니다.</p>
      </>}
    </div>
  </section>;
}
