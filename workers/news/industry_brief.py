#!/usr/bin/env python3
"""산업별 뉴스 브리핑 → 텔레그램 '작전실' 그룹 (2026-12-22, 준성님 요청).

- data/industry-news/snapshot.json (industry-news 수집기가 채움)에서 업종별 최신 기사를 골라
  브리핑 문건을 만듭니다. 영어·외신 기사 제목은 로컬 젬마(workers/chat/app.py 의 ollama)로 한글 번역합니다.
- 기본은 화면 출력만 합니다. 실제 발송은 --send. 밤 00~07시(KST)에는 --force 없이는 보내지 않습니다.
- 봇 토큰은 web/.env.local 의 TELEGRAM_BOT_TOKEN. 받는 곳은 작전실 그룹(기본 여기에_방번호_입력),
  TM26_BRIEF_CHAT 환경변수로 바꿀 수 있습니다. 토큰은 출력·로그에 남기지 않습니다.
"""
import argparse, html, json, os, re, sys, time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'workers/chat'), str(ROOT / 'workers')]
from local_ai import installed, model_name
KST = timezone(timedelta(hours=9))
CHAT = os.environ.get('TM26_BRIEF_CHAT', '여기에_방번호_입력')
SECTORS = [('semiconductor', '반도체'), ('automotive', '자동차'), ('refining', '정유/화학'), ('renewable', '신재생'),
           ('telecom', '통신'), ('space', '우주'), ('finance', '금융시장')]
PER = {'policy': 4, 'company': 4, 'KR': 3, 'GLOBAL': 3, 'leader': 2}
COUNTRY = {'KR': '한국', 'JP': '일본', 'CN': '중국', 'US': '미국', 'EU': '유럽'}
WINDOW_H = 36


def load():
    d = json.loads((ROOT / 'data/industry-news/snapshot.json').read_text(encoding='utf8'))
    return d.get('items', []), d.get('updatedAt')


def pick(items, now):
    since = now - timedelta(hours=WINDOW_H)
    fresh = []
    for it in items:
        try:
            t = datetime.fromisoformat(it['publishedAt'].replace('Z', '+00:00'))
        except Exception:
            continue
        if t >= since:
            fresh.append((t, it))
    fresh.sort(key=lambda x: x[0], reverse=True)
    out = {}
    seen = set()
    for sid, _ in SECTORS:
        rows = {'policy': [], 'company': [], 'KR': [], 'GLOBAL': [], 'leader': []}
        for t, it in fresh:
            if sid not in it.get('sectors', []):
                continue
            key = re.sub(r'[\W_]+', '', it['title'].lower())[:40]
            if key in seen:
                continue  # 업종이 겹치는 기사는 먼저 나온 업종에만 싣는다(중복 방지)
            bucket = it.get('topic') or ('leader' if it.get('kind') == 'leadership' else ('KR' if it.get('market') == 'KR' else 'GLOBAL'))
            if len(rows[bucket]) >= PER[bucket]:
                continue
            seen.add(key)
            rows[bucket].append(it)
        out[sid] = rows
    return out


def is_english(text):
    return len(re.findall(r'[가-힣]', text)) < 2


STARTED = [False]
HOLD = ROOT / 'data/industry-news/ollama-hold'


def stop_gemma():
    """이 스크립트가 올린 Ollama 만 번역이 끝나면 다시 내린다(원래 꺼져 있었으므로)."""
    if STARTED[0]:
        import subprocess
        subprocess.run(['/bin/launchctl', 'bootout', f'gui/{os.getuid()}/com.tm26.ollama'], capture_output=True)
        subprocess.run(['/usr/bin/pkill', '-x', 'ollama'], capture_output=True)


def ensure_gemma(wait=90):
    """번역에 쓸 젬마(Ollama)가 꺼져 있으면 launchd 서비스(com.tm26.ollama)를 올리고 기다린다."""
    import subprocess
    def up():
        return installed(timeout=2) is not None
    if up():
        return True
    if HOLD.exists():
        return False  # 준성님 지시(12/22): Ollama 를 켜지 않는다. 다시 쓰려면 이 파일을 지운다.
    plist = Path.home() / 'Library/LaunchAgents/com.tm26.ollama.plist'
    if sys.platform != 'darwin' or not plist.exists():
        return False  # 전용 서비스가 없는 컴퓨터에서는 이용자가 켠 Ollama 만 쓰고, 켜거나 끄지 않는다.
    STARTED[0] = True
    uid = os.getuid()
    label = f'gui/{uid}/com.tm26.ollama'
    if subprocess.run(['/bin/launchctl', 'print', label], capture_output=True).returncode != 0:
        subprocess.run(['/bin/launchctl', 'bootstrap', f'gui/{uid}', str(plist)], capture_output=True)
    subprocess.run(['/bin/launchctl', 'kickstart', label], capture_output=True)
    for _ in range(wait // 3):
        if up():
            return True
        time.sleep(3)
    return False


def translate(titles):
    """영어 제목 → 한글. 실패하면 {} (원문 그대로 싣고 '번역 실패'를 표시)."""
    if not titles:
        return {}
    try:
        if not ensure_gemma():
            raise RuntimeError('Ollama 를 켜지 못했습니다')
        from app import ollama
        prompt = ('다음 영어·일본어·중국어 뉴스 제목(또는 요약)을 자연스러운 한국어로 번역하세요. 숫자는 그대로 두고, 회사명·인명·지명은 한국에서 쓰는 표기로 옮기되 확실하지 않으면 원문 그대로 두세요. 설명을 덧붙이지 마세요. 용어: リフレ派=리플레이션파(금융완화 지지파), 日銀=일본은행, 経産省=경제산업성, 工信部=공업정보화부, 人民银行=중국인민은행, 国务院=국무원, 发改委=국가발전개혁위원회, 比亚迪=BYD, 华为=화웨이, 宁德时代=CATL, 中芯国际=SMIC, 英伟达=엔비디아, 特斯拉=테슬라, 黄仁勋=젠슨 황(일본어에서는 ジェンスン・ファン 또는 엔비디아 CEO 문맥의 「ファン」만 「황」으로 옮기고, 그 밖의 ファン은 문맥대로 팬·냉각 팬·펀드(ファンド)로 옮길 것), 閣議=각의, 円安=엔저, 円高=엔고, 财政经济部=재정경제부(한국 부처 이름은 현재 공식 명칭인 재정경제부로), 半年度=반기(상반기가 아님), IT之家=IT즈자, Nvidia·NVIDIA=엔비디아, Orange County=오렌지카운티, Nikkei=닛케이. '
                  '입력과 같은 길이의 JSON 문자열 배열만 출력하세요.\n' + json.dumps(titles, ensure_ascii=False))
        res = ollama('chat', {'model': model_name(), 'messages': [{'role': 'user', 'content': prompt}], 'think': False,
                              'stream': False, 'keep_alive': -1, 'options': {'num_ctx': 8192, 'num_predict': 2500, 'temperature': 0}})
        text = res.get('message', {}).get('content', '')
        arr, _ = json.JSONDecoder().raw_decode(text[text.index('['):])  # 뒤에 붙은 설명 글은 버린다
        if len(arr) == len(titles) and all(isinstance(x, str) and x.strip() for x in arr):
            return dict(zip(titles, [x.strip() for x in arr]))
    except Exception as e:
        print('번역 실패:', str(e)[:200], file=sys.stderr)
    return {}


def build(now, items, updated):
    picked = pick(items, now)
    en = sorted({it['title'] for rows in picked.values() for b in rows.values() for it in b if is_english(it['title'])})
    ko = translate(en)
    stop_gemma()
    esc = html.escape
    parts = []
    head = f'<b>📰 산업별 뉴스 브리핑</b> · {now.astimezone(KST):%Y-%m-%d %H:%M} KST'
    if en and not ko:
        head += '\n<i>※ 번역 모듈이 응답하지 않아 일부 외신 제목은 영어 원문 그대로입니다.</i>'
    parts.append(head)
    for sid, label in SECTORS:
        rows = picked[sid]
        if not any(rows.values()):
            parts.append(f'<b>■ {label}</b>\n최근 {WINDOW_H}시간 새 기사가 없습니다.')
            continue
        lines = [f'<b>■ {label}</b>']
        for key, name in (('policy', '정책'), ('company', '기업'), ('KR', '국내'), ('GLOBAL', '해외·외신'), ('leader', '기업인 발언')):
            for it in rows[key]:
                title = it['title']
                shown = ko.get(title, title)
                label = f'{name}·{COUNTRY[it["country"]]}' if key in ('policy', 'company') and it.get('country') in COUNTRY else name
                tag = '' if key == 'KR' or not is_english(title) else (' (원문 번역)' if title in ko else ' (번역 실패·원문)')
                lines.append(f'• [{label}] <a href="{esc(it["url"], quote=True)}">{esc(shown)}</a> — {esc(it.get("source", ""))}{tag}')
        parts.append('\n'.join(lines))
    parts.append('<i>정책(한·일·중·미·유럽)과 대표 기업 소식을 업종별로 함께 담았습니다. 전체 기사는 TradingManager 뉴스 탭에서 보세요.</i>')
    # 텔레그램 한 통 4096자 제한 → 업종 단위로 묶어 3800자 안에서 나눈다
    msgs, cur = [], ''
    for p in parts:
        if cur and len(cur) + len(p) + 2 > 3800:
            msgs.append(cur)
            cur = ''
        cur = (cur + '\n\n' + p) if cur else p
    if cur:
        msgs.append(cur)
    return msgs


def token():
    for line in (ROOT / 'web/.env.local').read_text(encoding='utf8').splitlines():
        if line.startswith('TELEGRAM_BOT_TOKEN='):
            return line.split('=', 1)[1].strip().strip('"\'')
    raise SystemExit('TELEGRAM_BOT_TOKEN 이 web/.env.local 에 없습니다.')


def send(msgs):
    tok = token()
    for m in msgs:
        data = urlencode({'chat_id': CHAT, 'text': m, 'parse_mode': 'HTML', 'disable_web_page_preview': 'true'}).encode()
        with urlopen(Request(f'https://api.telegram.org/bot{tok}/sendMessage', data), timeout=30) as r:
            if not json.load(r).get('ok'):
                raise SystemExit('텔레그램 발송 실패')
        time.sleep(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--send', action='store_true')
    ap.add_argument('--force', action='store_true', help='밤 00~07시에도 보냄')
    a = ap.parse_args()
    now = datetime.now(timezone.utc)
    items, updated = load()
    msgs = build(now, items, updated)
    if not a.send:
        print('\n\n=====\n\n'.join(msgs))
        return
    if now.astimezone(KST).hour < 7 and not a.force:
        raise SystemExit('밤 00~07시(KST)에는 보내지 않습니다. (--force 로만 보냄)')
    send(msgs)
    print(f'발송 완료: {len(msgs)}통 → 작전실')


if __name__ == '__main__':
    main()
