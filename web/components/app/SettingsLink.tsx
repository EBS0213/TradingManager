"use client";
import { useEffect, type ReactNode, type RefObject } from "react";

/** 설정 화면의 특정 영역(local-ai, roic-key)으로 바로 보낸다. */
export default function SettingsLink({ area, children, onOpen }: { area: string; children: ReactNode; onOpen?: () => void }) {
  const name = `tm-open-${area}`;
  return <a className="fc-button" href="/#terminal/admin" onClick={() => { try { sessionStorage.setItem(name, "1"); } catch {} dispatchEvent(new Event(name)); onOpen?.(); }}>{children}</a>;
}
/** 위 링크를 누르고 왔으면 그 영역을 화면에 보이게 하고 초점을 둔다. */
export function useSettingsArea(area: string, root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const name = `tm-open-${area}`;
    const show = () => { try { if (!sessionStorage.getItem(name)) return; sessionStorage.removeItem(name); } catch { return; } root.current?.scrollIntoView({ block: "start" }); root.current?.focus(); };
    show(); addEventListener(name, show); return () => removeEventListener(name, show);
  }, [area, root]);
}
