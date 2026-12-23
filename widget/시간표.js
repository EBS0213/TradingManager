// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: green; icon-glyph: sf:wand.and.stars;
// 시간표 위젯 (Scriptable용)
// 사용법: Scriptable 앱에 새 스크립트로 붙여넣고 이름을 "시간표"로 저장 → 홈/잠금 화면에 Scriptable 위젯 추가 → 스크립트 "시간표" 선택.
// 작은 위젯의 '매개변수(Parameter)'에 "진도"라고 쓰면 재경 진도 위젯, 비우면 다음 시험 위젯이 됩니다.

// 디자인: TradingManager 터미널 스타일 (2026-12-03). 원본은 맥미니 ~/Projects/TM26-Local/widget/backup/시간표.원본.js
const C = { bg:"#0b0b0b", fg:"#f0f0f0", muted:"#8a8a8a", chip:"#161616", amber:"#eda12c", line:"#3a2c14",
  jae:"#ff5c76", com:"#e9a23b", eng:"#6f97ff", data:"#35c2b8", job:"#a888f2", career:"#8d9bb5", course:"#5cc27c", life:"#5f6676", ok:"#5cc27c" };

const EVENTS = [
 ["2026-12-14","컴활 1급 필기 응시","exam","com"],
 ["2026-12-27","토익 850+ 응시","exam","eng"],
 ["2026-12-30","ERP정보관리사 접수 마감","deadline","data"],
 ["2026-12-30","컴활 1급 실기 응시","exam","com"],
 ["2027-01-08","ADsP 접수 마감","deadline","data"],
 ["2027-01-08","위험물기능사 필기 접수 마감","deadline","job"],
 ["2027-01-20","위험물기능사 필기","exam","job"],
 ["2027-01-12","재경관리사 접수 마감","deadline","jae"],
 ["2027-01-23","ERP정보관리사 물류 1급 시험","exam","data"],
 ["2027-01-30","재경관리사 시험","exam","jae"],
 ["2027-02-06","ADsP 시험","exam","data"],
 ["2027-02-09","OPIc IH 응시","exam","eng"],
 ["2027-02-20","MS AB-730 (AI Business Professional)","exam","data"],
 ["2027-02-13","PL-300 응시","exam","data"],
 ["2027-02-20","AICE Associate 접수 마감","deadline","data"],
 ["2027-02-27","AICE Associate 시험","exam","data"],
 ["2027-03-06","KPM 시험","exam","job"],
 ["2027-03-15","국제무역사 접수 마감","deadline","job"],
 ["2027-03-15","상반기 공채 서류 마감 (보통 3월 중순)","deadline","career"],
 ["2027-03-16","위험물기능사 실기","exam","job"],
 ["2027-03-20","AWS AI Practitioner","exam","data"],
 ["2027-03-28","국제무역사 1급 시험","exam","job"]
];

const PERIODS = [["2026-12-02", "2026-12-14"], ["2026-12-15", "2026-12-31"], ["2027-01-01", "2027-01-15"], ["2027-01-16", "2027-01-31"], ["2027-02-01", "2027-02-28"], ["2027-03-01", "2027-03-31"]];

const TT = [
 ["07:00","07:15","샤워·청소"],
 ["07:15","09:15",["토익 강의 (문법·유형, LC 파트별)","토익 실전 모의고사 (12.27 응시) → PL-300","PL-300 (1차, ~1.14) → ERP 물류","ERP 물류 (~1.23) → ADsP","ADsP (~2.6) → OPIc (~2.9) → AB-730 (~2.20) → AICE 마무리 (2.21~2.26) → 인적성","KPM 마무리 (~3.6) → 인적성 (GSAT·SKCT)"]],
 ["09:15","09:25","휴식"],
 ["09:25","11:25",["컴활 필기 (이론·기출)","컴활 실기 (엑셀, ~12.30)","ERP 물류 (이론·실무)","재경 회독","ADsP (~2.6) → PL-300 마무리 (2.7~2.12) → 인적성","국제무역사"]],
 ["11:25","11:35","휴식"],
 ["11:35","12:35",["토익 LC 받아쓰기·단어","PL-300 (Power BI 입문)","위험물기능사 필기 (기출)","위험물 필기 (~1.20) → OPIc 스크립트","OPIc (~2.8) → PL-300 (2.9~2.12) → 인적성","위험물 실기 필답형 (~3.16) → 인적성"]],
 ["12:35","13:00","점심"],
 ["13:00","15:00",["재경 이론","재경 이론·적중문제","재경 기출","재경 기출 다시 풀기","AICE (Python, ~2.27) → 자기소개서","KPM (~3.6) → 국제무역사"]],
 ["15:00","15:10","휴식"],
 ["15:10","17:10",["재경 적중문제","컴활 실기 (액세스·기출)","재경 기출 해설·오답","재경 오답·약점 과목","KPM","자기소개서·면접"]],
 ["17:10","17:20","휴식"],
 ["17:20","17:40","저녁"],
 ["17:40","17:50","휴식"],
 ["17:50","18:50",["토익 RC 실전 풀이 (Part 5~7 시간 재기)","재경 적중문제 이어 풀기 (오늘 범위)","PL-300 (1차, ~1.14) → 재경","ADsP","KPM","국제무역사"]],
 ["18:50","19:50",["AI·직무 강좌","재경 오답 (오늘 틀린 적중문제 다시)","재경 복습","재경 암기 카드","AI·직무 강좌","AWS AI Practitioner (3.8~3.19) → 강좌"]],
 ["19:50","20:00","휴식"],
 ["20:00","21:00",["AI·직무 강좌","AI·직무 강좌","AI·직무 강좌","AI·직무 강좌","AI·직무 강좌","AI·직무 강좌"]],
 ["21:00","22:30","운동"],
 ["22:30","23:00","샤워"],
 ["23:00","24:00","독서"],
 ["00:00","07:00","수면"]
];

const CURR = ["재무 1장 재무회계와 이론 (3–28)", "2장 자산 이론 (29–47)", "2장 적중문제 앞부분 (48–65)", "2장 적중문제 뒷부분 (66–85)", "3장 부채와 자본 이론 (86–104)", "3장 뒷부분 (105–122)", "4장 포괄손익계산서 이론 (123–144)", "4장 적중문제 (145–175)", "5장 특수회계 (176–196)", "5장 특수회계 (197–216)", "원가 1장 원가회계 이론 (449–481)", "원가 1장 적중문제 (482–512)", "원가 1장 적중문제 (513–543)", "원가 2장 관리회계 (544–577)", "원가 2장 관리회계 (578–610)", "재무·원가 오답 (12.9 표시한 문제 포함)", "세무 1~2장 조세총론·국세기본법 (217–242)", "세무 3장 법인세 이론 (243–282)", "3장 법인세 적중문제 (283–300)", "3장 법인세 적중문제 (301–319)", "4장 소득세법 (320–355)", "4장 소득세법 (356–390)", "5장 부가가치세법 이론 (391–419)", "5장 적중문제 (420–448)", "세무 오답 + 암기 카드 정리", "세무 암기 카드만 (1시간)", "재무 2회독: 1~3장 틀린 적중문제", "재무 2회독: 4~5장 틀린 적중문제", "암기 카드만 (1시간)", "원가 2회독: 원가회계", "원가 2회독: 관리회계", "세무 2회독: 법인세", "세무 2회독: 소득세·부가세", "기출 1회 (611–648)", "기출 2회 (649–688)", "기출 1·2회 오답", "기출 3회 (689–729)", "기출 4회 (730–770)", "기출 3·4회 오답", "기출 5회 (771–811)", "기출 6회 (812–852)", "기출 7회 (853–893)", "기출 5~7회 오답", "기출 1~7회 틀린 문제 다시", "약점 과목 집중 (기출 점수 가장 낮은 과목)", "재무 3회독: 1~3장", "재무 3회독: 4~5장", "원가 3회독", "세무 3회독: 법인세", "세무 3회독: 소득세·부가세", "기출 1·2회 다시 풀기", "기출 3·4회 다시 풀기", "암기 카드만 (1시간)", "기출 5회 다시 풀기", "기출 6·7회 다시 풀기", "전체 오답 (재무·원가)", "전체 오답 (세무)", "70점 미달 과목 집중", "실전 모의 1회 + 암기 카드", "시험"];

// ---------- 계산 ----------
const now = new Date();
const dayNum = d => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const dn = s => { const [y,m,d] = s.split("-").map(Number); return Math.floor(Date.UTC(y,m-1,d)/864e5); };
const today = dayNum(now);
const mins = now.getHours()*60 + now.getMinutes();
const toMin = t => { const [h,m] = t.split(":").map(Number); return h*60+m; };
const WD = "일월화수목금토";
const md = s => { const [y,m,d] = s.split("-").map(Number); const w = new Date(y,m-1,d).getDay(); return `${m}.${d} (${WD[w]})`; };
const isLife = t => /휴식|점심|저녁|운동|샤워|수면|독서|청소|헤어컷/.test(t);
function catOf(t){ if(isLife(t))return "life"; if(/재경/.test(t))return "jae"; if(/컴활/.test(t))return "com";
  if(/토익|OPIc|영어|영문/.test(t))return "eng"; if(/PL-300|ADsP|AICE|ERP/.test(t))return "data"; if(/KPM|외환|국제무역|위험물/.test(t))return "job";
  if(/인적성|자기소개서|면접/.test(t))return "career"; if(/강좌/.test(t))return "course"; return "life"; }

let pi = PERIODS.findIndex(p => today >= dn(p[0]) && today <= dn(p[1]));
const before = today < dn(PERIODS[0][0]);
if (pi < 0) pi = before ? 0 : PERIODS.length-1;
const SPECIAL = {};
const todayIso = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
const cell = r => { const sp = SPECIAL[todayIso]; if (sp && toMin(r[0]) >= toMin(sp[0]) && toMin(r[0]) < toMin(sp[1])) return sp[2]; return Array.isArray(r[2]) ? r[2][pi] : r[2]; };

let ci = TT.findIndex(r => mins >= toMin(r[0]) && mins < toMin(r[1]));
if (ci < 0) ci = TT.length - 1;
const cur = TT[ci];
let ni = ci; for (let j=1;j<=TT.length;j++){ const k=(ci+j)%TT.length; if(!isLife(cell(TT[k]))){ni=k;break;} }
const nxt = TT[ni];
const left = toMin(cur[1]) - mins;
const pct = Math.max(0, Math.min(1, (mins - toMin(cur[0])) / (toMin(cur[1]) - toMin(cur[0]))));
const fmtLeft = m => m >= 60 ? `${Math.floor(m/60)}시간 ${m%60}분` : `${m}분`;

const upcoming = EVENTS.filter(e => dn(e[0]) >= today).sort((a,b)=>dn(a[0])-dn(b[0]));
const nextExam = upcoming.find(e => e[2]==="exam");
const dd = e => { const d = dn(e[0]) - today; return d === 0 ? "D-DAY" : `D-${d}`; };
const jaeExam = EVENTS.find(e => e[1]==="재경관리사 시험");
const jaeDay = today - dn("2026-12-02"); // 0-based
const curText = before ? "내일 07:00 시작" : cell(cur);
const curCat = before ? "jae" : catOf(cell(cur));

// ---------- 그리기 도우미 ----------
const col = h => new Color(h);
function txt(stack, s, size, color, bold=false, mono=false){
  const t = stack.addText(s);
  t.font = bold ? Font.boldMonospacedSystemFont(size) : Font.regularMonospacedSystemFont(size);
  t.textColor = col(color); t.lineLimit = 1; t.minimumScaleFactor = 0.6; return t;
}
function bar(w, h, p, color){
  const dc = new DrawContext(); dc.size = new Size(w, h); dc.opaque = false; dc.respectScreenScale = true;
  const bg = new Path(); bg.addRect(new Rect(0,0,w,h)); dc.addPath(bg); dc.setFillColor(col(C.chip)); dc.fillPath();
  const fg = new Path(); fg.addRect(new Rect(0,0,Math.max(2,w*p),h)); dc.addPath(fg); dc.setFillColor(col(color)); dc.fillPath();
  return dc.getImage();
}
function ring(size, p){
  const dc = new DrawContext(); dc.size = new Size(size,size); dc.opaque=false; dc.respectScreenScale=true;
  const lw = 5, r = size/2 - lw;
  dc.setStrokeColor(new Color("#ffffff",0.3)); dc.setLineWidth(lw); dc.strokeEllipse(new Rect(lw,lw,size-2*lw,size-2*lw));
  const path = new Path(); const steps = Math.max(1, Math.round(60*p));
  for (let i=0;i<=steps;i++){ const a = -Math.PI/2 + 2*Math.PI*p*i/steps; const pt = new Point(size/2 + r*Math.cos(a), size/2 + r*Math.sin(a)); i ? path.addLine(pt) : path.move(pt); }
  dc.addPath(path); dc.setStrokeColor(Color.white()); dc.strokePath();
  return dc.getImage();
}

// ---------- 위젯 ----------
const fam = config.widgetFamily || "medium";
const param = (args.widgetParameter || "").trim();
const w = new ListWidget();
w.backgroundColor = col(C.bg);
w.refreshAfterDate = new Date(now.getTime() + 5*60*1000);
w.url = "https://claude.ai/artifact/2dXQppZeosab2HPT97hJov";

if (fam === "small" && param === "진도") {
  w.setPadding(14,14,14,14);
  txt(w, "재경 진도", 11, C.amber, true);
  w.addSpacer(6);
  if (jaeDay >= 0 && jaeDay < CURR.length) {
    const r = w.addStack(); r.bottomAlignContent();
    txt(r, String(jaeDay+1), 40, C.fg, true, true); txt(r, " /"+CURR.length+"일", 16, C.muted, false, true);
    w.addSpacer(4); txt(w, CURR[jaeDay], 13, C.fg, true);
  } else if (jaeDay < 0) { txt(w, "내일 시작", 24, C.fg, true); w.addSpacer(4); txt(w, CURR[0], 13, C.fg, true); }
  else { txt(w, "재경 끝", 24, C.fg, true); w.addSpacer(4); txt(w, "지금: " + cell(TT[7]), 12, C.muted); }
  w.addSpacer();
  const f = w.addStack(); txt(f, "재경 시험", 11, C.muted); f.addSpacer(); if (dn(jaeExam[0]) >= today) txt(f, dd(jaeExam), 11, C.jae, true, true);
} else if (fam === "small") {
  w.setPadding(14,14,14,14);
  txt(w, "다음 시험", 11, C.amber, true);
  w.addSpacer(6);
  if (nextExam) {
    const d = dn(nextExam[0]) - today;
    txt(w, dd(nextExam), 40, d <= 14 ? C.jae : C.fg, true, true);
    w.addSpacer(2); txt(w, nextExam[1], 15, C.fg, true); txt(w, md(nextExam[0]), 12, C.muted);
  } else txt(w, "계획 완료", 20, C.fg, true);
  w.addSpacer();
  const dl = upcoming.find(e => e[2]==="deadline" && dn(e[0]) - today <= 14);
  const ex2 = upcoming.filter(e => e[2]==="exam")[1];
  const f = w.addStack();
  if (dl) { txt(f, dl[1].replace(" 마감",""), 11, C.muted); f.addSpacer(); const d = dn(dl[0])-today; txt(f, (d===0?"오늘":"D-"+d)+" 마감", 11, d<=3?C.jae:C.fg, true); }
  else if (ex2) { txt(f, ex2[1], 11, C.muted); f.addSpacer(); txt(f, dd(ex2), 11, C.fg, true, true); }
} else if (fam === "accessoryRectangular") {
  txt(w, before ? "시간표 · 내일 07:00 시작" : "지금 " + curText, 14, "#ffffff", true);
  txt(w, before ? "재경 접수 ~1.12 (추정)" : `${fmtLeft(left)} 남음 · 다음 ${cell(nxt)}`, 12, "#ffffff");
  if (nextExam) txt(w, `${nextExam[1]} ${dd(nextExam)}`, 12, "#ffffff");
} else if (fam === "accessoryCircular") {
  const target = dn(jaeExam[0]) >= today ? jaeExam : nextExam;
  const total = 30, d = target ? dn(target[0]) - today : 0;
  w.backgroundImage = ring(76, Math.max(0.03, 1 - Math.min(d,total)/total));
  w.addSpacer(); const s = w.addStack(); s.layoutVertically(); s.centerAlignContent();
  const nm0 = target ? target[1].split(" ")[0] : ""; const a = txt(s, nm0.length > 4 ? nm0.slice(0,2) : nm0, 10, "#ffffff"); a.centerAlignText();
  const b = txt(s, target ? dd(target) : "끝", 16, "#ffffff", true, true); b.centerAlignText();
  w.addSpacer();
} else if (fam === "accessoryInline") {
  txt(w, before ? "시간표 · 내일 07:00 시작" : `${curText} · ${cur[1]}까지`, 12, "#ffffff");
} else {
  // medium (large도 같은 구성)
  w.setPadding(14,16,14,16);
  const row = w.addStack(); row.layoutHorizontally();
  const L = row.addStack(); L.layoutVertically(); L.size = new Size(170, 0);
  txt(L, `지금 ${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}`, 11, C.amber, true);
  L.addSpacer(4);
  txt(L, curText, 20, C.fg, true);
  txt(L, before ? "12.2 시작" : `${cur[0]}–${cur[1]} · ${fmtLeft(left)} 남음`, 12, C.muted);
  L.addSpacer(6);
  if (!before) { const im = L.addImage(bar(150, 4, pct, C[curCat])); im.imageSize = new Size(150, 4); }
  L.addSpacer();
  const n = L.addStack(); n.centerAlignContent();
  txt(n, "다음", 11, C.muted); n.addSpacer(6); txt(n, nxt[0], 11, C.amber); n.addSpacer(6); txt(n, cell(nxt), 11, C.fg);
  row.addSpacer(10);
  const sep = row.addStack(); sep.size = new Size(0.5, 112); sep.backgroundColor = new Color(C.amber, 0.28);
  row.addSpacer(10);
  const R = row.addStack(); R.layoutVertically();
  txt(R, "다가오는 날짜", 11, C.amber, true); R.addSpacer(6);
  upcoming.slice(0,3).forEach(e => {
    const it = R.addStack(); it.centerAlignContent();
    const chip = it.addStack(); chip.size = new Size(46, 20); chip.cornerRadius = 2; chip.centerAlignContent();
    const d = dn(e[0]) - today; const hot = d <= 3;
    chip.backgroundColor = col(C.chip); chip.borderWidth = 1; chip.borderColor = new Color(hot ? C.jae : C.amber, hot ? 0.9 : 0.35);
    txt(chip, dd(e), 11, hot ? C.jae : C.amber, true, true);
    it.addSpacer(6);
    const nm = it.addStack(); nm.layoutVertically();
    txt(nm, e[1], 12, C.fg); txt(nm, md(e[0]), 10, C.muted);
    R.addSpacer(5);
  });
}

if (config.runsInWidget) Script.setWidget(w);
else if (fam === "small") await w.presentSmall(); else await w.presentMedium();
Script.complete();
