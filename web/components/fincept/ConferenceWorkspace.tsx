"use client";

import { useState } from "react";
import { useRestoredView, useSavedView } from "../app/HistoryView";
import ResearchWorkspace from "./ResearchWorkspace";
import ResearchDesk from "./ResearchDesk";

type View = "calls" | "archive" | "calendar";

export default function ConferenceWorkspace({ onNavigate }: { onNavigate: (page: string) => void }) {
  const restored = useRestoredView<{ view: View }>("conference");
  const [view, setView] = useState<View>(restored?.view ?? "calls");
  const step = useSavedView("conference", { view });
  const open = (next: View) => { if (next === view) return; step(); setView(next); };
  const navigate = (page: string) => {
    if (page === "calendar" || page === "calls" || page === "archive") open(page);
    else onNavigate(page);
  };
  return <div className="fc-conference">
    <nav className="fc-conference-tabs" aria-label="컨퍼런스콜 보기">
      <button type="button" aria-pressed={view === "calls"} onClick={() => open("calls")}>컨퍼런스콜</button>
      <button type="button" aria-pressed={view === "calendar"} onClick={() => open("calendar")}>실적 일정</button>
      <button type="button" aria-pressed={view === "archive"} onClick={() => open("archive")}>아카이브</button>
    </nav>
    {view === "calendar" ? <div className="fc-calendar-scroll"><ResearchDesk page="calendar" embedded onNavigate={navigate} /></div> : <ResearchWorkspace key={view} initialTab="calls" conferenceOnly archiveOnly={view === "archive"} onNavigate={navigate} />}
  </div>;
}
