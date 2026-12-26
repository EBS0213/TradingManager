"use client";

import { Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { conditionList, excluded, numeric, penaltyReasons, scoreParts, summaryItems, type Market, type ScoreRow } from "@/lib/score-explain";
import styles from "./TradingScore.module.css";

type ScoreResponse = { ok: boolean; market: Market; symbol: string; stamp: string | null; row: ScoreRow | null };

export default function TradingScore({ symbol, market }: { symbol: string; market: Market }) {
  const result = useQuery({
    queryKey: ["fincept", "trading-score", market, symbol],
    queryFn: async ({ signal }): Promise<ScoreResponse> => {
      const response = await fetch(`/api/screener/latest?${new URLSearchParams({ market, symbol })}`, { signal });
      if (!response.ok) throw new Error(`점수 조회 실패 (${response.status})`);
      return response.json();
    },
    staleTime: 60_000, retry: 1, refetchOnWindowFocus: false,
  });
  const row = result.data?.row;
  return <section className={styles.root} aria-label={`${symbol} 트레이딩 점수`}>
    <header className={styles.header}><div><h2>트레이딩 점수</h2><span>최신 스크리닝 회차 · {result.data?.stamp || "기준일 미제공"}</span></div><button type="button" onClick={() => { void result.refetch(); }} disabled={result.isFetching}>{result.isFetching ? "조회 중…" : "새로고침"}</button></header>
    {result.isPending ? <p className={styles.empty} role="status">종목 점수를 불러오고 있습니다…</p>
      : result.isError ? <p className={styles.empty} role="alert">{result.error.message} <button type="button" onClick={() => { void result.refetch(); }}>다시 조회</button></p>
      : !row ? <p className={styles.empty}>이 종목은 최신 스크리닝 결과에 없습니다. 점수를 임의로 계산해 표시하지 않습니다.</p>
      : excluded(row) ? <p className={styles.empty}><b>스크리닝에서 제외된 종목입니다.</b><br />{String(row["제외사유"])}<br />점수와 조건을 계산하지 않았습니다.</p>
      : <Explained row={row} market={market} />}
  </section>;
}

function Explained({ row, market }: { row: ScoreRow; market: Market }) {
  const score = numeric(row["종합점수"]), penalty = numeric(row["감점"]) ?? 0;
  const conditions = conditionList(row, market), parts = scoreParts(row, market);
  const unfit = typeof row["부적합사유"] === "string" ? row["부적합사유"] : "";
  return <>
    {unfit ? <p className={styles.notice}>트레이딩 부적합: {unfit}</p> : null}
    <div className={styles.summary}>
      <div className={styles.total}><span>종합점수</span><strong data-grade={score === null ? "none" : score >= 80 ? "top" : score >= 70 ? "good" : score >= 60 ? "mid" : "low"}>{score === null ? "—" : Math.round(score)}<small>/100</small></strong></div>
      <dl>{summaryItems(row, market).map(item => <div key={item.label}><dt>{item.label}</dt><dd data-tone={item.tone}>{item.value}</dd><dd className={styles.note}>{item.note}</dd></div>)}</dl>
    </div>
    <p className={styles.guide}>종합점수는 종목의 순위를 매기는 점수입니다. 스크리닝 통과 여부는 점수가 아니라 추세 조건 8가지{market === "KR" ? "와 실적 기준으" : ""}로 정합니다.</p>
    {conditions.length ? <div className={styles.block}><h3>추세 조건 8가지</h3><table className={styles.conditions}>
      <thead><tr><th scope="col">결과</th><th scope="col">조건</th><th scope="col">기준</th><th scope="col">이 종목</th></tr></thead>
      <tbody>{conditions.map(item => <tr key={item.id} data-pass={item.pass}><td><b>{item.pass ? "통과" : "미통과"}</b></td><th scope="row"><i>{item.mark}</i>{item.name}</th><td data-label="기준">{item.rule}</td><td data-label="이 종목">{(item.actual ?? "표시할 값이 없습니다").split(" · ").map((value, i) => <Fragment key={value}>{i ? " · " : ""}<span>{value}</span></Fragment>)}</td></tr>)}</tbody>
    </table></div> : null}
    {parts.length ? <div className={styles.block}><h3>항목별 점수<small>9개 항목의 합{penalty > 0 ? `에서 ${penalty}점을 뺀 값이` : "이"} 종합점수입니다</small></h3>
      {penalty > 0 ? <div className={styles.penalty}><b>감점 −{penalty}점</b><ul>{penaltyReasons(row).map(reason => <li key={reason}>{reason}</li>)}</ul></div> : null}
      <div className={styles.partGrid}>{parts.map(part => <article key={part.key} className={styles.part}>
        <h4>{part.name}</h4><b>{part.score.toFixed(1)}<small> / {part.max}점</small></b>
        <div className={styles.bar}><i style={{ width: `${Math.max(0, Math.min(100, part.score / part.max * 100))}%` }} /></div>
        <p className={styles.actual} data-assumed={part.assumed}>{part.actual}</p><p>{part.measures}. {part.rule}</p>
      </article>)}</div>
    </div> : <p className={styles.empty}>이 회차의 항목별 점수는 제공되지 않습니다.</p>}
  </>;
}
