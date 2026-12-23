// TradingManager 아이폰 위젯 (Scriptable, 큰 위젯 권장) — 가격 위젯 v5 (2026-12-03) — 큰 위젯: 위 지수 / 아래 한국·미국 스크리너 5개씩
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
function cell(row, width, s, font, color, right) {
  const c = row.addStack(); c.size = new Size(width, 0)
  if (right) c.addSpacer()
  txt(c, s, font, color)
  if (!right) c.addSpacer()
}

const fam = config.widgetFamily || "large"
const big = fam === "large" || fam === "extraLarge"
const N = big ? 5 : 3                 // 스크리너 종목 수
// 높이는 고정하지 않고 빈 칸(spacer)이 위젯 크기만큼 늘어나 아래까지 채웁니다(기기마다 위젯 크기가 다름).
const COL = 145                       // 아래 좌우 칸 너비

const w = new ListWidget()
w.backgroundColor = C.bg
w.setPadding(14, 16, 14, 16)
w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000)

let d = null
try { d = await load() } catch (e) {}

try {
  const h = w.addStack(); h.centerAlignContent()
  txt(h, "TM26", M(11, "b"), C.amber)
  h.addSpacer()
  txt(h, d && d.at ? d.at.slice(5).replace("-", "/") : "--", M(10), C.dim)
  w.addSpacer(6); hr(w)

  if (!d || !d.ok) {
    w.addSpacer(8)
    txt(w, "> 자료 대기 중", M(12, "s"))
    w.addSpacer(3)
    txt(w, "  맥미니와 iCloud 동기화를 확인하세요", M(10), C.dim)
  } else {
    // ── 위 절반: 지수 2×2
    const top = w.addStack(); top.layoutVertically()
    top.addSpacer()
    for (let row = 0; row < 2; row++) {
      if (row) top.addSpacer(big ? 14 : 4)
      const r = top.addStack()
      for (let k = 0; k < 2; k++) {
        const i = d.indices[row * 2 + k]; if (!i) continue
        if (k) r.addSpacer()
        const c = r.addStack(); c.layoutVertically(); c.size = new Size(COL, 0)
        if (big) {
          txt(c, i.name, M(10), C.dim)
          c.addSpacer(2)
          const v = c.addStack(); v.bottomAlignContent()
          txt(v, num(i.price), M(17, "s"))
          v.addSpacer()
          txt(v, pct(i.rate), M(12, "s"), col(i.rate))
        } else {
          const v = c.addStack(); v.centerAlignContent()
          txt(v, i.name, M(10), C.dim); v.addSpacer(4)
          txt(v, num(i.price), M(11, "s")); v.addSpacer()
          txt(v, pct(i.rate), M(10), col(i.rate))
        }
      }
    }
    top.addSpacer()
    hr(w)

    // ── 아래 절반: 한국 | 미국 스크리너
    w.addSpacer(big ? 8 : 4)
    const bot = w.addStack(); bot.layoutHorizontally()
    const list = (title, rows, kr) => {
      const c = bot.addStack(); c.layoutVertically(); c.size = new Size(COL, 0)
      txt(c, title, M(10, "s"), C.amber)
      c.addSpacer(big ? 6 : 3)
      for (const s of (rows || []).slice(0, N)) {
        const r = c.addStack(); r.centerAlignContent()
        cell(r, COL - 58, kr ? s.name : s.code, M(big ? 13 : 11, kr ? "s" : "b"), C.text)
        cell(r, 58, pct(s.rate), M(big ? 12 : 10), col(s.rate), true)
        c.addSpacer()
      }
    }
    list("한국 스크리너", d.kr, true)
    bot.addSpacer()
    const sep = bot.addStack(); sep.size = new Size(0.5, big ? 150 : 50); sep.backgroundColor = C.line
    bot.addSpacer()
    list("미국 스크리너", d.us, false)
  }
} catch (e) {
  txt(w, "ERR " + e, M(9), C.down)
}

w.url = "scriptable:///run/" + encodeURIComponent(Script.name())
if (config.runsInWidget) Script.setWidget(w); else await w.presentLarge()
Script.complete()
