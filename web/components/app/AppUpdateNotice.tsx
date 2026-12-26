"use client";
import { STEPS, stepIndex, useAppUpdate } from "../fincept/useAppUpdate";
import SettingsLink from "./SettingsLink";
import styles from "./AppUpdateNotice.module.css";

/** 새 버전이 있거나 업데이트가 진행 중일 때만 화면 왼쪽 아래에 뜨는 작은 알림. */
export default function AppUpdateNotice() {
  const { data, action, offline } = useAppUpdate(), run = data?.run, result = data?.result;
  if (!data || (!run && !data.notify)) return null;
  const close = <button type="button" className="fc-button" disabled={action.isPending} onClick={() => action.mutate({ action: "seen" })}>닫기</button>;
  const details = <SettingsLink area="app-update">자세히</SettingsLink>;
  return <aside className={styles.notice} aria-label="업데이트 알림">
    {run?.state === "running" ? <><p role="status"><b>업데이트 중</b>{offline ? "프로그램을 다시 시작하고 있습니다. 이 화면은 끝나면 저절로 다시 열립니다." : `${stepIndex(run.step) + 1}/${STEPS.length} ${STEPS[stepIndex(run.step)][1]}`}</p>{offline ? null : <div>{details}</div>}</>
      : run?.state === "done" ? <><p role="status"><b>업데이트 완료</b>새 버전으로 바뀌었습니다.</p><div>{close}</div></>
      : run ? <><p role="alert"><b>업데이트 실패</b>{run.error}</p><div>{details}{close}</div></>
      : <><p role="status"><b>새 버전이 있습니다</b>{result?.changes[0]}{result && result.changes.length > 1 ? ` 외 ${result.changes.length - 1 + (result.more || 0)}건` : ""}</p><div>{details}<button type="button" className="fc-button" disabled={action.isPending} onClick={() => action.mutate({ action: "later", sha: result!.sha })}>나중에</button></div></>}
  </aside>;
}
