// TradingManager 아이폰 위젯 (Scriptable, 중간·큰 위젯) — 브리핑 위젯 v2 (2026-12-03) — 최신 TradingManager 브리핑. 누르면 전문을 엽니다
// 맥미니가 5분마다 iCloud(Scriptable 폴더)에 써 두는 tm26-widget.json 을 읽습니다.
// 인터넷에 아무것도 열지 않습니다. 맥미니와 아이폰이 같은 iCloud 계정이면 됩니다.

// 색은 로컬 TradingManager 터미널 화면(styles/fincept.css)과 같습니다.
const C = {
  bg: new Color("#0b0b0b"),
  text: new Color("#f0f0f0"),
  dim: new Color("#8a8a8a"),
  amber: new Color("#eda12c"),
  line: new Color("#eda12c", 0.28),
  up: new Color("#00d395"),
  down: new Color("#ff5e72"),
}
const M = (n, w) => w === "b" ? Font.boldMonospacedSystemFont(n) : w === "s" ? Font.semiboldMonospacedSystemFont(n) : Font.regularMonospacedSystemFont(n)
const pct = r => (r > 0 ? "+" : "") + r.toFixed(2) + "%"
const col = r => r > 0 ? C.up : r < 0 ? C.down : C.dim
const num = n => Number(n).toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})

function txt(stack, s, font, color) {
  const t = stack.addText(String(s)); t.font = font; t.textColor = color || C.text
  t.lineLimit = 1; t.minimumScaleFactor = 0.7
  return t
}

// 위젯에서는 iCloud 파일 내려받기가 늦거나 막힐 때가 있어, 마지막 정상 자료를 기기 안에 저장해 두고 씁니다.
async function load() {
  const local = FileManager.local()
  const cache = local.joinPath(local.documentsDirectory(), "tm26-widget-cache.json")
  let d = null
  try {
    const fm = FileManager.iCloud()
    const path = fm.joinPath(fm.documentsDirectory(), "tm26-widget.json")
    if (fm.fileExists(path)) {
      if (!fm.isFileDownloaded(path)) await fm.downloadFileFromiCloud(path)
      const raw = fm.readString(path)
      if (raw) d = JSON.parse(raw)
    }
  } catch (e) {}
  if (d && d.ok) {
    try { local.writeString(cache, JSON.stringify(d)) } catch (e) {}
    return d
  }
  try { if (local.fileExists(cache)) return JSON.parse(local.readString(cache)) } catch (e) {}
  return null
}

function hr(stack) {
  const l = stack.addStack(); l.size = new Size(0, 0.5); l.backgroundColor = C.line
  l.addSpacer()
}

// 브리핑 글을 <b>제목</b> 기준으로 나눕니다.
function sections(text) {
  const out = []; const re = /<b>([^<]+)<\/b>/g; let m, last = null
  while ((m = re.exec(text))) {
    if (last) last.body = text.slice(last.end, m.index)
    last = {title: m[1].trim(), end: re.lastIndex, body: ""}; out.push(last)
  }
  if (last) last.body = text.slice(last.end)
  if (!out.length) out.push({title: "", body: text})
  return out.map(s => ({title: s.title, body: s.body.replace(/<[^>]+>/g, "").replace(/\n{3,}/g, "\n\n").trim()}))
}
// 위젯 칸에 맞게 문장 단위로 자릅니다(숫자 1.31% 같은 소수점에서는 끊지 않음).
function clip(text, max) {
  const flat = text.replace(/\s+/g, " ").trim()
  if (flat.length <= max) return flat
  const sents = flat.split(/(?<=[.!?。])\s+/)
  let out = ""
  for (const x of sents) { const nx = out ? out + " " + x : x; if (nx.length > max) break; out = nx }
  if (out) return out + " …"
  const cut = flat.slice(0, max); const k = cut.lastIndexOf(", ")
  return (k > max * 0.5 ? cut.slice(0, k) : cut.slice(0, max - 1)) + " …"
}
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

const fam = config.widgetFamily || "large"
const big = fam === "large" || fam === "extraLarge"

let d = null
try { d = await load() } catch (e) {}
const b = d && d.brief

// 앱에서 실행(위젯을 누름) → 전문을 터미널 스타일로 보여줍니다.
if (!config.runsInWidget && b) {
  const secs = sections(b.text)
  const html = `<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{background:#0b0b0b;color:#f0f0f0;font:15px/1.65 ui-monospace,Menlo,monospace;margin:0;padding:20px 18px 60px}
.h{color:#eda12c;font-weight:700;font-size:13px;letter-spacing:.04em}.t{font-size:20px;font-weight:700;margin:6px 0 2px}
.m{color:#8a8a8a;font-size:12px}hr{border:0;border-top:1px solid rgba(237,161,44,.28);margin:14px 0}
h3{color:#eda12c;font-size:14px;margin:22px 0 6px}p{margin:0 0 10px;white-space:pre-wrap}</style>
<div class="h">TRADING MANAGER</div><div class="t">${esc(b.title || "브리핑")}</div>
<div class="m">${esc(b.day || "")} ${esc(b.at || "")}</div><hr>
${secs.map(s => (s.title ? `<h3>${esc(s.title)}</h3>` : "") + s.body.split(/\n\n+/).map(p => `<p>${esc(p)}</p>`).join("")).join("")}`
  const wv = new WebView(); await wv.loadHTML(html); await wv.present(true)
  Script.complete()
} else {
  const w = new ListWidget()
  w.backgroundColor = C.bg
  w.setPadding(14, 16, 12, 16)
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000)
  try {
    const h = w.addStack(); h.centerAlignContent()
    txt(h, "TRADING MANAGER", M(10, "b"), C.amber)
    h.addSpacer()
    txt(h, b ? `${(b.day || "").slice(5).replace("-", "/")} ${b.at || ""}` : "--", M(10), C.dim)
    w.addSpacer(6); hr(w); w.addSpacer(8)
    if (!b) {
      txt(w, "> 브리핑 대기 중", M(12, "s"))
      w.addSpacer(3)
      txt(w, "  맥미니와 iCloud 동기화를 확인하세요", M(10), C.dim)
    } else {
      txt(w, b.title || "브리핑", M(big ? 15 : 13, "b"))
      w.addSpacer(big ? 8 : 5)
      const secs = sections(b.text)
      const t = w.addText(clip(secs[0].body, big ? 225 : 90)); t.font = Font.systemFont(big ? 13 : 12)
      t.textColor = C.text; t.minimumScaleFactor = 0.8
      if (big && secs[1]) {
        w.addSpacer(10)
        txt(w, secs[1].title, M(10, "s"), C.amber)
        w.addSpacer(4)
        const t2 = w.addText(clip(secs[1].body, 125)); t2.font = Font.systemFont(12)
        t2.textColor = C.dim; t2.minimumScaleFactor = 0.8
      }
      w.addSpacer()
      txt(w, "눌러서 전문 보기 ›", M(9), C.dim)
    }
  } catch (e) {
    txt(w, "ERR " + e, M(9), C.down)
  }
  w.url = "scriptable:///run/" + encodeURIComponent(Script.name())
  if (config.runsInWidget) Script.setWidget(w); else await w.presentLarge()
  Script.complete()
}
