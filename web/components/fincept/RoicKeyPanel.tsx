"use client";
import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSettingsArea } from "../app/SettingsLink";
import { callRequest } from "./useCallStatus";
import styles from "./LocalAiPanel.module.css";

const KEY = ["settings", "roic-key"] as const;
const STATE = {
  none: ["키 없음", "ROIC.ai 무료 키를 넣으면 관심·보유 종목과 열어 본 미국 종목의 최근 2개 분기 컨퍼런스콜 원문을 자동으로 모읍니다."],
  unchecked: ["확인 중", "ROIC.ai에서 키를 확인하고 있습니다."],
  ok: ["사용 중", "실적 발표 뒤에 새 컨퍼런스콜을 자동으로 확인합니다."],
  invalid: ["키 거절됨", "ROIC.ai가 이 키를 받아들이지 않았습니다. 키를 다시 확인해 넣으세요."],
} as const;

export default function RoicKeyPanel() {
  const client = useQueryClient(), root = useRef<HTMLElement>(null), [value, setValue] = useState("");
  const query = useQuery({ queryKey: KEY, queryFn: ({ signal }) => callRequest("", undefined, signal), staleTime: 0, retry: 1, refetchInterval: q => q.state.data?.key.state === "unchecked" ? 3000 : false });
  const change = useMutation({
    mutationFn: (body: { action: "save-key" | "remove-key"; key?: string }) => callRequest("", body),
    onSuccess: data => { client.setQueryData(KEY, data); setValue(""); void client.invalidateQueries({ queryKey: ["fincept", "call-status"] }); },
  });
  useSettingsArea("roic-key", root);
  const key = query.data?.key, locked = key?.source === "env";
  const save = (event: FormEvent) => { event.preventDefault(); change.mutate({ action: "save-key", key: value }); };

  return <section ref={root} tabIndex={-1} className={`fc-panel ${styles.panel}`} aria-label="컨퍼런스콜 키">
    <div className="fc-panel-head"><h2>컨퍼런스콜 키</h2></div>
    <div className={styles.body}>
      {query.isError ? <p className={styles.error} role="alert">{query.error.message} <button type="button" className="fc-button" onClick={() => void query.refetch()}>다시 확인</button></p> : !key ? <p role="status">키 상태를 확인하고 있습니다…</p> : <>
        <p role="status"><b className={key.state === "ok" ? styles.ready : styles.waiting}>{STATE[key.state][0]}</b>{STATE[key.state][1]}</p>
        {locked ? <p>web/.env.local의 ROIC_API_KEY로 정해져 있어 여기서 바꿀 수 없습니다.</p> : <form className={styles.keyForm} onSubmit={save}>
          <label>ROIC.ai API 키<input type="password" autoComplete="off" spellCheck={false} maxLength={200} value={value} onChange={event => setValue(event.target.value)} placeholder={key.source ? "저장됨 · 바꾸려면 새 키 입력" : "본인 키 붙여 넣기"} /></label>
          <button className="fc-button active" disabled={!value.trim() || change.isPending}>저장</button>
          {key.source ? <button type="button" className="fc-button" disabled={change.isPending} onClick={() => change.mutate({ action: "remove-key" })}>키 지우기</button> : null}
          <a className="fc-button" href="https://www.roic.ai/dashboard" target="_blank" rel="noopener noreferrer">무료 키 받기</a>
        </form>}
        {change.isError ? <p className={styles.error} role="alert">{change.error.message}</p> : null}
        <p className={styles.hint}>본인 계정의 키만 넣으세요. 다른 사람과 나눠 쓰거나 받은 원문을 다시 배포할 수 없습니다. 키와 원문은 이 컴퓨터에만 저장하고, 번역과 요약은 로컬 AI가 처리합니다.</p>
      </>}
    </div>
  </section>;
}
