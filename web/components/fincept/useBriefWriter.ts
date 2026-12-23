"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export type BriefWriter = {
  writer: "local" | "paid"; ai: "missing" | "stopped" | "no-model" | "ready"; auto: boolean; slot: string;
  job: { slot: string; automatic: boolean; state: "running" | "done" | "failed"; phase: "facts" | "writing" | "checking"; finishedAt: string | null; error: string | null } | null;
};
type Action = { action: "write" } | { action: "auto"; enabled: boolean };
const KEY = ["fincept", "brief-writer"] as const;

async function send(body?: Action, signal?: AbortSignal): Promise<BriefWriter | null> {
  const response = await fetch("/api/brief/write", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store", signal });
  if (!body && response.status === 403) return null; // 이 컴퓨터에 설치한 프로그램이 아니면 작성 기능이 없다.
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) throw new Error(data.error || "브리핑 작성 상태를 확인하지 못했습니다.");
  return data;
}
/** 브리핑 작성 상태. 대시보드와 설정이 함께 쓴다. */
export function useBriefWriter() {
  const client = useQueryClient();
  // 자동 작성이 시작되거나 로컬 AI가 켜진 것도 알아차리도록 쉬는 동안에는 1분마다 본다.
  const query = useQuery({ queryKey: KEY, queryFn: ({ signal }) => send(undefined, signal), staleTime: 0, retry: 1, refetchInterval: q => q.state.data === null ? false : q.state.data?.job?.state === "running" ? 2000 : 60_000 });
  const action = useMutation({ mutationFn: (body: Action) => send(body), onMutate: () => client.cancelQueries({ queryKey: KEY }), onSuccess: data => client.setQueryData(KEY, data), onError: () => client.invalidateQueries({ queryKey: KEY }) });
  return { query, action };
}
