"use client";
import { createContext, useContext, useEffect, useState } from "react";

// 화면마다 보고 있던 상태(선택 종목·검색어·쪽수 등)를 방문 기록 한 칸에 함께 보관한다.
type HistoryStore = { read: (key: string) => unknown; save: (key: string, view: unknown) => void; step: () => void };
export const HistoryViewContext = createContext<HistoryStore>({ read: () => undefined, save: () => {}, step: () => {} });

/** 뒤로/앞으로 가기로 돌아왔을 때 되살릴 상태. 처음 여는 화면이면 undefined. */
export function useRestoredView<T extends object>(key: string): Partial<T> | undefined {
  const store = useContext(HistoryViewContext);
  const [view] = useState(() => store.read(key) as Partial<T> | undefined);
  return view;
}
/** 현재 상태를 기록에 저장하고, 새 기록을 시작하는 step을 돌려준다(상태를 바꾸기 직전에 호출). */
export function useSavedView(key: string, view: object) {
  const { save, step } = useContext(HistoryViewContext);
  const json = JSON.stringify(view);
  useEffect(() => save(key, JSON.parse(json)), [key, json, save]);
  return step;
}
