"use client";
import SettingsLink from "../app/SettingsLink";
import { useBriefWriter } from "./useBriefWriter";
import styles from "./LocalAiPanel.module.css";

export default function BriefingSettingsPanel() {
  const { query, action } = useBriefWriter(), data = query.data;
  if (data === null) return null;
  return <section className={`fc-panel ${styles.panel}`} aria-label="시황 브리핑">
    <div className="fc-panel-head"><h2>시황 브리핑</h2></div>
    <div className={styles.body}>
      {query.isError && !data ? <p className={styles.error} role="alert">{query.error.message} <button type="button" className="fc-button" onClick={() => void query.refetch()}>다시 확인</button></p> : !data ? <p role="status">브리핑 설정을 확인하고 있습니다…</p> : <>
        <label className={styles.toggle}><input type="checkbox" checked={data.auto} disabled={action.isPending} onChange={event => action.mutate({ action: "auto", enabled: event.target.checked })} />정해진 시간에 자동 작성</label>
        <p>평일 08:00, 12:00, 16:30, 23:00에 한 번씩 씁니다. 프로그램이 켜져 있을 때만 쓰며, 한 시간 넘게 지난 시간대는 건너뜁니다.</p>
        {data.ai !== "ready" ? <p role="status"><b className={styles.waiting}>로컬 AI 필요</b>로컬 AI를 준비해야 브리핑을 쓸 수 있습니다. <SettingsLink area="local-ai">로컬 AI 준비</SettingsLink></p> : null}
        {action.isError ? <p className={styles.error} role="alert">{action.error.message}</p> : null}
        <p className={styles.hint}>{data.writer === "paid" ? "web/.env.local에 넣은 Claude API 키로 쓰며, 요금은 그 키의 계정에 발생합니다." : "글은 이 컴퓨터의 로컬 AI가 씁니다."} 완성한 글은 이 컴퓨터에만 저장합니다.</p>
      </>}
    </div>
  </section>;
}
