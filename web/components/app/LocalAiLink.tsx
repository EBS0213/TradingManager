"use client";
import SettingsLink from "./SettingsLink";
/** 번역·챗봇이 준비되지 않았을 때 설정의 '로컬 AI 준비'로 보낸다. */
export default function LocalAiLink({ onOpen }: { onOpen?: () => void }) {
  return <SettingsLink area="local-ai" onOpen={onOpen}>로컬 AI 준비</SettingsLink>;
}
