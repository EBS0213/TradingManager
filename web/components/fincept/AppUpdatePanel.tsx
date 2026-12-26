"use client";
import { useRef, useState } from "react";
import { useSettingsArea } from "../app/SettingsLink";
import { STEPS, stepIndex, useAppUpdate } from "./useAppUpdate";
import styles from "./LocalAiPanel.module.css";

const short = (sha: string | null) => sha ? sha.slice(0, 7) : "알 수 없음";
const time = (value: number | string) => new Date(value).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });

export default function AppUpdatePanel() {
  const { data, query, action, offline } = useAppUpdate(), root = useRef<HTMLElement>(null), [confirm, setConfirm] = useState("");
  useSettingsArea("app-update", root);
  if (data === null) return null;
  const run = data?.run, result = data?.result, running = run?.state === "running", now = running ? stepIndex(run.step) : -1;
  return <section ref={root} tabIndex={-1} className={`fc-panel ${styles.panel}`} aria-label="프로그램 업데이트">
    <div className="fc-panel-head"><h2>프로그램 업데이트</h2>{data && !data.blocked && !running ? <button type="button" className="fc-button" disabled={action.isPending} onClick={() => action.mutate({ action: "check" })}>{action.isPending && action.variables?.action === "check" ? "확인 중…" : "지금 확인"}</button> : null}</div>
    <div className={styles.body}>
      {!data ? query.isError ? <p className={styles.error} role="alert">{query.error.message}</p> : <p role="status">업데이트 상태를 확인하고 있습니다…</p> : <>
        <p>지금 버전 <b className={styles.model}>{short(data.installed)}</b>{data.checkedAt ? ` · 마지막 확인 ${time(data.checkedAt)}` : ""}</p>
        {data.blocked ? <p role="status">{data.blocked}</p> : running ? <>
          <ol className={styles.models} aria-label="업데이트 진행 단계">{STEPS.map(([id, label], index) => <li key={id} aria-current={index === now ? "step" : undefined}><div>{label}</div><span>{index < now ? "완료" : index > now ? "대기" : offline ? "다시 시작하는 중…" : run.step === "rollback" ? "이전 버전으로 되돌리는 중…" : `진행 중… ${run.detail || ""}`}</span></li>)}</ol>
          <p role="status">{offline || now === STEPS.length - 1 ? "프로그램이 잠시 꺼졌다 켜집니다. 끝나면 이 화면이 저절로 다시 열립니다. 10분이 지나도 열리지 않으면 TradingManager를 다시 실행하세요." : "이 단계에서는 프로그램을 계속 쓸 수 있습니다. 컴퓨터와 인터넷 속도에 따라 몇 분에서 20분쯤 걸립니다. 프로그램을 끄지 마세요."}</p>
        </> : <>
          {run?.state === "done" ? <p role="status"><b className={styles.ready}>완료</b>새 버전으로 바뀌었습니다.{run.keptEdits.length ? ` 직접 고치신 프로그램 파일 ${run.keptEdits.length}개는 data/changed-files에 보관했습니다.` : ""}</p>
            : run ? <p className={styles.error} role="alert">{run.error}{run.state === "rolledback" ? " 지금은 이전 버전이며 기록은 그대로입니다." : ""}</p> : null}
          {data.error ? <p className={styles.error} role="alert">{data.error}</p> : null}
          {!result ? <p role="status">아직 새 버전을 확인하지 않았습니다.</p>
            : result.state === "latest" ? <p role="status"><b className={styles.ready}>최신</b>최신 버전을 쓰고 있습니다.</p>
            : result.state === "waiting" ? <p role="status"><b className={styles.waiting}>검사 중</b>새 버전을 자동 검사하고 있습니다. 통과하면 알려 드립니다.</p>
            : result.state === "failed" ? <p role="status"><b className={styles.waiting}>보류</b>새 버전이 자동 검사를 통과하지 못해 설치하지 않습니다. 다음 버전을 기다려 주세요.</p>
            : <>
              <p role="status"><b className={styles.waiting}>새 버전</b>{short(result.sha)} 버전을 설치할 수 있습니다.</p>
              {result.changes.length ? <ul className={styles.models} aria-label="바뀐 내용">{result.changes.map((change, index) => <li key={index}><div>{change}</div></li>)}</ul> : null}
              {result.more ? <p>그 밖에 {result.more}건이 더 있습니다.</p> : null}
              {confirm === result.sha ? <p className={styles.confirm} role="group" aria-label="업데이트 확인"><span>기록을 백업한 뒤 새 버전으로 바꾸고 다시 시작합니다. 진행할까요?</span><button type="button" className="fc-button active" disabled={action.isPending} onClick={() => action.mutate({ action: "install", sha: result.sha }, { onSettled: () => setConfirm("") })}>{action.isPending ? "시작하는 중…" : "시작"}</button><button type="button" className="fc-button" disabled={action.isPending} onClick={() => setConfirm("")}>취소</button></p>
                : <p><button type="button" className="fc-button active" disabled={action.isPending} onClick={() => { action.reset(); setConfirm(result.sha); }}>업데이트</button></p>}
            </>}
        </>}
        {action.isError ? <p className={styles.error} role="alert">{action.error.message}</p> : null}
        {data.blocked ? null : <label className={styles.toggle}><input type="checkbox" checked={data.auto} disabled={action.isPending || running} onChange={event => action.mutate({ action: "auto", enabled: event.target.checked })}/>새 버전 자동 확인</label>}
        <p className={styles.hint}>하루 네 번쯤 GitHub에서 공개된 버전 번호만 확인하며 이용자 정보는 보내지 않습니다. 누르기 전에는 내려받거나 바꾸지 않습니다. 매매 기록과 API 키는 업데이트해도 그대로입니다.</p>
      </>}
    </div>
  </section>;
}
