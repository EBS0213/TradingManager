"use client";
import { useQuery } from "@tanstack/react-query";

export type CallStatus = {
  key: { state: "none" | "unchecked" | "ok" | "invalid"; source: "env" | "saved" | null }; ai: boolean;
  target: { note: "empty" | "error" | "plan" | "unsupported" | null; checked: boolean; pending: number; eventDate: string | null; retryAt: number | null } | null;
};
export async function callRequest<T = CallStatus>(query: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/calls/official${query}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store", signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) throw new Error(data.error || "컨퍼런스콜 수집 상태를 확인하지 못했습니다.");
  return data;
}
const favorites = () => { try { const saved = JSON.parse(localStorage.getItem("tm26_fincept_watchlist") || "[]"); return Array.isArray(saved) ? saved : []; } catch { return []; } };
/** 이 확인이 끝나기 전이면 화면이 스스로 다시 묻는다. */
export const collecting = (status?: CallStatus) => !!status?.target && ["ok", "unchecked"].includes(status.key.state) && !status.target.note && (!status.target.checked || status.target.pending > 0);
/** 미국 종목의 컨퍼런스콜을 열면 수집 대상에 넣고, 끝날 때까지 상태를 확인한다. */
export function useCallStatus(symbol: string, enabled: boolean) {
  return useQuery({
    queryKey: ["fincept", "call-status", symbol], enabled, retry: 1, staleTime: 60_000,
    queryFn: ({ client, signal }) => client.getQueryData(["fincept", "call-status", symbol]) ? callRequest(`?${new URLSearchParams({ code: symbol })}`, undefined, signal) : callRequest("", { action: "open", code: symbol, favorites: favorites() }),
    refetchInterval: query => collecting(query.state.data) ? 5000 : false,
  });
}
