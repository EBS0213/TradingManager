"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Provider } from "jotai";
import TerminalDesk from "@/components/fincept/TerminalDesk";
import { searchKey } from "@/components/fincept/data";
import { ArrowLeft, ArrowRight, Terminal, LayoutGrid } from "lucide-react";
import { HistoryViewContext } from "@/components/app/HistoryView";
import AppUpdateNotice from "@/components/app/AppUpdateNotice";
import FirstRunTour from "@/components/app/FirstRunTour";
import GlobalSearch, { type Security } from "@/components/app/GlobalSearch";
import { isIndexTerm, securityPage } from "@/lib/terminal/security-search.mjs";
import { QueryClientProvider } from "@/components/bloomberg/providers/query-client-provider";
import { selectionFromHash, selectionForPage, selectionHash, acceptFramePage, isNativePage } from "@/lib/workspace-routing.mjs";

const loadingPanel = () => <div className="fc-empty" role="status">도구를 불러오고 있습니다…</div>;
const IndustryPrices = dynamic(() => import("@/components/economy/IndustryPrices"), {loading: loadingPanel});
const EconomyHub = dynamic(() => import("@/components/economy/EconomyHub"), {loading: loadingPanel});
const EquityResearch = dynamic(() => import("@/components/fincept/EquityResearch"), {loading: loadingPanel});
const PortfolioDesk = dynamic(() => import("@/components/fincept/PortfolioDesk"), {loading: loadingPanel});
const ResearchWorkspace = dynamic(() => import("@/components/fincept/ResearchWorkspace"), {loading: loadingPanel});
const BoardWorkspace = dynamic(() => import("@/components/fincept/BoardWorkspace"), {loading: loadingPanel});
const TradingWorkspace = dynamic(() => import("@/components/fincept/trading/TradingWorkspace"), {loading: loadingPanel});
const ConferenceWorkspace = dynamic(() => import("@/components/fincept/ConferenceWorkspace"), {loading: loadingPanel});
const MaritimeDesk = dynamic(() => import("@/components/fincept/MaritimeDesk"), {loading: loadingPanel});
const DataSourcesDesk = dynamic(() => import("@/components/fincept/DataSourcesDesk"), {loading: loadingPanel});
const AdminDesk = dynamic(() => import("@/components/fincept/AccountDesk").then(module => module.AdminDesk), {loading: loadingPanel});

const trading = [
  ["dash", "01", "스크리닝"], ["setup", "02", "셋업"],
  ["ryan", "03", "라이언 가이드"], ["log", "04", "기록"],
  ["watch", "05", "워치리스트"], ["training", "06", "차트게임"],
] as const;
const resources = [
  ["overview", "지수", "DASHBOARD"],
  ["equities", "주식 모니터", "EQUITIES"], ["portfolio", "포트폴리오", "PORTFOLIO"], ["etfs", "ETF", "ETF MONITOR"], ["sectors", "섹터 ETF", "SECTORS"],
  ["news", "뉴스", "NEWS"], ["data", "경제 데이터", "ECONOMICS"],
  ["dram", "디램", "DRAM"], ["oil", "원유", "OIL"],
  ["research", "리서치", "RESEARCH"],
  ["calls", "컨퍼런스콜", "EARNINGS"], ["maritime", "해운 운임", "FREIGHT"],
  ["watchlist", "관심 자산", "WATCHLIST"],
  ["sources", "데이터 소스", "SOURCES"], ["board", "개발", "DEV"],
] as const;
const resourceLabels: Record<string,string> = {overview:"Dashboard",market:"Global Markets",equities:"Equities",portfolio:"Portfolio",etfs:"ETF Monitor",sectors:"Sector ETFs",crypto:"Crypto",fx:"FX",commodities:"Commodities",rates:"Treasury",data:"Economics",dram:"DRAM",oil:"원유",analytics:"Analytics",sources:"Data Sources",watchlist:"Watchlist",maritime:"해운 운임"};
const resourceGroups = [
  ["indices", "지수", "overview", ["overview"]],
  ["stocks", "주식", "equities", ["equities", "etfs", "sectors"]],
  ["data", "데이터", "data", ["data", "dram", "oil", "maritime"]],
  ["news", "뉴스", "news", ["news"]],
  ["research", "리서치", "research", ["research"]],
  ["conference", "컨퍼런스", "calls", ["calls"]],
  ["portfolio", "포트폴리오", "portfolio", ["portfolio", "watchlist"]],
  ["sources", "DATA SOURCES", "sources", ["sources"]],
  ["forum", "개발", "board", ["board"]],
] as const;
type Selection = { area: "terminal" | "trading"; page: string };
// 방문 기록 한 칸: 순서, 넘겨받은 검색어(종목), 스크리너에서 누른 종목, 화면별 상태
type Entry = { index: number; search: string; peers: string; views: Record<string, unknown> };
const LAST_INDEX = "tm-history-last";
const readEntry = (): Entry | null => {
  const entry = history.state?.tm;
  return entry && Number.isInteger(entry.index) ? { index: entry.index, search: String(entry.search || ""), peers: String(entry.peers || ""), views: entry.views || {} } : null;
};
const readLast = () => { try { return Number(sessionStorage.getItem(LAST_INDEX)) || 0; } catch { return 0; } };
const writeLast = (value: number) => { try { sessionStorage.setItem(LAST_INDEX, String(value)); } catch {} };

function WorkspaceClock() {
  const [clock,setClock] = useState('SEOUL · KST');
  useEffect(() => {
    const tick = () => setClock(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date())+' KST');
    tick(); const timer=setInterval(tick,1000); return () => clearInterval(timer);
  },[]);
  return <time>{clock}</time>;
}

export default function TerminalWorkspace({ initialArea = "terminal", initialPage = "overview" }: { initialArea?: Selection["area"]; initialPage?: string }) {
  const initial = (selectionForPage(initialPage) as Selection | null) || { area: initialArea, page: initialPage };
  const [selection, setSelection] = useState<Selection>(initial);
  const [frameStarted, setFrameStarted] = useState(!isNativePage(initial.page));
  const [initialFramePage, setInitialFramePage] = useState(isNativePage(initial.page) ? "dash" : initial.page);
  const [search, setSearch] = useState("");
  const [peers, setPeers] = useState(""); // 스크리너에서 누른 종목: 같은 업종 목록을 연다
  const [visit, setVisit] = useState(0); // 기록으로 돌아올 때마다 올려 화면을 저장된 상태로 다시 연다
  const [position, setPosition] = useState({ index: 0, last: 0 });
  const entry = useRef<Entry>({ index: -1, search: "", peers: "", views: {} }); // -1: 아직 기록을 읽기 전
  const frame = useRef<HTMLIFrameElement>(null);
  const current = useRef(selection);
  const frameRequest = useRef(0);
  const syncFrame = useCallback(() => {
    const next = current.current;
    const visible = !isNativePage(next.page);
    frame.current?.contentWindow?.postMessage({ type: "tm-workspace-visibility", visible, requestId: frameRequest.current }, location.origin);
    if (visible) frame.current?.contentWindow?.postMessage({ type: "tm-workspace-navigate", page: next.page, requestId: frameRequest.current }, location.origin);
  }, []);

  const writeEntry = useCallback((next: Entry, push: boolean, hash = location.hash) => {
    entry.current = next;
    history[push ? "pushState" : "replaceState"]({ ...(push ? {} : history.state), tm: next }, "", location.pathname + location.search + hash);
    // 새 화면으로 이동하면 그 뒤의 앞으로 가기 기록은 브라우저가 버린다.
    const last = push ? next.index : Math.max(next.index, readLast());
    writeLast(last);
    setPosition({ index: next.index, last });
  }, []);
  const historyStore = useMemo(() => ({
    read: (key: string) => entry.current.views[key],
    save: (key: string, view: unknown) => {
      if (entry.current.index < 0 || JSON.stringify(entry.current.views[key]) === JSON.stringify(view)) return;
      entry.current = { ...entry.current, views: { ...entry.current.views, [key]: view } };
      // Next의 화면 이동 처리를 거치지 않도록 주소 없이 상태만 바꾼다.
      history.replaceState({ ...history.state, tm: entry.current }, "");
    },
    step: () => writeEntry({ ...entry.current, index: entry.current.index + 1 }, true),
  }), [writeEntry]);

  const choose = useCallback((requested: Selection, push = true, notifyFrame = true, nextSearch = "", nextPeers = "") => {
    const next = selectionForPage(requested.page) as Selection;
    if (!next) return;
    // Update the ref before postMessage so an earlier frame response cannot win a render race.
    current.current = next;
    setSelection(next);
    if (!isNativePage(next.page)) {
      setInitialFramePage(old => frame.current ? old : next.page);
      setFrameStarted(true);
    }
    const hash = selectionHash(next);
    if (push) {
      if (location.hash !== hash || entry.current.search !== nextSearch || entry.current.peers !== nextPeers) writeEntry({ index: entry.current.index + 1, search: nextSearch, peers: nextPeers, views: {} }, true, hash);
    } else if (location.hash !== hash) writeEntry(entry.current, false, hash);
    setSearch(nextSearch);
    setPeers(nextPeers);
    if (notifyFrame) { frameRequest.current += 1; syncFrame(); }
  }, [syncFrame, writeEntry]);

  useEffect(() => {
    // 새로고침이면 기록을 이어 쓰고, 처음 열었거나 로그인에서 돌아왔으면 여기서부터 새로 시작한다.
    const opened = readEntry();
    if (!opened) writeLast(0);
    writeEntry(opened || { index: 0, search: "", peers: "", views: {} }, false);
    if (opened) setVisit(value => value + 1);
    choose(selectionFromHash(location.hash, { area: initialArea, page: initialPage }) as Selection, false, true, entry.current.search, entry.current.peers);
    const onHistory = () => {
      const next = selectionFromHash(location.hash, { area: initialArea, page: initialPage }) as Selection;
      const saved = readEntry();
      if (saved) {
        // popstate와 hashchange가 함께 오면 두 번째는 이미 처리한 기록이다.
        if (saved.index === entry.current.index && next.page === current.current.page) return;
        writeEntry(saved, false);
        setVisit(value => value + 1);
      } else {
        // 화면 안의 일반 링크로 옮겨 온 새 기록
        writeLast(0);
        writeEntry({ index: entry.current.index + 1, search: "", peers: "", views: {} }, false);
      }
      choose(next, false, true, entry.current.search, entry.current.peers);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      const next = acceptFramePage(event.data, current.current, frameRequest.current) as Selection | null;
      if (next && current.current.page !== next.page) choose(next, true, false);
    };
    const onAuthChange = () => frame.current?.contentWindow?.postMessage({ type: "tm-workspace-auth-changed", requestId: frameRequest.current }, location.origin);
    window.addEventListener("tm-auth-changed", onAuthChange);
    window.addEventListener("popstate", onHistory);
    window.addEventListener("hashchange", onHistory);
    window.addEventListener("message", onMessage);
    return () => { window.removeEventListener("tm-auth-changed", onAuthChange); window.removeEventListener("popstate", onHistory); window.removeEventListener("hashchange", onHistory); window.removeEventListener("message", onMessage); };
  }, [choose, writeEntry, initialArea, initialPage]);

  const native = isNativePage(selection.page);
  const navigate = (page: string) => choose({area:"terminal",page});
  // 화면 이름과 지수는 여기서 처리하고, 나머지는 종목으로 찾는다.
  const runCommand = (text: string) => {
    const term = text.toLocaleLowerCase(), tool = resources.find(([id,label,code]) => [id,label,code.toLocaleLowerCase()].includes(term));
    if (tool) navigate(tool[0]);
    else if (isIndexTerm(searchKey(term))) choose({area:"terminal",page:"overview"},true,true,text);
    else return false;
    return true;
  };
  const openSecurity = (item: Security) => {
    const page = securityPage(item);
    // 같은 종목을 다시 찾으면 그사이 바꾼 화면 상태 대신 처음부터 연다.
    if (current.current.page === page && entry.current.search === item.symbol) {
      writeEntry({ index: entry.current.index + 1, search: item.symbol, peers: "", views: {} }, true);
      setVisit(value => value + 1);
    }
    choose({area:"terminal",page},true,true,item.symbol);
  };
  const selectedGroup = resourceGroups.find(([, , , pages]) => (pages as readonly string[]).includes(selection.page.split('/')[0])) || resourceGroups[0];
  const settingsPage = selection.page === "admin";
  const sectionPages = selectedGroup[3] as readonly string[];
  const sectionResources = resources.filter(([id]) => sectionPages.includes(id)).sort(([a], [b]) => sectionPages.indexOf(a) - sectionPages.indexOf(b));
  return <Provider><QueryClientProvider><HistoryViewContext.Provider value={historyStore}>
    <div className={`tm-workspace fc-workspace${selection.page === 'calls' ? ' fc-conference-workspace' : selection.page.split('/')[0] === 'board' ? ' fc-reader-workspace' : selection.area === 'terminal' && ['data', 'sources', 'dram', 'oil', 'maritime', 'etfs', 'sectors'].includes(selection.page) ? ' fc-scroll-workspace' : ''}`}>
      <header className="tm-workspace-header">
        <div className="tm-header-side"><a className="tm-workspace-brand" href="/#terminal/overview" onClick={e => { e.preventDefault(); navigate("overview"); }} aria-label="TradingManager 홈"><svg viewBox="12 12 76 76" aria-hidden="true"><polyline points="19,71 35,52 47,61 61,40 69,47 81,28" fill="none" stroke="#12B85C" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round"/></svg><strong>Trading<span>Manager</span></strong></a>
        <div className="tm-history" role="group" aria-label="화면 이동">
          <button type="button" aria-label="뒤로 가기" title="뒤로 가기" disabled={position.index <= 0} onClick={() => history.back()}><ArrowLeft size={18}/></button>
          <button type="button" aria-label="앞으로 가기" title="앞으로 가기" disabled={position.index >= position.last} onClick={() => history.forward()}><ArrowRight size={18}/></button>
        </div></div>
        <GlobalSearch onPick={openSecurity} onCommand={runCommand}/>
        <div className="tm-header-side tm-header-end"><nav className="tm-areas" aria-label="작업 영역">
          <button data-tour="terminal" className={selection.area === "terminal" ? "active" : ""} aria-pressed={selection.area === "terminal"} onClick={() => navigate("overview")}><Terminal size={14}/> 터미널 <small>TERMINAL</small></button>
          <button data-tour="trading" className={selection.area === "trading" ? "active" : ""} aria-pressed={selection.area === "trading"} onClick={() => choose({ area: "trading", page: "dash" })}><LayoutGrid size={14}/> 트레이딩 <small>TRADING</small></button>
        </nav>
        <div className="tm-workspace-meta"><button type="button" data-tour="settings" className="fc-button" aria-pressed={selection.page === "admin"} onClick={() => navigate("admin")}>설정</button></div></div>
      </header>
      {selection.area === "terminal" ? <>
        <nav className="tm-section-nav fc-primary-nav" aria-label="터미널 주요 메뉴">
          {resourceGroups.map(([id, label, home]) => <button key={id} data-tour={id === "portfolio" ? id : undefined} className={!settingsPage && selectedGroup[0] === id ? "active" : ""} aria-pressed={!settingsPage && selectedGroup[0] === id} onClick={() => navigate(home)}>{label}</button>)}
        </nav>
        {!settingsPage && sectionResources.length > 1 ? <nav className="tm-section-nav fc-module-nav fc-subnav" aria-label={`${selectedGroup[1]} 세부 메뉴`}>
          {sectionResources.map(([id, label, code]) => <button key={id} title={resourceLabels[id]||code} className={selection.page.split("/")[0] === id ? "active" : ""} aria-pressed={selection.page.split("/")[0] === id} onClick={() => navigate(id)}>{resourceLabels[id]||code}</button>)}
        </nav> : null}
      </> : <nav className="tm-section-nav fc-module-nav" aria-label="트레이딩 기능">
        {trading.map(([id, number, label]) => <button key={id} aria-pressed={selection.page === id} className={selection.page === id ? "active" : ""} onClick={() => choose({ area: "trading", page: id })}><span>{number}</span> {label}</button>)}
      </nav>}
      {native && <main className="tm-terminal-content fc-content" aria-label="금융 리서치 터미널">
        {selection.page === 'admin' ? <AdminDesk onNavigate={navigate}/> : selection.area === 'trading' ? <TradingWorkspace key={`${selection.page}:${visit}`} page={selection.page} onStock={symbol=>choose({area:'terminal',page:'equities'},true,true,...(selection.page==='dash'?['',symbol]:[symbol]))}/> : selection.page.split('/')[0] === 'board' ? <BoardWorkspace key={visit} postId={Number(selection.page.split('/')[1]) || undefined} onNavigate={navigate}/> : selection.page.split('/')[0] === 'research' ? <ResearchWorkspace key={`${selection.page}:${visit}`} postId={Number(selection.page.split('/')[1]) || undefined} onNavigate={navigate}/> : selection.page === 'calls' ? <ConferenceWorkspace key={visit} onNavigate={navigate}/> : ['equities','etfs','sectors'].includes(selection.page) ? <EquityResearch key={`${selection.page}:${search}:${peers}:${visit}`} assetClass={selection.page === 'equities' ? 'all' : 'etf'} sectorMode={selection.page === 'sectors'} initialSearch={search} peerSymbol={selection.page === 'equities' ? peers : ''} onNavigate={navigate}/> : selection.page === 'portfolio' ? <PortfolioDesk onNavigate={navigate}/> : selection.page === 'maritime' ? <MaritimeDesk/> : selection.page === 'sources' ? <DataSourcesDesk/> : selection.page === 'data' ? <EconomyHub/> : ['dram','oil'].includes(selection.page) ? <IndustryPrices key={selection.page} view={selection.page === 'dram' ? 'dram' : 'oil'}/> : <TerminalDesk key={`${selection.page}:${search}`} page={selection.page} initialSearch={search} onNavigate={navigate}/>}
      </main>}
      {frameStarted && <div className="tm-legacy-content" hidden={native}><iframe ref={frame} src={`/screener/view?workspace=1#${initialFramePage}`} title="TradingManager 트레이딩 및 리서치" onLoad={syncFrame} /></div>}
      <footer className="fc-statusbar"><span><i/> TradingManager</span><span>EQ · FX · FI · CM · CR</span><WorkspaceClock/></footer>
      {selection.page !== "admin" && <AppUpdateNotice/>}
      <FirstRunTour/>
    </div>
  </HistoryViewContext.Provider></QueryClientProvider></Provider>;
}
