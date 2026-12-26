"use client";
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export type UpdateRun = { state: "running" | "done" | "failed" | "rolledback"; step: string; detail: string; error: string | null; startedAt: string | null; stepAt: string | null; finishedAt: string | null; keptEdits: string[] };
export type UpdateStatus = {
  installed: string | null; blocked: string | null; auto: boolean; checkedAt: number | null; error: string | null; notify: boolean; run: UpdateRun | null;
  result: { state: "latest" | "available" | "waiting" | "failed"; sha: string; changes: string[]; more?: number; complete?: boolean } | null;
};
type Action = { action: "check" | "seen" } | { action: "auto"; enabled: boolean } | { action: "later" | "install"; sha: string };
const KEY = ["app-update"] as const, WATCH = "tm-update-running";
/** 업데이트 단계. 앞의 셋은 프로그램을 쓰는 동안 진행하고, 마지막 단계에서만 꺼졌다 켜진다. */
export const STEPS = [["download", "새 버전 내려받기"], ["packages", "필요한 구성 요소 받기"], ["build", "새 버전 만들기"], ["restart", "기록 백업 후 다시 시작"]] as const;
export const stepIndex = (step: string) => { const index = STEPS.findIndex(([id]) => id === step); return index < 0 ? STEPS.length - 1 : index; };

async function send(body?: Action, signal?: AbortSignal): Promise<UpdateStatus | null> {
  const response = await fetch("/api/app-update", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store", signal });
  if (!body && response.status === 403) return null; // 이 컴퓨터에 설치한 프로그램이 아니면 업데이트 기능이 없다.
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok !== true) throw new Error(data.error || "업데이트 상태를 확인하지 못했습니다.");
  return data;
}
const watching = (value?: boolean) => { try { if (value === undefined) return !!sessionStorage.getItem(WATCH); if (value) sessionStorage.setItem(WATCH, "1"); else sessionStorage.removeItem(WATCH); } catch {} return false; };

/** 업데이트 상태. 화면 아래 알림과 설정이 함께 쓴다. */
export function useAppUpdate() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: ({ signal }) => send(undefined, signal), staleTime: 0, retry: false, networkMode: "always", refetchIntervalInBackground: true,
    refetchInterval: q => q.state.data === null ? false : q.state.data?.run?.state === "running" ? 2000 : 300_000 });
  const action = useMutation({ mutationFn: (body: Action) => send(body), networkMode: "always", onMutate: () => client.cancelQueries({ queryKey: KEY }), onSuccess: data => client.setQueryData(KEY, data), onError: () => client.invalidateQueries({ queryKey: KEY }) });
  const state = query.data?.run?.state;
  useEffect(() => {
    if (state === "running") watching(true);
    // 새 버전으로 바뀌었으면 이 화면도 새 화면 파일로 다시 연다.
    else if (state && watching()) { watching(false); if (state === "done") location.reload(); }
  }, [state]);
  return { data: query.data, query, action, offline: state === "running" && query.isError };
}
