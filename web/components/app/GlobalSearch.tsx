"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { exactInput } from "@/lib/search-input";
import { highlightParts, searchText } from "@/lib/terminal/security-search.mjs";
import styles from "./GlobalSearch.module.css";

export type Security = { symbol: string; name: string; market: "KR" | "US"; kind: string; exchange: string };
type Result = { items: Security[]; missing: string[] };
const MARKET = { KR: "한국", US: "미국" };
const FLAG = { KR: "🇰🇷", US: "🇺🇸" };

const searchQuery = (key: string) => ({
  queryKey: ["terminal", "search", key], staleTime: 300_000, retry: 1,
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Result> => {
    const response = await fetch(`/api/terminal/search?${new URLSearchParams({ q: key })}`, { signal });
    if (!response.ok) throw new Error("종목 목록을 불러오지 못했습니다.");
    return response.json();
  },
});
const Marked = ({ value, term }: { value: string; term: string }) => <>{highlightParts(value, term).map((part, index) => part.match ? <mark key={index}>{part.text}</mark> : part.text)}</>;

/** onCommand: 화면 이름·지수처럼 종목이 아닌 입력을 처리했으면 true */
export default function GlobalSearch({ onPick, onCommand }: { onPick: (item: Security) => void; onCommand: (term: string) => boolean }) {
  const [term, setTerm] = useState(""), [key, setKey] = useState(""), [open, setOpen] = useState(false), [active, setActive] = useState(-1);
  const root = useRef<HTMLFormElement>(null), input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), latest = useRef("");
  const client = useQueryClient(), listId = useId();
  const wanted = searchText(term);
  useEffect(() => { const timer = setTimeout(() => setKey(wanted), 120); return () => clearTimeout(timer); }, [wanted]);
  const query = useQuery({ ...searchQuery(key), enabled: key !== "", placeholderData: keepPreviousData, refetchOnWindowFocus: false });
  const items = key && wanted ? query.data?.items ?? [] : [];
  const settled = key === wanted && !query.isPlaceholderData && !query.isFetching;
  const missing = query.data?.missing ?? [];
  const shown = open && wanted !== "";
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [active]);

  const type = (value: string) => { latest.current = value; setTerm(value); setActive(-1); setOpen(true); };
  const clear = () => { type(""); setKey(""); setOpen(false); };
  const pick = (item: Security) => { clear(); input.current?.blur(); onPick(item); };
  const submit = async () => {
    const text = term.trim();
    if (!text) return;
    if (active >= 0 && items[active]) { pick(items[active]); return; }
    if (onCommand(text)) { clear(); return; }
    setOpen(true);
    // 목록이 아직 이전 글자의 결과일 수 있으므로 지금 글자의 결과를 기다렸다가 연다.
    const result = await client.fetchQuery(searchQuery(wanted)).catch(() => null);
    if (latest.current === term && result?.items[0]) pick(result.items[0]);
    else if (latest.current === term) setKey(wanted);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // 한글을 조합하는 중의 Enter·화살표는 글자 확정용이다(Safari 계열은 keyCode 229로만 알려 준다).
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") { event.preventDefault(); void submit(); }
    else if (event.key === "Escape") { event.preventDefault(); setOpen(false); setActive(-1); }
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!shown) { setOpen(true); return; }
      if (items.length) setActive(index => event.key === "ArrowDown" ? (index + 1) % items.length : index <= 0 ? items.length - 1 : index - 1);
    }
  };
  return <form ref={root} className={`fc-command ${styles.root}`} role="search" onSubmit={event => event.preventDefault()}
    onBlur={() => setTimeout(() => { if (!root.current?.contains(document.activeElement)) setOpen(false); })}>
    <Search size={13}/>
    <input {...exactInput} ref={input} role="combobox" aria-label="종목 또는 기능 검색" aria-autocomplete="list" aria-expanded={shown} aria-controls={listId} aria-activedescendant={shown && active >= 0 ? `${listId}-${active}` : undefined}
      placeholder="종목 / 기능 검색…" maxLength={80} value={term} onChange={event => type(event.target.value)} onFocus={() => setOpen(true)} onKeyDown={onKeyDown}/>
    {term ? <button type="button" className={styles.clear} aria-label="검색어 지우기" onMouseDown={event => event.preventDefault()} onClick={() => { clear(); input.current?.focus(); }}><X size={14}/></button> : <kbd>↵</kbd>}
    {shown ? <div className={styles.panel} onMouseDown={event => event.preventDefault()}>
      <div className={styles.list} id={listId} role="listbox" aria-label="종목 검색 결과" ref={list}>
        {items.map((item, index) => <button type="button" role="option" tabIndex={-1} id={`${listId}-${index}`} aria-selected={index === active} key={`${item.market}:${item.symbol}`} onMouseMove={() => setActive(index)} onClick={() => pick(item)}>
          <span className={styles.badge} aria-hidden="true">{[...item.name][0] || item.symbol[0]}<i>{FLAG[item.market]}</i></span>
          <span className={styles.text}><b><Marked value={item.name} term={term}/></b><small><Marked value={item.symbol} term={term}/> · {MARKET[item.market]}{item.exchange === MARKET[item.market] ? "" : ` ${item.exchange}`}{item.kind === "stock" ? "" : ` · ${item.kind.toUpperCase()}`}</small></span>
        </button>)}
      </div>
      {!items.length ? <p role="status">{query.isError ? "종목 목록을 불러오지 못했습니다. 잠시 후 다시 시도하세요." : !settled ? "찾는 중…" : missing.length ? "불러온 목록에는 일치하는 종목이 없습니다." : "한국과 미국 목록 모두에 일치하는 종목이 없습니다."}</p> : null}
      {missing.length && !query.isError ? <p role="alert">{missing.map(market => MARKET[market as "KR" | "US"]).join("·")} 종목 목록을 불러오지 못해 빠져 있습니다.</p> : null}
      <footer><span>{items.length ? `${items.length}개 · ↑↓ 이동 · ↵ 열기` : ""}</span><button type="button" onClick={() => setOpen(false)}>닫기</button></footer>
    </div> : null}
  </form>;
}
