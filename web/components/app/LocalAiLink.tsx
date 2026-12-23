"use client";
/** 번역·챗봇이 준비되지 않았을 때 설정의 '로컬 AI 준비'로 보낸다. */
export default function LocalAiLink({ onOpen }: { onOpen?: () => void }) {
  return <a className="fc-button" href="/#terminal/admin" onClick={() => { try { sessionStorage.setItem("tm-open-local-ai", "1"); } catch {} dispatchEvent(new Event("tm-open-local-ai")); onOpen?.(); }}>로컬 AI 준비</a>;
}
