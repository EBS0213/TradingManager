"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Asset, Point } from "./data";
import { asOf, change, direction, number, valid } from "./data";
import { calculateVolatilityMetrics } from "../bloomberg/lib/volatility";
import { useRestoredView, useSavedView } from "../app/HistoryView";
import TradingScore from "./TradingScore";
import StockPriceChart from "./StockPriceChart";
import { exactInput } from "@/lib/search-input";
import { CompanyCalls, CompanyResearch } from "./CompanyReports";
import styles from "./EquityResearch.module.css";

type Source = { name: string; url: string };
type Candle = Omit<Point, "open" | "high" | "low" | "volume"> & {
  open?: number | null; high?: number | null; low?: number | null; volume?: number | null; isComplete?: boolean | null;
};
type UniverseItem = {
  symbol: string; name: string; price: number | null; open: number | null; high: number | null; low: number | null;
  volume: number | null; marketCap?: number | null; turnover?: number | null; changePercent: number | null; previousClose: number | null;
  asOf: string | null; currency: string; sector?: string; status?: string;
  industry?: string; score?: number | null; rs?: number | null; passed?: boolean;
};
type LiveQuote = { symbol: string; price: number; change: number; changePercent: number; previousClose: number | null; open: number | null; high: number | null; low: number | null; volume: number | null; asOf: string; marketStatus: string | null; delayMinutes: number | null; extended: { session: string; open: boolean; price: number; change: number | null; changePercent: number | null; asOf: string } | null };
const EMPTY_LIVE: Record<string, LiveQuote> = {};
// 네이버 시세 한 응답에서 가격·등락·전일 종가·거래량·체결 시각을 함께 바꾼다(옛 값이 섞이지 않게).
function withLive<T extends { price: number | null; changePercent: number | null; asOf: string | null }>(row: T, live?: LiveQuote): T {
  if (!live) return row;
  const next = { ...row, price: live.price, changePercent: live.changePercent, asOf: live.asOf, previousClose: live.previousClose, change: live.change, status: live.marketStatus === "OPEN" ? "live" : "closed" } as Record<string, unknown>;
  if (live.open !== null) next.open = live.open;
  if (live.high !== null) next.high = live.high;
  if (live.low !== null) next.low = live.low;
  if (live.volume !== null) next.volume = live.volume;
  const oldPrice = row.price;
  if (live.volume !== null && "turnover" in next) next.turnover = live.price * live.volume;
  if (typeof next.marketCap === "number" && valid(oldPrice) && oldPrice > 0) next.marketCap = next.marketCap * live.price / oldPrice;
  const history = next.history as Candle[] | undefined;
  if (Array.isArray(history) && history.length) {
    const day = live.asOf.slice(0, 10), last = history[history.length - 1];
    const bar: Candle = { time: day, value: live.price, open: live.open ?? live.price, high: live.high ?? live.price, low: live.low ?? live.price, volume: live.volume ?? null, isComplete: live.marketStatus !== "OPEN" };
    if (last.time === day) next.history = [...history.slice(0, -1), { ...last, ...bar }];
    else if (last.time < day) next.history = [...history, bar];
  }
  return next as T;
}
function liveText(live: LiveQuote) {
  if (live.marketStatus === "OPEN") return live.delayMinutes ? `${live.delayMinutes}분 지연 시세 · 네이버` : "실시간 시세 · 네이버";
  return "장 마감 · 마지막 체결가 · 네이버";
}
type UniverseResponse = {
  items: UniverseItem[]; total: number; matched: number; page: number; pageSize: number;
  source?: Source | string; note?: string; status: string; totalEtfs?:number; industry?: string; industryKnown?: boolean; passed?: number; stamp?: string | null;
  sectorGroups?:{id:string;label:string;count:number}[];
};
type Quarter = { period: string; revenue: number | null; eps: number | null; revenueGrowthPercent: number | null; epsGrowthPercent: number | null };
type Fundamentals = {
  snapshotAsOf?: string | null; eps?: number | null; epsPrior?: number | null; epsGrowthPercent?: number | null; epsBasis?: string;
  revenue?: number | null; revenuePrior?: number | null; revenueGrowthPercent?: number | null; revenueUnit?: string;
  marketSource?:Source;marketAsOf?:string|null;rangeSource?:Source;rangeAsOf?:string|null;profitabilityPeriod?:string;profitabilityAsOf?:string|null;profitabilitySource?:Source;enterpriseToEbitda?:number|null;
  financialPeriod?:string;financialBasis?:string;financialSource?:Source;operatingIncome?:number|null;netIncome?:number|null;netMarginPercent?:number|null;operatingMarginPercent?:number|null;roePercent?:number|null;roePeriod?:string;
  per?:number|null;pbr?:number|null;dividendYieldPercent?:number|null;
  high52?: number | null; low52?: number | null; quarters?: Quarter[]; source?: Source;
};
type EquityItem = Omit<Asset, "history"> & {
  open?: number | null; high?: number | null; low?: number | null; history: Candle[];
  profile?: { description?: string; website?: string; employees?: number | null; exchange?: string; industry?: string; sharesOutstanding?: number | null; sharesAsOf?:string|null;floatShares?:number|null;floatSource?:Source;floatRetrievedAt?:string;source?:Source; marketCap?: number | null };
  fundamentals?: Fundamentals | null;
  consensus?:{mean?:number|null;high?:number|null;low?:number|null;count?:number|null;asOf?:string;retrievedAt?:string;source?:Source};
  yahooStatus?:string;
  trailingFinancials?:{currency:string|null;revenue:number|null;netIncome:number|null;eps:number|null;ebitda:number|null;financialAsOf:string|null;source:Source;retrievedAt:string};
  etf?:{issuer?:string|null;nav?:number|null;totalAssets?:number|null;expenseRatioPercent?:number|null;underlyingIndex?:string|null;category?:string|null;holdings?:{symbol:string;name:string;weightPercent:number}[];holdingsUnavailable?:string|null;holdingsStatus?:string|null;holdingsAsOf?:string|null;source?:unknown;positions?:{cash?:number|null;stock?:number|null;bond?:number|null;other?:number|null};leverage?:{multiple:number;direction:string;label:string;underlying?:string|null;text:string}|null;return1mPercent?:number|null;return3mPercent?:number|null;return1yPercent?:number|null}|null;
};
type DetailResponse = { item: EquityItem | null; errors?: string[]; note?: string; status?: string };
type StockNews = { title: string; url: string; source: string; day?: string; time?: string };
type NewsResponse = { ok: boolean; items: StockNews[]; source?: string };
type Tab = "overview" | "financials" | "technicals" | "news" | "trading" | "research" | "calls";
type Metric = { label: string; value: ReactNode; note?: string; tone?: string };
type Props = { assetClass?: "all" | "etf"; sectorMode?:boolean; initialSearch?: string; peerSymbol?: string; onNavigate: (page: string) => void };
const EMPTY_CANDLES: Candle[] = [];
const EMPTY_ITEMS: UniverseItem[] = [];
const EMPTY_QUARTERS: Quarter[] = [];

function safeUrl(value?: string) {
  if (!value) return undefined;
  if (/^\/#(?:terminal|trading)\//.test(value) && !/[\\\u0000-\u0020]/.test(value)) return value;
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) ? url.href : undefined; } catch { return undefined; }
}

async function readApi<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`자료를 불러오지 못했습니다. (HTTP ${response.status})`);
  return response.json();
}

function sourceName(source?: Source | string) { return typeof source === "string" ? source : source?.name || "공급원 미확인"; }
function description(value?:string,fallback="등록된 기업 설명이 없습니다.") { return value?.replace(/<br\s*\/?\s*>/gi,"\n").replace(/<[^>]*>/g," ").replace(/&nbsp;/gi," ").replace(/[ \t]{2,}/g," ").trim() || fallback; }
function unitValue(value: unknown, unit: string, compact = false) { return valid(value) ? `${number(value, compact)} ${unit}` : "—"; }
function percent(value: unknown) { return valid(value) ? `${number(value)}%` : "—"; }
function statusText(status?: string) { return status === "stale" ? "이전 관측 자료" : status === "unavailable" ? "자료 미제공" : "관측 시세 · 지연 자료"; }
function average(values: number[], count: number) { return values.length >= count ? values.slice(-count).reduce((sum, value) => sum + value, 0) / count : null; }
function observedReturn(values: number[], count: number) { return values.length > count && values[values.length - count - 1] > 0 ? (values[values.length - 1] / values[values.length - count - 1] - 1) * 100 : null; }

function EtfHoldings({ etf }: { etf?: EquityItem["etf"] }) {
  if (!etf) return null;
  const rows = etf.holdings || [];
  if (rows.length) return <table className={styles.etfHoldings}><caption>상위 편입 종목 (최대 10개){etf.holdingsAsOf?` · 기준일 ${etf.holdingsAsOf}`:""}</caption><thead><tr><th scope="col">종목</th><th scope="col">이름</th><th scope="col">비중</th></tr></thead><tbody>{rows.map(h => <tr key={h.symbol}><td>{h.symbol}</td><td>{h.name}</td><td>{number(h.weightPercent)}%</td></tr>)}</tbody></table>;
  if (etf.holdingsUnavailable) return <p className={styles.panelNote}>{etf.holdingsUnavailable}</p>;
  const p = etf.positions;
  return <p className={styles.panelNote}>개별 편입 종목이 공시되지 않았습니다. 스왑·선물 같은 파생상품으로 운용하는 상품은 이렇게 표시됩니다.{p && valid(p.other) ? ` 자산 구성: 현금 ${number(p.cash ?? 0)}% · 주식 ${number(p.stock ?? 0)}% · 채권 ${number(p.bond ?? 0)}% · 기타(파생 등) ${number(p.other)}%` : ""}</p>;
}

function Panel({ title, code, children, className = "" }: { title: string; code?: string; children: ReactNode; className?: string }) {
  return <section className={`${styles.panel} ${className}`}><div className={styles.panelHead}><h2>{title}</h2>{code ? <span>{code}</span> : null}</div>{children}</section>;
}

function Metrics({ rows }: { rows: Metric[] }) {
  return <dl className={styles.metrics}>{rows.map(row => <div key={row.label}><dt>{row.label}</dt><dd className={row.tone}>{row.value}</dd></div>)}</dl>;
}



function Retry({ text, onRetry, fetching }: { text: string; onRetry: () => void; fetching?: boolean }) {
  return <div className={styles.notice} role="alert"><span>{text}</span><button type="button" onClick={onRetry} disabled={fetching}>{fetching ? "조회 중…" : "다시 조회"}</button></div>;
}

function PriceHistory({ candles, currency, symbol, historyStatus }: { candles: Candle[]; currency: string; symbol: string; historyStatus?: string }) {
  const [count, setCount] = useState(60);
  const [display, setDisplay] = useState<"candle" | "line" | "table">("candle");
  const [cursor, setCursor] = useState<number | null>(null);
  const chartDescriptionId = useId();
  const points = count === 0 ? candles : candles.slice(-count);
  const selected = points.length ? points[Math.min(cursor ?? points.length - 1, points.length - 1)] : undefined;
  const low = points.length ? Math.min(...points.map(point => valid(point.low) ? Math.min(point.low, point.value) : point.value)) : 0;
  const high = points.length ? Math.max(...points.map(point => valid(point.high) ? Math.max(point.high, point.value) : point.value)) : 0;
  const spread = high - low || Math.max(Math.abs(high) * .02, 1);
  const floor = low - spread * .08, ceiling = high + spread * .08;
  const chartLeft = 18, chartRight = 646, priceTop = 22, priceBottom = 263, volumeTop = 290, volumeBottom = 341;
  const x = (index: number) => chartLeft + (index + .5) * (chartRight - chartLeft) / Math.max(points.length, 1);
  const y = (value: number) => priceBottom - (value - floor) / (ceiling - floor) * (priceBottom - priceTop);
  const volumeValues = points.flatMap(point => valid(point.volume) && point.volume >= 0 ? [point.volume] : []);
  const maxVolume = volumeValues.length ? Math.max(...volumeValues) : 0;
  const candleWidth = Math.max(1.2, Math.min(12, (chartRight - chartLeft) / Math.max(points.length, 1) * .62));
  const linePath = points.map((point, index) => `${index ? "L" : "M"}${x(index)},${y(point.value)}`).join(" ");
  const selectedIndex = selected ? points.indexOf(selected) : -1;

  return <>
    <div className={styles.chartToolbar}>
      <div className={styles.buttonGroup} aria-label="일봉 관측 범위">{[[5, "5일"], [20, "20일"], [60, "60일"], [0, "전체"]].map(([value, label]) => <button key={value} type="button" aria-pressed={count === value} onClick={() => { setCount(Number(value)); setCursor(null); }}>{label}</button>)}</div>
      <div className={styles.buttonGroup} aria-label="가격 표시 방식">{([["candle", "캔들"], ["line", "선"], ["table", "표"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={display === value} onClick={() => setDisplay(value)}>{label}</button>)}</div>
      <span className={styles.muted}>{currency} · 거래일 기준</span>
    </div>
    {historyStatus === "stale" ? <p className={styles.inlineWarning}>일봉 갱신 실패 · 이전 자료</p> : null}
    {selected ? <div className={styles.ohlcReadout}><strong>{selected.time}</strong>{[["O", selected.open], ["H", selected.high], ["L", selected.low], ["C", selected.value]].map(([label, value]) => <span key={String(label)}>{label} <b>{number(value)}</b></span>)}<span>V <b>{number(selected.volume, true)}</b></span>{selected.isComplete === false ? <em>미완료 일봉</em> : null}</div> : null}
    {!points.length ? <div className={styles.empty}>제공된 일봉이 없습니다. 시세와 일봉의 제공 범위는 다를 수 있습니다.</div>
      : display === "table" ? <div className={styles.historyTable}><table><caption className={styles.srOnly}>{symbol} 관측 일봉, 가격 단위 {currency}, 거래량 단위 주</caption><thead><tr><th scope="col">거래일</th><th scope="col">시가</th><th scope="col">고가</th><th scope="col">저가</th><th scope="col">종가</th><th scope="col">거래량</th></tr></thead><tbody>{[...points].reverse().map(point => <tr key={point.time}><th scope="row">{point.time}{point.isComplete === false ? " *" : ""}</th><td>{number(point.open)}</td><td>{number(point.high)}</td><td>{number(point.low)}</td><td>{number(point.value)}</td><td>{number(point.volume)}</td></tr>)}</tbody></table></div>
        : <div className={styles.chart}>
          <p className={styles.srOnly} id={chartDescriptionId}>관측 일봉입니다. 차트에 초점을 맞춘 뒤 좌우 방향키로 날짜를 선택하거나 표 보기에서 전체 값을 확인할 수 있습니다.</p>
          <svg viewBox="0 0 730 367" role="img" aria-label={`${symbol} ${points[0].time}부터 ${points[points.length - 1].time}까지 ${currency} 가격 차트`} aria-describedby={chartDescriptionId} tabIndex={0}
            onPointerMove={event => { const box = event.currentTarget.getBoundingClientRect(); const position = (event.clientX - box.left) / box.width * 730; setCursor(Math.max(0, Math.min(points.length - 1, Math.floor((position - chartLeft) / (chartRight - chartLeft) * points.length)))); }}
            onPointerLeave={() => setCursor(null)}
            onKeyDown={event => { if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return; event.preventDefault(); setCursor(old => event.key === "Home" ? 0 : event.key === "End" ? points.length - 1 : Math.max(0, Math.min(points.length - 1, (old ?? points.length - 1) + (event.key === "ArrowRight" ? 1 : -1)))); }}>
            {[0, .25, .5, .75, 1].map(tick => { const value = floor + (ceiling - floor) * tick; return <g key={tick}><line x1={chartLeft} x2={chartRight} y1={y(value)} y2={y(value)} stroke="#292929" strokeDasharray="3 4" /><text x="660" y={y(value) + 4}>{number(value)}</text></g>; })}
            {display === "line" ? <path d={linePath} fill="none" stroke="#f0ac43" strokeWidth="1.7" vectorEffect="non-scaling-stroke" /> : points.map((point, index) => {
              const complete = valid(point.open) && valid(point.high) && valid(point.low) && point.high >= point.low;
              const color = valid(point.open) && point.value < point.open ? "#ff7185" : "#31d7a0";
              return complete ? <g key={point.time}><line x1={x(index)} x2={x(index)} y1={y(point.high as number)} y2={y(point.low as number)} stroke={color} strokeWidth="1" /><rect x={x(index) - candleWidth / 2} y={Math.min(y(point.open as number), y(point.value))} width={candleWidth} height={Math.max(1, Math.abs(y(point.open as number) - y(point.value)))} fill={color} /></g> : <circle key={point.time} cx={x(index)} cy={y(point.value)} r="2" fill="#f0ac43" />;
            })}
            <line x1={chartLeft} x2={chartRight} y1="280" y2="280" stroke="#363636" />
            {points.map((point, index) => valid(point.volume) && point.volume >= 0 && maxVolume > 0 ? <rect key={`v-${point.time}`} x={x(index) - candleWidth / 2} y={volumeBottom - point.volume / maxVolume * (volumeBottom - volumeTop)} width={candleWidth} height={point.volume / maxVolume * (volumeBottom - volumeTop)} fill={valid(point.open) && point.value < point.open ? "#703442" : "#21674e"} /> : null)}
            <text x="660" y="301">거래량</text><text x="660" y="320">{maxVolume > 0 ? number(maxVolume, true) : "—"}</text>
            {cursor !== null && selected ? <g><line x1={x(selectedIndex)} x2={x(selectedIndex)} y1={priceTop} y2={volumeBottom} stroke="#a7a7a7" strokeDasharray="3 3" /><circle cx={x(selectedIndex)} cy={y(selected.value)} r="3" fill="#fff" /></g> : null}
            <text x={chartLeft} y="360">{points[0].time}</text><text x={chartRight} y="360" textAnchor="end">{points[points.length - 1].time}</text>
          </svg>
        </div>}
    
  </>;
}

function RangePanel({ item, candles }: { item: EquityItem; candles: Candle[] }) {
  const fundamentals = item.fundamentals;
  const has52 = valid(fundamentals?.low52) && valid(fundamentals?.high52) && fundamentals.high52 >= fundamentals.low52;
  const lows = candles.flatMap(point => valid(point.low) ? [point.low] : []), highs = candles.flatMap(point => valid(point.high) ? [point.high] : []);
  const low = has52 ? fundamentals!.low52! : lows.length ? Math.min(...lows) : null;
  const high = has52 ? fundamentals!.high52! : highs.length ? Math.max(...highs) : null;
  const position = valid(low) && valid(high) && high > low && valid(item.price) ? Math.max(0, Math.min(100, (item.price - low) / (high - low) * 100)) : null;
  return <Panel title="가격 범위" code={has52 ? "52 WEEK RANGE" : "OBSERVED RANGE"}>
    <Metrics rows={[{ label: has52 ? "52주 최고" : "관측 최고", value: unitValue(has52 ? fundamentals?.high52 : high, item.currency) }, { label: has52 ? "52주 최저" : "관측 최저", value: unitValue(has52 ? fundamentals?.low52 : low, item.currency) }]} />
    {valid(low) && valid(high) ? <div className={styles.range}><div className={styles.rangeLabels}><span>{number(low)}</span><span>{number(high)}</span></div><div className={styles.rangeTrack}>{position !== null ? <i style={{ left: `${position}%` }} /> : null}</div></div> : <p className={styles.panelNote}>가격 범위 자료가 없습니다.</p>}
    
  </Panel>;
}

function Financials({ item }: { item: EquityItem }) {
  const fundamentals = item.fundamentals;
  const quarters = fundamentals?.quarters ?? EMPTY_QUARTERS;
  return <div className={styles.financials}>
    <Panel title="최근 저장 실적" code="REPORTED FINANCIALS"><Metrics rows={[
      { label: "매출", value: unitValue(fundamentals?.revenue, fundamentals?.revenueUnit || item.currency, true) },
      { label: "전년 매출", value: unitValue(fundamentals?.revenuePrior, fundamentals?.revenueUnit || item.currency, true) },
      { label: "매출 전년 대비", value: percent(fundamentals?.revenueGrowthPercent), tone: direction(fundamentals?.revenueGrowthPercent) },
      { label: "주당순이익", value: unitValue(fundamentals?.eps, `${item.currency}/주`) },
      { label: "전년 주당순이익", value: unitValue(fundamentals?.epsPrior, `${item.currency}/주`) },
      { label: fundamentals?.epsBasis === "순이익" ? "순이익 성장 (대체 지표)" : "EPS 전년 대비", value: percent(fundamentals?.epsGrowthPercent), tone: direction(fundamentals?.epsGrowthPercent) },
      { label: "영업이익", value: unitValue(fundamentals?.operatingIncome,item.currency,true) },
      { label: "당기순이익", value: unitValue(fundamentals?.netIncome,item.currency,true) },
    ]} /></Panel>
    {item.trailingFinancials?.currency ? <Panel title="최근 12개월 실적" code="TTM"><Metrics rows={[
      {label:"매출",value:unitValue(item.trailingFinancials.revenue,item.trailingFinancials.currency,true)},
      {label:"순이익",value:unitValue(item.trailingFinancials.netIncome,item.trailingFinancials.currency,true)},
      {label:"희석 EPS",value:unitValue(item.trailingFinancials.eps,`${item.trailingFinancials.currency}/주`)},
      {label:"EBITDA",value:unitValue(item.trailingFinancials.ebitda,item.trailingFinancials.currency,true)},
    ]}/></Panel>:null}
    <Panel title="분기 실적" code={`${quarters.length} PERIODS`}>
      {quarters.length ? <div className={styles.financialTable}><table><caption className={styles.srOnly}>저장 분기별 실적. 매출 {item.currency}, EPS {item.currency}/주, 성장률 전년 동기 대비</caption><thead><tr><th scope="col">회계기간</th><th scope="col">매출 ({item.currency})</th><th scope="col">매출 YoY</th><th scope="col">EPS ({item.currency}/주)</th><th scope="col">{fundamentals?.epsBasis === "순이익" ? "순이익 YoY (대체)" : "EPS YoY"}</th></tr></thead><tbody>{quarters.map((quarter, index) => <tr key={`${quarter.period}-${index}`}><th scope="row">{quarter.period || "기간 미기재"}</th><td>{number(quarter.revenue)}</td><td className={direction(quarter.revenueGrowthPercent)}>{percent(quarter.revenueGrowthPercent)}</td><td>{number(quarter.eps)}</td><td className={direction(quarter.epsGrowthPercent)}>{percent(quarter.epsGrowthPercent)}</td></tr>)}</tbody></table></div> : <div className={styles.empty}>제공된 분기 이력이 없습니다.</div>}
      
    </Panel>
  </div>;
}

function Technicals({ item, candles, market }: { item: EquityItem; candles: Candle[]; market: "KR"|"US" }) {
  const completed = useMemo(() => candles.filter(point => point.isComplete !== false), [candles]);
  const closes = completed.map(point => point.value);
  const metrics = useMemo(() => calculateVolatilityMetrics({ dailyHistory: candles.map(({ time, value, isComplete }) => ({ time, value, isComplete })) }), [candles]);
  const vol20 = useMemo(() => calculateVolatilityMetrics({ dailyHistory: completed.slice(-21).map(({ time, value, isComplete }) => ({ time, value, isComplete })) }), [completed]);
  return <div className={styles.technicalGrid}>
    <Panel title="이동평균" code="DAILY CLOSE"><Metrics rows={[20, 50, 100, 200].map(days => ({ label: `${days}일 단순 이동평균`, value: unitValue(average(closes, days), item.currency), note: closes.length < days ? `${days}개 완료 관측 필요` : undefined }))} /></Panel>
    <Panel title="모멘텀·변동성" code="OBSERVED METRICS"><Metrics rows={[
      { label: "RSI 14", value: number(metrics.rsi14), note: "Wilder 평활 · 완료 일봉" },
      { label: "20일 실현변동성", value: closes.length >= 21 ? percent(vol20.annualizedVolatilityPct) : "—", note: "로그수익률 표본 표준편차 × √252" },
      { label: "계산에 사용한 일봉", value: `${closes.length}개` },
      { label: "최신 계산 기준일", value: completed.at(-1)?.time || "—" },
    ]} /></Panel>
    <Panel title="관측 기간 수익률" code="PRICE RETURN"><Metrics rows={[5, 20, 60].map(days => ({ label: `${days}거래일 가격 변화`, value: change(observedReturn(closes, days)), tone: direction(observedReturn(closes, days)), note: closes.length <= days ? `${days + 1}개 완료 종가 필요` : undefined }))} /><p className={styles.panelNote}></p></Panel>
    <div className={styles.technicalChart}><Panel title="가격·거래량" code={`${item.currency} · DAILY`}><StockPriceChart key={item.symbol} points={candles} currency={item.currency} symbol={item.symbol} market={market} historyStatus={item.historyStatus} /></Panel></div>
    
  </div>;
}

function CompanyNews({ symbol, name }: { symbol: string; name: string }) {
  const query = useQuery({ queryKey: ["fincept", "equity-news", symbol, name], queryFn: async ({ signal }) => {
    const data = await readApi<NewsResponse>(`/api/stocknews?${new URLSearchParams({ code: symbol, name })}`, signal);
    if (!data.ok || !Array.isArray(data.items)) throw new Error("종목 뉴스 응답을 확인할 수 없습니다.");
    return data;
  }, staleTime: 1_200_000, retry: 1, refetchOnWindowFocus: false });
  return <Panel title={`${symbol} 관련 뉴스`} code="COMPANY NEWS">
    
    {query.isError ? <Retry text="관련 뉴스를 불러오지 못했습니다." onRetry={() => { void query.refetch(); }} fetching={query.isFetching} /> : null}
    {query.isPending ? <div className={styles.empty} role="status">관련 뉴스를 조회하고 있습니다…</div> : query.data?.items.length ? <div className={styles.newsList}>{query.data.items.map((item, index) => {
      const href = safeUrl(item.url);
      return <article key={`${item.url}-${index}`}><div><time>{[item.day, item.time].filter(Boolean).join(" ") || "발행 시각 미제공"}</time></div><h3>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{item.title} ↗</a> : item.title}</h3></article>;
    })}</div> : !query.isError ? <div className={styles.empty}>현재 수집된 뉴스에서 이 종목과 일치하는 기사가 없습니다.</div> : null}
    <div className={styles.newsFooter}><button type="button" onClick={() => { void query.refetch(); }} disabled={query.isFetching}>{query.isFetching ? "조회 중…" : "뉴스 재조회"}</button></div>
  </Panel>;
}

function PeerTable({ items, market, known, selected, onChoose }: { items: UniverseItem[]; market: "KR" | "US"; known: boolean; selected: string; onChoose: (symbol: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // 누른 종목이 목록 아래쪽에 있어도 바로 보이게 한다(바깥 화면은 움직이지 않는다).
  useEffect(() => { const view = box.current, row = view?.querySelector<HTMLElement>('tr[aria-current="true"]'); if (view && row && (row.offsetTop + row.offsetHeight > view.scrollTop + view.clientHeight || row.offsetTop < view.scrollTop + 30)) view.scrollTop = row.offsetTop - view.clientHeight / 2; }, [selected, items.length]);
  return <div className={`${styles.universeTable} ${styles.peerTable}`} ref={box}><table><caption className={styles.srOnly}>같은 업종 종목 목록. 8조건 통과 종목이 먼저, 그 안에서 점수순입니다.</caption><thead><tr><th scope="col">종목 · 기업명</th><th scope="col">업종</th><th scope="col">점수</th><th scope="col">RS</th><th scope="col">현재가</th><th scope="col">등락률</th><th scope="col">거래대금({market === "KR" ? "KRW" : "USD"})</th></tr></thead><tbody>{items.map((row, index) => <Fragment key={row.symbol}>
    {known && (index === 0 || items[index - 1].passed !== row.passed) ? <tr className={styles.peerGroup}><th scope="colgroup" colSpan={7}>{row.passed ? "8조건 통과" : "8조건 미통과"}</th></tr> : null}
    <tr onClick={() => onChoose(row.symbol)} aria-current={row.symbol === selected ? "true" : undefined} className={row.symbol === selected ? styles.selected : undefined}><th scope="row"><button type="button" onClick={event => { event.stopPropagation(); onChoose(row.symbol); }} aria-pressed={row.symbol === selected}>{row.symbol}</button><button type="button" className={styles.companyButton} title={row.name} onClick={event => { event.stopPropagation(); onChoose(row.symbol); }}>{row.name}</button></th><td>{row.industry || "—"}</td><td>{number(row.score)}</td><td>{number(row.rs)}</td><td>{number(row.price)}</td><td className={direction(row.changePercent)}>{change(row.changePercent)}</td><td>{number(row.turnover, true)}</td></tr>
  </Fragment>)}</tbody></table>{known ? null : <p className={styles.panelNote}>이 종목은 아직 업종이 분류되지 않아 같은 업종 종목을 보여드릴 수 없습니다.</p>}</div>;
}

export default function EquityResearch({ initialSearch = "", peerSymbol = "", assetClass = "all", sectorMode = false, onNavigate }: Props) {
  const restored = useRestoredView<{ market: "US" | "KR"; sector: string; search: string; page: number; sort: string; symbol: string; tab: Tab; showList: boolean; anchor: string; peersOn: boolean; peerPage: number; held: string }>("equities");
  const [market, setMarket] = useState<"US" | "KR">(restored?.market ?? (sectorMode || /^[0-9][0-9A-Z]{5}$|[가-힣]/.test(peerSymbol || initialSearch) ? "KR" : "US"));
  const marketName = market === "KR" ? "한국" : "미국";
  const [sector, setSector] = useState(restored?.sector ?? "all");
  const [input, setInput] = useState(restored?.search ?? initialSearch);
  const [search, setSearch] = useState(restored?.search ?? initialSearch);
  const [page, setPage] = useState(restored?.page ?? 1);
  const [sort, setSort] = useState(restored?.sort ?? "marketCap");
  const [symbol, setSymbol] = useState(restored?.symbol ?? peerSymbol);
  // 스크리너에서 누른 종목(anchor)이 있으면 오른쪽 목록을 같은 업종으로 연다. held: 전체 목록으로 바꿔도 왼쪽에 그대로 둘 종목
  const [anchor, setAnchor] = useState(restored?.anchor ?? peerSymbol);
  const [peersOn, setPeersOn] = useState(restored?.peersOn ?? Boolean(peerSymbol));
  const [peerPage, setPeerPage] = useState(restored?.peerPage ?? 0);
  const [held, setHeld] = useState(restored?.held ?? "");
  const [showList, setShowList] = useState(restored?.showList ?? true);
  const [tab, setTab] = useState<Tab>(restored?.tab ?? "overview");
  const step = useSavedView("equities", { market, sector, search, page, sort, symbol, tab, showList, anchor, peersOn, peerPage, held });
  const [favorites, setFavorites] = useState<string[]>([]);
  const [actionNotice, setActionNotice] = useState("");
  useEffect(() => { try { const saved = JSON.parse(localStorage.getItem("tm26_fincept_watchlist") || "[]"); if (Array.isArray(saved)) setFavorites(saved.filter((value): value is string => typeof value === "string")); } catch { setActionNotice("관심 목록을 읽지 못했습니다. 브라우저 저장 설정을 확인하세요."); } }, []);
  const listId = useId();
  const tabId = useId();
  useEffect(() => { const timer = setTimeout(() => { if (input.trim() === search) return; setSearch(input.trim()); setPage(1); }, 300); return () => clearTimeout(timer); }, [input, search]);
  const universe = useQuery({ queryKey: ["fincept", "equities", "universe", market, assetClass, sectorMode ? sector : null, ...(peersOn ? ["peers", anchor, peerPage] : [search, page, sort])], queryFn: async ({ signal }) => {
    const params = peersOn ? new URLSearchParams({ peers: anchor, market, pageSize: "50", ...(peerPage ? { page: String(peerPage) } : {}) }) : new URLSearchParams({ q: search, page: String(page), pageSize: "50", sort, market, kind: assetClass });
    if (sectorMode) params.set("sector", sector);
    const data = await readApi<UniverseResponse>(`/api/terminal/equities?${params}`, signal);
    if (!Array.isArray(data.items)) throw new Error("종목 목록 응답을 확인할 수 없습니다.");
    return data;
  }, staleTime: 300_000, retry: 1, refetchOnWindowFocus: false });
  const rawItems = universe.data?.items ?? EMPTY_ITEMS;
  const keepSymbol = peersOn || (Boolean(held) && held === symbol && !search);
  const selectedSymbol = keepSymbol ? symbol : (rawItems.find(item => item.symbol === symbol) ?? rawItems[0])?.symbol || "";
  const liveSymbols = useMemo(() => market === "US" ? [...new Set([...rawItems.map(row => row.symbol), selectedSymbol].filter(Boolean))].slice(0, 60) : [], [market, rawItems, selectedSymbol]);
  const live = useQuery({ queryKey: ["fincept", "equities", "live", liveSymbols.join(",")], enabled: liveSymbols.length > 0, retry: 0, staleTime: 10_000, refetchInterval: 15_000, refetchOnWindowFocus: false, queryFn: async ({ signal }) => readApi<{ items: Record<string, LiveQuote>; status: string }>(`/api/terminal/equities/live?${new URLSearchParams({ symbols: liveSymbols.join(",") })}`, signal) });
  const liveMap = live.data?.items ?? EMPTY_LIVE;
  const items = useMemo(() => rawItems.map(row => withLive(row, liveMap[row.symbol])), [rawItems, liveMap]);
  const sectorLabel = (id?:string) => universe.data?.sectorGroups?.find(group => group.id === id)?.label || id || "—";
  const selectedRow: UniverseItem | undefined = items.find(item => item.symbol === selectedSymbol);
  const liveRows = items.filter(row => row.status === "live" || row.status === "closed");
  const stamp = market === "US" ? liveRows.map(row => row.asOf || "").filter(Boolean).sort().at(-1) || null : null;
  const staleCount = market === "US" && liveRows.length ? items.length - liveRows.length : 0;
  const detail = useQuery({ queryKey: ["fincept", "equities", "detail", market, selectedSymbol], enabled: Boolean(selectedSymbol), queryFn: async ({ signal }) => {
    const data = await readApi<DetailResponse>(`/api/terminal/equities?${new URLSearchParams({ symbol: selectedSymbol, market })}`, signal);
    if (data.item && data.item.symbol !== selectedSymbol) throw new Error("선택 종목과 응답 종목이 일치하지 않습니다.");
    return data;
  }, staleTime: 300_000, retry: 1, refetchOnWindowFocus: false });
  const rawItem = detail.data?.item;
  const item = useMemo(() => rawItem && liveMap[rawItem.symbol] ? withLive(rawItem as unknown as Parameters<typeof withLive>[0], liveMap[rawItem.symbol]) as unknown as typeof rawItem : rawItem, [rawItem, liveMap]);
  const fundamentals = item?.fundamentals;
  const candles = useMemo(() => {
    const unique = new Map<string, Candle>();
    for (const candle of item?.history ?? EMPTY_CANDLES) if (typeof candle.time === "string" && valid(candle.value) && candle.value > 0) unique.set(candle.time, candle);
    return [...unique.values()].sort((a, b) => a.time.localeCompare(b.time));
  }, [item?.history]);
  const completedVolumes = candles.filter(point => point.isComplete !== false).slice(-20).flatMap(point => valid(point.volume) && point.volume >= 0 ? [point.volume] : []);
  const hasFinancials = Boolean(fundamentals && ([fundamentals.eps, fundamentals.revenue, fundamentals.epsGrowthPercent, fundamentals.revenueGrowthPercent].some(valid) || fundamentals.quarters?.length));
  const shownTab = (tab === "financials" && !hasFinancials) || ((tab === "research" || tab === "calls") && item?.kind === "etf") ? "overview" : tab;
  const livePick = liveMap[selectedSymbol];
  const quote = item ?? selectedRow;
  const arrived = useRef(false);
  useEffect(() => { if ((initialSearch || peerSymbol) && item && !arrived.current) { arrived.current = true; document.querySelector('[aria-label="선택 종목 시세"]')?.scrollIntoView({ block: "start" }); } }, [initialSearch, peerSymbol, item]);
  const quoteChange = livePick ? livePick.change : item && valid(item.change) ? item.change : null;
  const currency = quote?.currency || "USD";
  const pages = Math.max(1, Math.ceil((universe.data?.matched || 0) / (universe.data?.pageSize || 50)));
  const displayedPage = universe.data?.page || page;
  const tabs: [Tab, string][] = [["overview", "개요"], ...(hasFinancials ? [["financials", "재무"] as [Tab, string]] : []), ["technicals", "기술"], ["news", "뉴스"], ...(item?.kind !== "etf" ? [["trading", "트레이딩"], ["research", "리서치 보고서"], ["calls", "컨퍼런스콜"]] as [Tab, string][] : [])];
  const choose = (nextSymbol: string) => { if (nextSymbol !== selectedSymbol) step(); setSymbol(nextSymbol); setHeld(""); setTab("overview"); };
  const showPeers = (on: boolean) => { if (on === peersOn) return; step(); setPeersOn(on); if (on) { setInput(""); setSearch(""); setPeerPage(0); setSymbol(anchor); setHeld(""); if (symbol !== anchor) setTab("overview"); } else { setPage(1); setHeld(symbol); } };
  const goPage = (next: number) => peersOn ? setPeerPage(next) : setPage(next);
  const refresh = () => { void universe.refetch(); if (selectedSymbol) void detail.refetch(); };
  const toggleFavorite = () => {
    if (!selectedSymbol) return;
    try {
      const saved = JSON.parse(localStorage.getItem("tm26_fincept_watchlist") || "[]");
      const current: string[] = Array.isArray(saved) ? saved.filter((value): value is string => typeof value === "string") : [];
      const removing = current.includes(selectedSymbol);
      const next = removing ? current.filter(value => value !== selectedSymbol) : [...new Set([...current, selectedSymbol])];
      localStorage.setItem("tm26_fincept_watchlist", JSON.stringify(next)); setFavorites(next);
      setActionNotice(`${selectedSymbol} 관심 ${removing ? "해제" : "저장"} 완료 · 이 브라우저에 보관됩니다.`);
    } catch { setActionNotice("관심 목록을 저장하지 못했습니다. 브라우저 저장 설정을 확인하세요."); }
  };
  const exportPage = () => {
    const cell = (value: unknown) => `"${(typeof value === "string" && /^[\s\u0000-\u001f]*[=+\-@]/u.test(value) ? "'" : "") + String(value ?? "").replace(/"/g, '""')}"`;
    const source = universe.data?.source;
    const rows = [["Symbol", "Name", "Market", ...(sectorMode ? ["Industry"] : []), "Observed price", "Currency", "Change (%)", "Volume", "Volume unit", "As of", "Source", "Source URL", "Status"], ...items.map(row => [row.symbol, row.name, market, ...(sectorMode ? [sectorLabel(row.sector)] : []), row.price, row.currency, row.changePercent, row.volume, "shares", row.asOf, sourceName(source), typeof source === "object" ? source.url : "", row.status || universe.data?.status])];
    const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `TM26-${market}-${sectorMode ? "sector-ETF" : assetClass === "etf" ? "ETF" : "equities"}-page-${displayedPage}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    setActionNotice(`현재 페이지 ${items.length}개 종목의 CSV를 내보냈습니다.`);
  };

  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fitBody = () => { const node = bodyRef.current; if (!node) return; const top = node.getBoundingClientRect().top + window.scrollY; node.style.height = window.innerWidth >= 1151 ? `${Math.max(480, Math.floor(window.innerHeight - top - 36))}px` : ""; };
    fitBody(); const timer = window.setTimeout(fitBody, 500); window.addEventListener("resize", fitBody); return () => { window.clearTimeout(timer); window.removeEventListener("resize", fitBody); };
  });
  return <div className={styles.root}>
    <h1 className={styles.srOnly}>{sectorMode ? "섹터 ETF" : assetClass === "etf" ? "ETF 모니터" : "주식 모니터"}</h1>
    <div className={styles.searchbar}>
      <label>시장<select aria-label="조회 시장" value={market} onChange={event => { setMarket(event.target.value as "US" | "KR"); setInput(""); setSearch(""); setPage(1); setSymbol(""); setAnchor(""); setPeersOn(false); setHeld(""); setTab("overview"); setShowList(true); }}><option value="US">미국 · USD</option><option value="KR">한국 · KRW</option></select></label>
      {sectorMode ? <label>산업<select aria-label="산업 분류" value={sector} onChange={event => { setSector(event.target.value); setPage(1); setSymbol(""); setTab("overview"); setShowList(true); }}><option value="all">전체 산업 ({number(universe.data?.total)})</option>{universe.data?.sectorGroups?.map(group => <option key={group.id} value={group.id}>{group.label} ({number(group.count)})</option>)}</select></label> : null}
      <label>종목 검색<input {...exactInput} type="search" value={input} onChange={event => { setInput(event.target.value); setPeersOn(false); setHeld(symbol); setShowList(true); }} maxLength={80} placeholder={`${marketName} 종목 코드 · ${assetClass === "etf" ? "ETF명" : "기업명"}`} /></label>
      <label>정렬<select value={peersOn ? "score" : sort} disabled={peersOn} title={peersOn ? "같은 업종 목록은 점수순으로 보여줍니다" : undefined} onChange={event => { setSort(event.target.value); setPage(1); setShowList(true); }}>{peersOn ? <option value="score">점수 순</option> : null}<option value="volume">거래량 순</option><option value="marketCap">시가총액 순</option><option value="turnover">거래대금 순</option><option value="symbol">종목코드 순</option><option value="up">상승률 순</option><option value="down">하락률 순</option></select></label>
      {initialSearch || peerSymbol ? <a href="/#trading/dash" className={styles.backLink}>← 스크리너로 돌아가기</a> : null}
      <button type="button" aria-expanded={showList} aria-controls={listId} onClick={() => setShowList(value => !value)}>종목 목록 {showList ? "접기" : "열기"}</button>
      <button type="button" onClick={exportPage} disabled={!items.length}>현재 페이지 CSV</button>
      <button type="button" onClick={toggleFavorite} disabled={!selectedSymbol} aria-pressed={favorites.includes(selectedSymbol)} aria-label={`${selectedSymbol || "선택 종목"} 관심 ${favorites.includes(selectedSymbol) ? "해제" : "저장"}`}>{favorites.includes(selectedSymbol) ? "★ 관심 해제" : "☆ 관심 저장"}</button>
      <button type="button" onClick={refresh} disabled={universe.isFetching || detail.isFetching}>{universe.isFetching || detail.isFetching ? "조회 중…" : "자료 새로고침"}</button>
      <span>{peersOn ? `스크리너에서 선택 · ${anchor}` : universe.data ? `${number(universe.data.total)}개 ${sectorMode ? "산업 ETF" : "관측 종목"} · 검색 ${number(universe.data.matched)}개` : `${marketName} 종목 조회`}</span>
    </div>
    
    {universe.isError ? <Retry text={universe.error.message} onRetry={() => { void universe.refetch(); }} fetching={universe.isFetching} /> : null}

    {!peersOn && sort === "marketCap" && market === "US" ? <p className={styles.notice}>시가총액은 저장된 스크리닝 자료 기준이며, 비어 있는 종목은 주가×상장주식수로 추정해 채웠고 값이 없는 종목은 마지막에 표시합니다.</p> : null}
    {!peersOn && sort === "turnover" && market === "US" ? <p className={styles.notice}>미국 거래대금은 일별 종가 × 거래량으로 계산한 추정치입니다.</p> : null}
    {quote ? <section className={styles.quote} aria-label="선택 종목 시세"><div className={styles.companyTitle}><span>{selectedSymbol}</span><h2>{item?.name || quote.name || selectedSymbol}</h2><small>{item?.profile?.exchange || item?.exchange || `${marketName} 시장`}{selectedRow?.sector ? ` · ${sectorMode ? "이름 기준 " : ""}${sectorLabel(selectedRow.sector)}` : ""}</small></div><div className={styles.quotePrice}><strong>{number(quote.price)} <small>{currency}</small></strong><span className={direction(quote.changePercent)}>{change(quote.changePercent)}{quoteChange !== null && valid(quoteChange) ? ` (${quoteChange > 0 ? "+" : ""}${number(quoteChange)} ${currency})` : ""}</span></div><div className={styles.quoteStatus}><span>{livePick ? liveText(livePick) : statusText(item?.status || universe.data?.status)}</span><time>{livePick ? "체결 " : ""}{asOf(quote.asOf)}</time>{livePick?.extended ? <span>{livePick.extended.session === "pre" ? "프리마켓" : livePick.extended.session === "after" ? "애프터마켓" : "시간외"} {number(livePick.extended.price)} {currency}{livePick.extended.changePercent !== null ? ` (${change(livePick.extended.changePercent)})` : ""} · {asOf(livePick.extended.asOf)}</span> : null}</div><button type="button" className={styles.quoteWatch} onClick={toggleFavorite} disabled={!selectedSymbol} aria-pressed={favorites.includes(selectedSymbol)} title="관심 종목 추가/해제">{favorites.includes(selectedSymbol) ? "★ 관심" : "☆ 관심"}</button></section> : <div className={styles.empty}>{universe.isPending ? `${marketName} 종목 정보를 확인하고 있습니다…` : "종목 목록에서 분석할 종목을 선택하세요."}</div>}
    <div className={styles.body} ref={bodyRef}>
      <div className={styles.mainCol}>
    {detail.isError ? <Retry text={detail.error.message} onRetry={() => { void detail.refetch(); }} fetching={detail.isFetching} /> : null}
    {detail.data?.errors?.length ? <div className={styles.notice} role="status">{detail.data.errors.join(" · ")}</div> : null}
    {item ? <>
      {item.yahooStatus==="stale"?<p className={styles.inlineWarning}>통계 갱신 실패 · 이전 자료</p>:null}
      <div className={styles.tabs} role="tablist" aria-label="주식분석 보기">{tabs.map(([value, label], index) => <button key={value} id={`${tabId}-${value}`} type="button" role="tab" aria-selected={shownTab === value} aria-controls={`${tabId}-panel`} tabIndex={shownTab === value ? 0 : -1} onClick={() => { if (value !== shownTab) { step(); setTab(value); } }} onKeyDown={event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
        step(); setTab(tabs[next][0]); document.getElementById(`${tabId}-${tabs[next][0]}`)?.focus();
      }}>{label}</button>)}</div>
      <div id={`${tabId}-panel`} role="tabpanel" aria-labelledby={`${tabId}-${shownTab}`}>
        {shownTab === "financials" ? <Financials item={item} /> : shownTab === "technicals" ? <Technicals item={item} candles={candles} market={market} /> : shownTab === "research" ? <CompanyResearch key={selectedSymbol} symbol={selectedSymbol} name={item.name || selectedRow?.name || selectedSymbol} onNavigate={onNavigate} /> : shownTab === "calls" ? <CompanyCalls key={selectedSymbol} symbol={selectedSymbol} name={item.name || selectedRow?.name || selectedSymbol} /> : shownTab === "news" ? <CompanyNews key={selectedSymbol} symbol={selectedSymbol} name={item.name || selectedRow?.name || selectedSymbol} /> : shownTab === "trading" && item.kind !== "etf" ? <div style={{display:"grid",gridTemplateRows:"auto minmax(0,1fr)",gap:4,minHeight:0,height:"100%"}}><TradingScore symbol={selectedSymbol} market={market} /><Panel title="가격·거래량 · 피벗/이전 피벗" code={`${currency} · DAILY`}><div style={{height:420}}><StockPriceChart key={`tr-${item.symbol}`} tradingLevels high52={fundamentals?.high52} points={candles} currency={currency} symbol={item.symbol} market={market} historyStatus={item.historyStatus} /></div></Panel></div> : <div className={styles.overview}>
          <div className={styles.leftColumn}>
            <Panel title="최근 거래" code="TRADING"><Metrics rows={[
              { label: "관측 시세", value: unitValue(item.price, currency) }, { label: "전일 종가", value: unitValue(item.previousClose, currency) },
              { label: "시가", value: unitValue(item.open, currency) }, { label: "고가", value: unitValue(item.high, currency) }, { label: "저가", value: unitValue(item.low, currency) },
              { label: "거래량", value: unitValue(item.volume, "주", true) }, { label: "20일 평균거래량", value: unitValue(average(completedVolumes, 20), "주", true), note: "완료 일봉 기준" },
            ]} /></Panel>
            {item.kind !== "etf" ? <Panel title="가치평가" code="VALUATION"><Metrics rows={[
              { label: "시가총액", value: unitValue(item.marketCap ?? item.profile?.marketCap, currency, true) }, { label: "P/E", value: valid(fundamentals?.per)?`${number(fundamentals.per)}배`:"—" }, { label: "P/B", value: valid(fundamentals?.pbr)?`${number(fundamentals.pbr)}배`:"—" }, {label:"배당수익률",value:percent(fundamentals?.dividendYieldPercent)}, { label: "기업가치 / EBITDA", value: valid(fundamentals?.enterpriseToEbitda)?`${number(fundamentals.enterpriseToEbitda)}배`:"—" },
            ]} />{!valid(fundamentals?.per)&&!valid(fundamentals?.pbr)?<p className={styles.panelNote}>평가배수 자료 미제공</p>:null }</Panel> : null}
            {item.kind !== "etf" ? <Panel title="주식 정보" code="SHARE STATISTICS"><Metrics rows={[
              { label: "발행주식수", value: unitValue(item.profile?.sharesOutstanding, "주", true) }, { label: "유동주식수", value: unitValue(item.profile?.floatShares,"주",true) }, { label: "거래소", value: item.profile?.exchange || item.exchange || "—" }, { label: "가격 단위", value: currency },
            ]} /></Panel> : null}
                      {item.kind !== "etf" ? <Panel title="분석가 목표가" code="ANALYST TARGETS"><Metrics rows={[{ label: "평균 목표가", value: unitValue(item.consensus?.mean,currency) }, { label: "목표가 최고 / 최저", value: valid(item.consensus?.high)&&valid(item.consensus?.low)?`${number(item.consensus.high)} / ${number(item.consensus.low)} ${currency}`:"—" }, { label: "의견 수", value: number(item.consensus?.count) }]} />{valid(item.consensus?.mean)?null:<p className={styles.panelNote}>분석가 컨센서스 자료가 없습니다.</p>}</Panel> : null}
            <RangePanel item={item} candles={candles} />
            {item.kind !== "etf" ? <Panel title="수익성" code="PROFITABILITY"><Metrics rows={[{ label: "순이익률", value: percent(fundamentals?.netMarginPercent) }, { label: "영업이익률", value: percent(fundamentals?.operatingMarginPercent) }, { label: "ROE", value: percent(fundamentals?.roePercent) }]} />{[fundamentals?.netMarginPercent,fundamentals?.operatingMarginPercent,fundamentals?.roePercent].some(valid)?<></>:<p className={styles.panelNote}>해당 수익성 비율이 제공되지 않습니다.</p>}</Panel> : null}
            {item.kind !== "etf" ? <Panel title="실적 성장" code="GROWTH"><Metrics rows={[
              { label: "매출 YoY", value: percent(fundamentals?.revenueGrowthPercent), tone: direction(fundamentals?.revenueGrowthPercent) },
              { label: fundamentals?.epsBasis === "순이익" ? "순이익 YoY (대체)" : "EPS YoY", value: percent(fundamentals?.epsGrowthPercent), tone: direction(fundamentals?.epsGrowthPercent) },
            ]} /></Panel> : null}
            
          </div>
          <div className={styles.centerColumn}>
            <Panel title="가격·거래량" code={`${currency} · DAILY`}><StockPriceChart key={item.symbol} tradingLevels high52={fundamentals?.high52} points={candles} currency={currency} symbol={item.symbol} market={market} historyStatus={item.historyStatus} /></Panel>
            {item.kind !== "etf" ? <Panel title="최근 실적" code="FINANCIAL SNAPSHOT"><div className={styles.snapshot}><div><span>매출</span><strong>{unitValue(fundamentals?.revenue, fundamentals?.revenueUnit || item.currency, true)}</strong><small>전년 대비 <b className={direction(fundamentals?.revenueGrowthPercent)}>{percent(fundamentals?.revenueGrowthPercent)}</b></small></div><div><span>EPS</span><strong>{unitValue(fundamentals?.eps, `${item.currency}/주`)}</strong></div><div><span>실적 기준</span><strong className={styles.snapshotDate}>{fundamentals?.financialPeriod?.replace(/\s*(?:미국|한국) 스크리닝/g, "") || (fundamentals?.snapshotAsOf ? asOf(fundamentals.snapshotAsOf) : "—")}</strong></div></div></Panel> : null}
            
            {item.etf?.source?<Panel title="ETF 정보" code="FUND PROFILE"><Metrics rows={[
              {label:"운용사",value:item.etf.issuer||"—"},{label:"기초지수",value:item.etf.underlyingIndex||"—"},
              {label:"순자산가치 (NAV)",value:unitValue(item.etf.nav,currency)},{label:"순자산 총액",value:unitValue(item.etf.totalAssets,currency,true)},
              {label:"총보수",value:percent(item.etf.expenseRatioPercent)},...(valid(item.etf.return1mPercent)?[{label:"1개월 수익률",value:percent(item.etf.return1mPercent)}]:[]),
              ...(item.etf.category?[{label:"펀드 분류",value:item.etf.category}]:[]),
              ...(valid(item.etf.return3mPercent)?[{label:"3개월 수익률",value:percent(item.etf.return3mPercent)}]:[]),...(valid(item.etf.return1yPercent)?[{label:"1년 수익률",value:percent(item.etf.return1yPercent)}]:[]),
            ]}/></Panel>:null}
            <Panel title={item.kind === "etf" ? "펀드 개요" : "기업 정보"} code={item.kind === "etf" ? "FUND OVERVIEW" : "COMPANY PROFILE"}><div className={styles.profile}>{item.kind==="etf"&&item.etf?.leverage?<p><strong>{item.etf.leverage.label}</strong> · {item.etf.leverage.text}</p>:null}<p>{description(item.profile?.description,item.kind==="etf"?"이 ETF는 별도 기업 설명이 없습니다.":undefined)}</p>{item.kind==="etf"?<EtfHoldings etf={item.etf} />:null}<Metrics rows={item.kind === "etf" ? [{label:"산업",value:sectorMode ? sectorLabel(selectedRow?.sector) : item.profile?.industry || "—"}] : [{ label: "산업", value: item.profile?.industry || selectedRow?.industry || selectedRow?.sector || "—" }, { label: "직원 수", value: valid(item.profile?.employees) ? `${number(item.profile.employees)}명` : "—" }]} />{safeUrl(item.profile?.website) ? <a href={safeUrl(item.profile?.website)} target="_blank" rel="noopener noreferrer">기업 웹사이트 ↗</a> : null}</div></Panel>
          </div>
          
        </div>}
      </div>
    </> : selectedSymbol && detail.isPending ? <div className={styles.empty} role="status">{selectedSymbol}의 가격 이력과 기업 자료를 불러오고 있습니다…</div> : selectedSymbol && !detail.isError ? <div className={styles.empty}>이 종목의 상세 자료가 제공되지 않습니다.<button type="button" onClick={() => { void detail.refetch(); }}>다시 조회</button></div> : null}
      </div>
    <section className={`${styles.universe} ${styles.listCol}`} id={listId} hidden={!showList} aria-label={`${marketName} 종목 검색 결과`}>
      {anchor ? <div className={styles.peerHead}><button type="button" aria-pressed={peersOn} onClick={() => showPeers(true)}>같은 업종{peersOn && universe.data?.industryKnown ? ` · ${universe.data.industry}` : ""}</button><button type="button" aria-pressed={!peersOn} onClick={() => showPeers(false)}>전체 종목 보기</button>{peersOn ? <span title={universe.data?.stamp ? `점수·RS 기준: ${universe.data.stamp}` : undefined}>{marketName} · 점수순{universe.data?.industryKnown ? ` · ${number(universe.data.matched)}종목` : ""}</span> : null}</div> : null}
      <div className={styles.universeHead} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span>{peersOn ? "점수·RS는 최근 스크리닝 기준" : <>{marketName} {sectorMode ? "산업별 ETF" : assetClass === "etf" ? "전체 ETF" : "전체 주식 · ETF 포함"}</>}</span>{stamp ? <span title="네이버 시세로 갱신된 종목의 가장 늦은 체결 시각">시세 기준 {asOf(stamp)} · 체결{staleCount ? ` · ${staleCount}종목은 일봉 종가` : ""}</span> : market === "US" && items.length ? <span>일봉 종가 기준 {asOf(items[0]?.asOf)}</span> : null}</div>
      {universe.isPending ? <div className={styles.empty} role="status">종목 목록을 불러오는 중…</div> : peersOn && items.length ? <PeerTable items={items} market={market} known={Boolean(universe.data?.industryKnown)} selected={selectedSymbol} onChoose={choose} /> : items.length ? <div className={styles.universeTable}><table><caption className={styles.srOnly}>{marketName} 종목 검색 결과. 기업명이나 행을 누르면 목록 아래에 종목 정보를 표시합니다.</caption><thead><tr><th scope="col">{assetClass === "etf" ? "종목 · ETF명" : "종목 · 기업명"}</th>{sectorMode ? <th scope="col">산업</th> : null}<th scope="col">관측 시세</th><th scope="col">등락률</th><th scope="col">거래량</th><th scope="col">시가총액</th><th scope="col">거래대금{market === "US" ? " (추정)" : ""}</th></tr></thead><tbody>{items.map(row => <tr key={row.symbol} onClick={() => choose(row.symbol)} className={row.symbol === selectedSymbol ? styles.selected : undefined}><th scope="row"><button type="button" onClick={event => { event.stopPropagation(); choose(row.symbol); }} aria-pressed={row.symbol === selectedSymbol}>{row.symbol}</button><button type="button" className={styles.companyButton} onClick={event => { event.stopPropagation(); choose(row.symbol); }} aria-pressed={row.symbol === selectedSymbol}>{row.name || "이름 미제공"}</button></th>{sectorMode ? <td>{sectorLabel(row.sector)}</td> : null}<td>{unitValue(row.price, row.currency || "USD")}{market === "US" && row.status !== "live" && row.status !== "closed" ? <small title={`네이버 시세를 받지 못해 ${asOf(row.asOf)} 일봉 종가를 표시합니다`}> 일봉</small> : null}</td><td className={direction(row.changePercent)}>{change(row.changePercent)}</td><td>{number(row.volume)}</td><td>{unitValue(row.marketCap, row.currency, true)}</td><td>{unitValue(row.turnover, row.currency, true)}</td></tr>)}</tbody></table></div> : !universe.isError ? <div className={styles.empty}>{search ? "검색 조건에 맞는 관측 종목이 없습니다." : "현재 제공된 종목 목록이 없습니다."}<button type="button" onClick={() => { setInput(""); setSearch(""); setPage(1); }}>검색 초기화</button></div> : null}
      <div className={styles.pagination}><button type="button" disabled={displayedPage <= 1 || universe.isFetching} onClick={() => goPage(Math.max(1, displayedPage - 1))}>이전</button><span>{displayedPage} / {pages} 페이지 · 페이지당 50개</span><button type="button" disabled={displayedPage >= pages || universe.isFetching} onClick={() => goPage(displayedPage + 1)}>다음</button></div>
      
    </section>
    </div>
  </div>;
}
