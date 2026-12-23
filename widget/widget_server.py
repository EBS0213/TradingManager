#!/usr/bin/env python3
"""아이폰 Scriptable 위젯용 읽기 전용 요약 서버 (2026-12-02).

- 127.0.0.1:8767 에서만 듣습니다(외부 공개 없음).
- 5분마다 요약을 Scriptable iCloud 폴더에 써서 아이폰 위젯이 읽게 합니다.
- 내보내는 것: 코스피·코스닥·S&P500·나스닥, 공포탐욕지수, 미국 스크리너 상위 3개.
- 로컬 사이트(127.0.0.1:8766)의 공개 API 만 읽습니다. 게시판·관심종목은 건드리지 않습니다.
"""
import json, os, threading, time, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SITE = "http://127.0.0.1:8766"
PORT = 8767
CACHE = {"at": 0, "body": None}
TTL = 60  # 초
# 아이폰 Scriptable 이 iCloud 로 읽는 파일 (네트워크 공개 없이 전달, 2026-12-03)
ICLOUD = os.path.expanduser("~/Library/Mobile Documents/iCloud~dk~simonbs~Scriptable/Documents/tm26-widget.json")
PUSH_EVERY = 300  # 초


def get(path, timeout=20):
    req = urllib.request.Request(SITE + path, headers={"Host": "127.0.0.1:8766"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def idx(i):
    return {"name": i.get("name"), "price": i.get("price"), "rate": i.get("rate")}


def build():
    out = {"ok": True, "at": time.strftime("%Y-%m-%d %H:%M"), "indices": [], "fear": None, "kr": [], "us": [], "errors": []}
    try:
        m = get("/api/market")
        kr = {i["code"]: i for i in m.get("indices", [])}
        world = {i["code"]: i for i in m.get("world", [])}
        for src, code in ((kr, "KOSPI"), (kr, "KOSDAQ"), (world, ".INX"), (world, ".IXIC")):
            if code in src:
                out["indices"].append(idx(src[code]))
    except Exception as e:
        out["errors"].append(f"지수: {e}")
    try:
        f = get("/api/gauge").get("fear") or {}
        out["fear"] = {"score": round(f["score"]), "label": f.get("ratingKo"),
                       "prev": round(f.get("prevClose") or f["score"])}
    except Exception as e:
        out["errors"].append(f"공포탐욕: {e}")
    for mk, key in (("KR", "kr"), ("US", "us")):
        try:
            s = get(f"/api/screener/latest?market={mk}", timeout=40)
            rows = [x for x in s.get("result", [])
                    if x.get("판정") == "통과" and not x.get("부적합사유") and not x.get("제외사유")]
            rows.sort(key=lambda x: -(x.get("종합점수") or 0))
            out[key + "Stamp"] = s.get("stamp")
            out[key] = [{"code": x.get("코드"), "name": x.get("종목명"), "score": x.get("종합점수"),
                         "grade": x.get("등급"), "price": x.get("현재가"),
                         "rate": round((x.get("등락률") or 0) * 100, 2),
                         "state": x.get("피벗상태")} for x in rows[:5]]
        except Exception as e:
            out["errors"].append(f"{mk} 스크리너: {e}")
    try:
        items = get("/api/brief").get("items") or []  # 목록만 읽습니다(?run 없음 → 새로 만들거나 보내지 않음)
        if items:
            b = items[0]
            out["brief"] = {"title": b.get("title"), "day": b.get("day"), "at": b.get("at"),
                            "slot": b.get("slot"), "text": b.get("text") or ""}
    except Exception as e:
        out["errors"].append(f"브리핑: {e}")
    return json.dumps(out, ensure_ascii=False).encode()


class H(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0].rstrip("/") not in ("", "/widget"):
            self.send_response(404); self.end_headers(); return
        if not CACHE["body"] or time.time() - CACHE["at"] > TTL:
            CACHE["body"], CACHE["at"] = build(), time.time()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(CACHE["body"])

    def log_message(self, *a):
        pass


def push_loop():
    while True:
        try:
            body = build()
            CACHE["body"], CACHE["at"] = body, time.time()
            tmp = ICLOUD + ".tmp"
            with open(tmp, "wb") as f:
                f.write(body)
            os.replace(tmp, ICLOUD)
        except Exception as e:
            print("push 실패:", e, flush=True)
        time.sleep(PUSH_EVERY)


if __name__ == "__main__":
    threading.Thread(target=push_loop, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
