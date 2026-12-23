"use client";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import styles from "./FirstRunTour.module.css";

// target은 화면에 보이는 첫 번째 것을 쓴다. 없으면 설명만 가운데에 둔다.
const STEPS: { title: string; text: string; target?: string[] }[] = [
  { title: "TradingManager에 오신 것을 환영합니다", text: "종목을 조사하고 매매를 기록하는 개인용 프로그램입니다. 주문을 내거나 증권 계좌에 연결하는 기능은 없습니다." },
  { title: "통합 검색", text: "한국과 미국 종목을 이름이나 코드로 찾습니다. 뉴스, 포트폴리오 같은 화면 이름을 적어도 바로 이동합니다.", target: ['form[role="search"].fc-command'] },
  { title: "터미널 메뉴", text: "지수, 주식, 경제 데이터, 뉴스, 리서치, 컨퍼런스콜을 여기에서 엽니다.", target: ['nav[aria-label="터미널 주요 메뉴"]', '[data-tour="terminal"]'] },
  { title: "트레이딩 메뉴", text: "조건에 맞는 종목을 고르는 스크리닝, 매매 기록, 워치리스트, 과거 차트로 연습하는 차트게임이 있습니다.", target: ['[data-tour="trading"]'] },
  { title: "포트폴리오와 기록", text: "보유 종목과 매매 기록은 이 컴퓨터의 데이터베이스에만 저장합니다. 컴퓨터를 바꿀 때는 직접 백업해야 합니다.", target: ['[data-tour="portfolio"]', '[data-tour="trading"]'] },
  { title: "선택: API 키", text: "키가 없어도 쓸 수 있고, 일부 자료만 비어 보입니다. 컨퍼런스콜 키는 설정에서 넣고, 다른 키는 설치 폴더의 docs/API_KEYS.md를 보고 준비하세요.", target: ['[data-tour="settings"]'] },
  { title: "선택: 로컬 AI", text: "뉴스 번역, 챗봇, 시황 브리핑은 이 컴퓨터에서 도는 AI를 씁니다. 설정의 ‘로컬 AI 준비’에서 상태를 확인하고 모델을 받을 수 있습니다.", target: ['[data-tour="settings"]'] },
  { title: "준비를 마쳤습니다", text: "이 안내는 설정의 ‘튜토리얼 다시 보기’에서 언제든 다시 볼 수 있습니다.", target: ['[data-tour="settings"]'] },
];
const OPEN = "tm-tour-open";
export const openTour = () => dispatchEvent(new Event(OPEN));
// 예전 버전이 이 브라우저에만 남긴 기록이 있으면 쓰던 설치로 본다.
const usedBefore = () => { try { return ["tm26.fincept.portfolio.v1", "tm26_fincept_watchlist"].some(key => localStorage.getItem(key)); } catch { return false; } };
const finish = () => { void fetch("/api/local/tour", { method: "POST" }).catch(() => {}); };

type Box = { top: number; left: number; width: number; height: number };
const GAP = 12, EDGE = 12, PAD = 4;
function findTarget(selectors: string[] = []) {
  for (const selector of selectors) {
    const node = document.querySelector<HTMLElement>(selector);
    if (node && node.getClientRects().length) return node;
  }
  return null;
}

export default function FirstRunTour() {
  const dialog = useRef<HTMLDialogElement>(null), card = useRef<HTMLDivElement>(null), next = useRef<HTMLButtonElement>(null);
  const [step, setStep] = useState(-1); // -1: 닫힘
  const [box, setBox] = useState<Box | null>(null), [place, setPlace] = useState({ top: 0, left: 0 });
  const open = step >= 0, last = step === STEPS.length - 1;

  useEffect(() => {
    const show = () => setStep(0), controller = new AbortController();
    addEventListener(OPEN, show);
    fetch("/api/local/tour", { cache: "no-store", signal: controller.signal }).then(response => response.ok ? response.json() : null).then(data => {
      if (!data?.show) return;
      if (usedBefore()) finish(); else show();
    }).catch(() => {});
    return () => { controller.abort(); removeEventListener(OPEN, show); };
  }, []);
  // showModal은 뒤쪽 화면의 조작을 막는다. 버튼과 Esc 모두 close 이벤트로 모여 끝나고, 초점은 원래 자리로 돌아간다.
  const close = () => dialog.current?.close();
  useLayoutEffect(() => { if (open && !dialog.current?.open) dialog.current?.showModal(); }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const target = findTarget(STEPS[step].target);
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const measure = () => {
      const size = card.current?.getBoundingClientRect(), width = innerWidth, height = innerHeight;
      if (!size) return;
      const rect = target?.getBoundingClientRect();
      const top = Math.max(0, (rect?.top ?? 0) - PAD), left = Math.max(0, (rect?.left ?? 0) - PAD);
      const spot = rect && rect.width ? { top, left, width: Math.min(width, rect.right + PAD) - left, height: Math.min(height, rect.bottom + PAD) - top } : null;
      const clamp = (value: number, room: number) => Math.max(EDGE, Math.min(value, room - EDGE));
      const below = spot ? spot.top + spot.height + GAP : 0;
      setBox(spot);
      setPlace(spot ? {
        top: clamp(below + size.height + EDGE <= height ? below : spot.top - GAP - size.height, height - size.height),
        left: clamp(spot.left + spot.width / 2 - size.width / 2, width - size.width),
      } : { top: clamp((height - size.height) / 2, height - size.height), left: clamp((width - size.width) / 2, width - size.width) });
    };
    measure();
    next.current?.focus({ preventScroll: true });
    const observer = new ResizeObserver(measure);
    if (card.current) observer.observe(card.current);
    if (target) observer.observe(target);
    addEventListener("resize", measure); addEventListener("scroll", measure, true);
    return () => { observer.disconnect(); removeEventListener("resize", measure); removeEventListener("scroll", measure, true); };
  }, [open, step]);

  const move = (offset: number) => setStep(value => Math.max(0, Math.min(STEPS.length - 1, value + offset)));
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowRight") move(1); else if (event.key === "ArrowLeft") move(-1); else return;
    event.preventDefault();
  };
  if (!open) return null;
  const content = STEPS[step];
  return <dialog ref={dialog} className={styles.tour} aria-labelledby="tour-title" aria-describedby="tour-text" onKeyDown={onKeyDown} onClose={() => { setStep(-1); finish(); }}>
      <div className={box ? styles.spot : styles.shade} style={box ?? undefined} aria-hidden="true"/>
      <div ref={card} className={styles.card} style={place}>
        <div className={styles.head}><span>{step + 1} / {STEPS.length}</span><progress max={STEPS.length} value={step + 1} aria-label="튜토리얼 진행"/><button type="button" aria-label="튜토리얼 닫기" title="닫기 (Esc)" onClick={close}>✕</button></div>
        <div aria-live="polite"><h2 id="tour-title">{content.title}</h2><p id="tour-text">{content.text}</p></div>
        <div className={styles.actions}>
          {!last ? <button type="button" className="fc-button" onClick={close}>건너뛰기</button> : null}
          <span/>
          <button type="button" className="fc-button" disabled={step === 0} onClick={() => move(-1)}>이전</button>
          <button ref={next} type="button" className="fc-button active" onClick={() => last ? close() : move(1)}>{last ? "시작하기" : "다음"}</button>
        </div>
      </div>
  </dialog>;
}
