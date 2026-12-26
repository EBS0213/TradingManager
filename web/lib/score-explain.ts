// 트레이딩 점수의 '왜' 를 말로 풉니다. 점수는 스크리너가 계산한 값을 그대로 쓰고, 여기서는 다시 계산하지 않습니다.
// 기준값은 screening-criteria.json 한 곳에만 있고, screener/tests/test_criteria.py 가 실제 계산식과 같은지 확인합니다.
import criteria from "./screening-criteria.json" with { type: "json" };

export type Market = "KR" | "US";
export type ScoreRow = Record<string, unknown>;
export type Condition = { id: string; mark: string; name: string; rule: string; actual: string | null; pass: boolean };
export type SummaryItem = { label: string; value: string; note: string; tone?: "good" | "bad" };
export type Part = { key: string; name: string; measures: string; rule: string; actual: string; assumed: boolean; score: number; max: number };

const MARKS = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧"];
const { conditions: C, earnings: E, growth: G, penalty: P } = criteria;

export function numeric(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
const text = (value: unknown) => typeof value === "string" ? value : "";
const trim = (value: number, digits: number) => Number(value.toFixed(digits)).toLocaleString("ko-KR", { maximumFractionDigits: digits });
const signed = (ratio: number, digits = 1) => `${ratio > 0 ? "+" : ratio < 0 ? "−" : ""}${trim(Math.abs(ratio) * 100, digits)}%`;
const share = (ratio: number, digits = 1) => `${trim(ratio * 100, digits)}%`;
const money = (value: number, market: Market) => market === "US"
  ? `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : `${Math.round(value).toLocaleString("ko-KR")}원`;
const growthText = (value: number | null) => value === null ? null : value >= 900 ? "흑자 전환" : signed(value);

export const excluded = (row: ScoreRow) => Boolean(text(row["제외사유"]));

export function conditionList(row: ScoreRow, market: Market): Condition[] {
  if (excluded(row) || typeof row.c1 !== "boolean") return [];
  const n = (key: string) => numeric(row[key]);
  const price = n("현재가"), ma50 = n("50일선"), ma150 = n("150일선"), ma200 = n("200일선"), before = n("200일선_1개월전");
  const low = n("저점대비"), high = n("고점대비"), rs = n("RS");
  const show = (...items: [string, number | null][]) => items.some(([, value]) => value === null) ? null
    : items.map(([label, value]) => `${label} ${money(value as number, market)}`).join(" · ");
  const rows: [string, string, string | null][] = [
    ["주가가 중기·장기 평균보다 높음", "현재가 > 150일선, 200일선", show(["현재가", price], ["150일선", ma150], ["200일선", ma200])],
    ["중기 평균이 장기 평균보다 높음", "150일선 > 200일선", show(["150일선", ma150], ["200일선", ma200])],
    ["장기 평균이 오르는 중", `200일선 > ${C.maLookback}거래일 전 200일선`, show(["지금", ma200], [`${C.maLookback}거래일 전`, before])],
    ["단기 평균이 가장 높음", "50일선 > 150일선, 200일선", show(["50일선", ma50], ["150일선", ma150], ["200일선", ma200])],
    ["주가가 단기 평균보다 높음", "현재가 > 50일선", show(["현재가", price], ["50일선", ma50])],
    ["1년 최저가에서 충분히 오름", `52주 최저가보다 ${signed(C.low52 - 1, 0)} 이상`, low === null ? null : `최저가보다 ${signed(low)}`],
    ["1년 최고가에서 멀지 않음", `52주 최고가보다 ${signed(C.high52 - 1, 0)} 이내`, high === null ? null : `최고가보다 ${signed(high)}`],
    ["시장보다 강하게 오름", `RS 순위 ${C.rs} 이상`, rs === null ? null : `RS ${rs}`],
  ];
  return rows.map(([name, rule, actual], i) => ({ id: `c${i + 1}`, mark: MARKS[i], name, rule, actual, pass: row[`c${i + 1}`] === true }));
}

/** 한국은 설치한 컴퓨터의 첫 16시 결과부터 기록합니다. 기록 시작일이 없는 회차는 첫 기록 전 결과입니다. */
const notStarted = (row: ScoreRow, market: Market) => market === "KR" && !text(row["기록시작일"]);
const sinceText = (row: ScoreRow) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text(row["기록시작일"])); return m ? `${+m[1]}년 ${+m[2]}월 ${+m[3]}일` : ""; };

export function summaryItems(row: ScoreRow, market: Market): SummaryItem[] {
  const list = conditionList(row, market), failed = list.filter(item => !item.pass), passed = list.length - failed.length;
  const marks = failed.map(item => item.mark).join("");
  const rs = numeric(row["RS"]), state = text(row["편입상태"]), verdict = text(row["실적판정"]), result = text(row["판정"]);
  const eps = growthText(numeric(row["EPS증가율"])), sales = growthText(numeric(row["매출증가율"]));
  const states: Record<string, [string, string]> = {
    NEW: ["새로 진입", "통과한 조건이 이번에 7가지 또는 8가지로 늘었습니다"],
    DOWN: ["한 단계 내려감", "8가지를 모두 통과하다가 7가지로 줄었습니다"],
    유지: ["유지 중", "지난 기록과 같은 수의 조건을 지키고 있습니다"],
    시작: ["기록 시작", "첫 기록이라 언제 들어왔는지는 알 수 없습니다"],
  };
  // 기록에 없는 종목도 잔류일은 0으로 오므로, 상태가 있을 때만 날수를 보여 줍니다.
  const recorded = Boolean(states[state]), days = numeric(row["잔류일"]) ?? 0;
  const unrecorded = notStarted(row, market) ? "아직 첫 기록 전입니다. 평일 16시 결과부터 기록합니다" : "8가지 중 7가지 이상 통과한 종목만 기록합니다";
  const since = sinceText(row);
  // RS = 백분위 × 98 + 1 (rules.py compute_rs)
  const top = rs === null ? null : Math.max(1, Math.round((1 - (rs - 1) / 98) * 100));
  const growth = `EPS ${eps ?? "자료 없음"}(기준 ${signed(E.eps, 0)})\n매출 ${sales ?? "자료 없음"}(기준 ${signed(E.sales, 0)})`;
  const earnings: SummaryItem = verdict === "충족" ? { label: "실적 판정", value: "충족", note: growth, tone: "good" }
    : verdict === "미달" ? { label: "실적 판정", value: "미달", note: `${growth}\n둘 다 넘어야 충족`, tone: "bad" }
    : { label: "실적 판정", value: "자료 없음", note: "최근 분기나 1년 전 실적이 없어 판정하지 못했습니다" };
  const decision: SummaryItem = result === "통과" ? { label: "스크리닝", value: "통과", tone: "good", note: `8가지 조건을 모두 통과했습니다${market === "KR" ? verdict === "충족" ? ". 실적 기준도 충족" : ". 실적은 자료가 없어 보지 않음" : ". 미국은 실적으로 탈락시키지 않음"}` }
    : result === "실적탈락" ? { label: "스크리닝", value: "실적 탈락", tone: "bad", note: "8가지 조건은 모두 통과했지만 실적 기준에 못 미칩니다" }
    : result === "탈락" ? { label: "스크리닝", value: "탈락", tone: "bad", note: `8가지를 모두 통과해야 합니다. ${failed.length ? `${marks} 미통과` : "일부 미통과"}` }
    : { label: "스크리닝", value: "—", note: "판정 결과가 없습니다" };
  return [
    decision,
    list.length ? { label: "추세 조건", value: `${passed}/8`, note: failed.length ? `8가지 중 ${passed}가지 통과 · ${marks} 미통과` : "8가지를 모두 통과했습니다", tone: failed.length ? undefined : "good" }
      : { label: "추세 조건", value: "—", note: "판정 결과가 없습니다" },
    { label: "RS 순위", value: rs === null ? "—" : String(rs), note: rs === null ? "주가 이력이 부족해 계산하지 못했습니다" : `${market === "KR" ? "한국" : "미국"} 종목 중 상위 약 ${top}%. ${C.rs} 이상이면 통과\n최근 1년 수익률 순위이며 3개월을 가장 크게 봅니다` },
    earnings,
    { label: "편입 상태", value: states[state]?.[0] ?? "—", note: states[state]?.[1] ?? unrecorded },
    { label: "조건 유지", value: recorded ? `${days}일` : "—", note: recorded ? `같은 수의 조건을 이어서 지킨 날수입니다${since ? `\n${since}부터 셉니다` : ""}` : unrecorded },
  ];
}

export function scoreValues(row: ScoreRow): number[] {
  try {
    const values: unknown = typeof row["점수내역"] === "string" ? JSON.parse(row["점수내역"]) : row["점수내역"];
    return Array.isArray(values) && values.length === 9 && values.every(value => numeric(value) !== null) ? values.map(Number) : [];
  } catch { return []; }
}

export function scoreParts(row: ScoreRow, market: Market): Part[] {
  const n = (key: string) => numeric(row[key]);
  return scoreValues(row).map((score, index) => {
    const item = criteria.score[market][index] as { key: string; weight: number; full: number; zero: number; missing: number };
    const middle = `배점의 ${share(item.missing, 0)}만 받음`;
    // 값이 비었을 때: 점수가 "자료 없음" 점수와 같으면 그렇게 적고, 아니면(거래정지·옛 회차) 값이 없다고만 적습니다.
    const missing = (reason: string) => Math.abs(score - item.weight * item.missing) < 0.006 ? { actual: `${reason}. ${middle}`, assumed: true } : { actual: "표시할 값이 없습니다", assumed: false };
    const value = (key: string, show: (v: number) => string, reason = "자료 없음") => { const v = n(key); return v === null ? missing(reason) : { actual: show(v), assumed: false }; };
    const growth = (key: string, prevKey: string, label: string) => {
      const v = n(key), state = text(row["EPS상태"]), previous = n(prevKey);
      if (v === null && market === "US" && label === "매출" && score === 0) return { actual: "매출이 없는 적자 회사라 0점", assumed: false };
      if (v === null && market === "US" && state in G.loss) return { actual: `${label === "매출" ? "매출 자료 없음, " : ""}${state.replace("적자", "적자 ")} · 배점의 ${share(G.loss[state as keyof typeof G.loss], 0)}`, assumed: true };
      if (v === null) return missing("비교할 실적 없음");
      if (v >= 900) return { actual: `적자에서 흑자로 전환 · 배점의 ${share(G.turnaround, 0)}`, assumed: false };
      const small = market === "KR" && previous !== null && Math.abs(previous) < G.smallBase && v >= 1;
      return { actual: `1년 전보다 ${signed(v)}${small ? ` · 1년 전 값이 작아 배점의 ${share(G.smallBaseCap, 0)}까지만` : ""}`, assumed: false };
    };
    const byKey: Record<string, () => [string, string, string, { actual: string; assumed: boolean }]> = {
      EPS: () => ["EPS 성장", "최근 분기 주당순이익이 1년 전보다 얼마나 늘었는지", `${signed(E.eps, 0)} 이상이면 만점`, growth("EPS증가율", "EPS전년", "EPS")],
      매출: () => ["매출 성장", "최근 분기 매출이 1년 전보다 얼마나 늘었는지", `${signed(E.sales, 0)} 이상이면 만점`, growth("매출증가율", "매출전년", "매출")],
      수급: () => ["외국인·기관 수급", "최근 20일 동안 외국인과 기관이 샀는지 팔았는지", "둘 다 순매수면 만점", (() => {
        const label: Record<string, string> = { 쌍끌이: "외국인과 기관 모두 순매수", 외인: "외국인만 순매수", 기관: "기관만 순매수", 이탈: "외국인과 기관 모두 순매수가 아님" };
        const state = text(row["수급판정"]);
        return label[state] ? { actual: label[state], assumed: false } : missing("수급 자료 없음");
      })()],
      고점: () => ["52주 최고가와의 거리", "1년 최고가에 얼마나 가까운지", `최고가면 만점, ${signed(item.zero, 0)}면 0점`, value("고점대비", v => `최고가보다 ${signed(v)}`)],
      VCP: () => ["가격 폭 축소", "쉬어 가는 동안 가격의 출렁임이 줄었는지", `처음의 ${trim(item.full, 2)}배 이하면 만점, ${trim(item.zero, 2)}배면 0점`, value("수축비", v => `처음의 ${trim(v, 2)}배${text(row["수축_추세"]) === "수축" ? " · 차례로 줄어 60% 이상 보장" : ""}`, "잴 수 없음")],
      지속: () => ["추세 지속", "조건을 며칠째 지키고 있는지", `${item.full}일 이상이면 만점`, (() => { const v = text(row["편입상태"]) ? n("잔류일") ?? 0 : null; return v === null ? missing(notStarted(row, market) ? "아직 첫 기록 전" : "7가지 이상 통과한 기록 없음") : { actual: `${v}일째${v === 0 ? ` · ${middle}` : ""}`, assumed: false }; })()],
      변동: () => ["하루 가격 폭", "최근 5일 동안 하루 고가와 저가의 차이", `${share(item.full, 0)} 이하면 만점, ${share(item.zero, 0)} 이상이면 0점`, value("일중변동5", v => `하루 평균 ${share(v)}`)],
      범위: () => ["10일 가격 범위", "최근 10일 최고가와 최저가의 차이", `${share(item.full, 0)} 이하면 만점, ${share(item.zero, 0)} 이상이면 0점`, value("범위10", v => `차이 ${share(v)}`)],
      고가: () => ["20일 최고가와의 거리", "최근 20일 최고가에 얼마나 가까운지", `${signed(item.full, 0)} 이내면 만점, ${signed(item.zero, 0)} 아래면 0점`, value("고가20근접", v => `최고가보다 ${signed(v)}`)],
      마름: () => ["거래량 감소", "최근 5일 거래량이 50일 평균보다 줄었는지", `${trim(item.full, 2)}배 이하면 만점, ${trim(item.zero, 2)}배 이상이면 0점`, value("거래량5_50", v => `50일 평균의 ${trim(v, 2)}배`)],
    };
    const [name, measures, rule, result] = byKey[item.key]();
    return { key: item.key, name, measures, rule, ...result, score, max: item.weight };
  });
}

/** 감점 사유를 문장으로. 스크리너가 보낸 사유(점수 포함)를 읽기 쉬운 말로만 바꿉니다. */
export function penaltyReasons(row: ScoreRow): string[] {
  return text(row["감점사유"]).split(" · ").filter(Boolean).map(reason => {
    const points = reason.match(/\(−([\d.]+)\)/)?.[1], tail = points ? ` (−${points}점)` : "";
    const ext = reason.match(/20일선 \+(\d+)% 확장/), high = reason.match(/5일 고점 대비 (-?\d+)%/), drop = reason.match(/(-?[\d.]+)%·거래량 ([\d.]+)배/);
    if (ext) { const limit = P.extended.find(([, p]) => String(p) === points)?.[0]; return `주가가 20일 평균보다 ${ext[1]}% 높아 단기에 많이 올랐습니다${limit ? `. 기준 ${share(limit, 0)} 초과` : ""}${tail}`; }
    if (reason.startsWith("20일선 아래")) return `주가가 20일 평균보다 낮습니다${tail}`;
    if (high) return `최근 5일 최고가보다 ${high[1].replace("-", "")}% 내렸습니다. 기준 ${share(-P.fromHigh5[0], 0)} 이상 하락${tail}`;
    if (drop) return `거래량이 평소의 ${drop[2]}배로 늘면서 ${drop[1].replace("-", "")}% 내렸습니다${tail}`;
    return reason;
  });
}
