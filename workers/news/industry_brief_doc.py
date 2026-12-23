#!/usr/bin/env python3
"""산업·기업 브리핑 문건(장마감 브리핑과 같은 TM26 카드 양식, 2026-12-22).

기존 industry_brief.py 는 기사 링크 목록이었고, 이 스크립트는 업종별 기사를 묶어 문장으로 풀어 쓴
한 건의 문건을 여러 장 카드로 만든다. 쓰는 방법은 시황 브리핑과 같다.
  - 글 작성: ~/기업분석리포트/코덱스실행.py 의 run()  (Claude Code 구독, 기본 모델 claude-opus-5-5)
  - 카드 그리기: ~/기업분석리포트/터미널카드.py 의 절카드()
기본은 글과 카드만 만들고 보내지 않는다.  --send 는 작전실(여기에_방번호_입력)에만 보낸다.
공개 채널(Awake Korea)로는 어떤 옵션으로도 보내지 않는다.
실행은 ~/기업분석리포트/.venv/bin/python (playwright 가 있는 쪽)으로.
"""
import argparse, html, json, os, re, sys, time, uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
CARD_HOME = Path.home() / '기업분석리포트'
sys.path.insert(0, str(CARD_HOME))
KST = timezone(timedelta(hours=9))
CHAT = '여기에_방번호_입력'                       # 작전실 (시험·정기 발송 모두 이 방)
BLOCKED_CHATS = {'여기에_방번호_입력'}          # Awake Korea 공개 채널
SECTORS = [('semiconductor', '반도체'), ('automotive', '자동차'), ('refining', '정유/화학'), ('renewable', '신재생'),
           ('telecom', '통신'), ('space', '우주'), ('finance', '금융시장')]
WINDOW_H = 36
PER_SECTOR = 14
COUNTRY = {'KR': '한국', 'JP': '일본', 'CN': '중국', 'US': '미국', 'EU': '유럽'}

# 업종과 무관한 잡음: 스포츠, 인사·행사 안내, 사진 설명 등
NOISE = re.compile(r'농구|야구|축구|배구|골프|WKBL|KBL\b|KBO|NBA|NFL|스포츠|\[포토\]|\(사진\)|포토뉴스|사진 ?설명|부고|부음|'
                   r'인사 ?발령|\[인사\]|\[부고\]|승진 ?인사|임원 ?인사|세미나|심포지엄|시상식|\bsports?\b|\bbasketball\b|\bbaseball\b|\bsoccer\b', re.I)
# 정책 기사는 정책 낱말이 실제로 있어야 한다
POLICY = re.compile(r'정책|규제|법안|법률|개정|입법|정부|보조금|세액공제|관세|수출 ?통제|제재|승인|허가|인가|지원책|지원금|장관|위원회|당국|'
                    r'표준|의무화|금지|면제|예산|감독|공정위|산업부|국회|백악관|의회|EU 집행위|'
                    r'policy|regulat|tariff|subsid|export control|sanction|bill\b|law\b|ministry|commission|approval|ban\b|mandate|tax credit', re.I)


def load():
    d = json.loads((ROOT / 'data/industry-news/snapshot.json').read_text(encoding='utf8'))
    return d.get('items', [])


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
    out, seen = {}, set()
    for sid, _ in SECTORS:
        rows = []
        for t, it in fresh:
            if sid not in it.get('sectors', []):
                continue
            text = it['title'] + ' ' + (it.get('summary') or '')
            if NOISE.search(it['title']):
                continue
            if it.get('topic') == 'policy' and not POLICY.search(text):
                continue            # 정책 칸에 들어왔지만 정책 기사가 아님
            key = re.sub(r'[\W_]+', '', it['title'].lower())[:40]
            if key in seen:
                continue
            seen.add(key)
            rows.append(it)
            if len(rows) >= PER_SECTOR:
                break
        out[sid] = rows
    return out


def article_lines(rows):
    lines = []
    for i, it in enumerate(rows):
        kind = {'policy': '정책', 'company': '기업'}.get(it.get('topic'), '일반')
        country = COUNTRY.get(it.get('country'), '')
        summ = re.sub(r'\s+', ' ', (it.get('summary') or '')).strip()[:300]
        readable = 'news.google.com' not in (it.get('url') or '')
        lang = {'ja': '일본어 원문', 'zh': '중국어 원문'}.get(it.get('language'), '')
        if it.get('stateMedia'):
            lang += ('·' if lang else '') + '중국 관영매체'
        lines.append(f'[{i}]{" 📖" if readable else ""} [{kind}{"·" + country if country else ""}] ({it.get("source", "")}{"; " + lang if lang else ""}) {it["title"]}'
                     + (f'\n    요약: {summ}' if summ and summ != it['title'] else ''))
    return '\n'.join(lines)


def ask(prompt, timeout=900, model=None):
    from 코덱스실행 import run as codex_run
    model = model or os.environ.get('TM26_INDUSTRY_BRIEF_MODEL', 'claude-opus-5-5')
    r = codex_run(prompt + '\n\n도구는 쓰지 마십시오. 설명·코드블록 없이 JSON 하나만 출력하십시오.', role='analysis', model=model, timeout=timeout)
    if r.returncode == 75:
        raise SystemExit('Claude 사용량 한도 — 작성을 멈춥니다')
    if r.returncode:
        raise RuntimeError(f'작성 실패({r.returncode}): {(r.stderr or "")[-300:]}')
    text = (r.stdout or '').strip()
    return json.JSONDecoder().raw_decode(text[text.index('{'):])[0]


def fetch_body(it):
    """기사 본문을 읽는다. 읽지 못하면 None(유료·차단·구글 리다이렉트 등)."""
    import requests
    from bs4 import BeautifulSoup
    url = it.get('url') or ''
    try:
        r = requests.get(url, timeout=12, headers={'User-Agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/605 Safari/605'})
        if r.status_code != 200 or 'html' not in r.headers.get('content-type', ''):
            return None
        soup = BeautifulSoup(r.text, 'lxml')
        for t in soup(['script', 'style', 'nav', 'footer', 'aside', 'form', 'header']):
            t.decompose()
        body = ''
        for node in (soup.find('article'), soup):      # article 안이 비면 페이지 전체의 문단을 본다
            if node is None:
                continue
            paras = [re.sub(r'\s+', ' ', p.get_text(' ', strip=True)) for p in node.find_all('p')]
            body = '\n'.join(p for p in paras if len(p) > 40)
            if len(body) > 400:
                break
        return body[:7000] if len(body) > 400 else None
    except Exception:
        return None


def stage1(label, rows, now):
    prompt = f"""당신은 TM26 리서치 터미널 산업·기업 브리핑의 편집자입니다. 아래는 '{label}' 업종의 최근 {WINDOW_H}시간 수집 기사 목록입니다.
독자(투자자)에게 가장 중요한 주제를 3~4개 고르십시오. 같은 사건을 다룬 기사는 한 주제로 묶고, 각 주제에 근거가 될 기사 번호를 모두 적으십시오(최대 6개). 📖 표시는 본문을 직접 읽을 수 있는 기사입니다. 같은 사건이면 📖 기사를 반드시 함께 넣어 깊이 있는 근거를 확보하고, 📖 기사가 하나도 없는 주제는 근거가 얇으니 우선순위를 낮추십시오.
업종과 무관하거나 정책이 아닌 기사는 고르지 마십시오. 고르지 않은 작은 소식 중 전할 만한 것은 others에 번호로 적으십시오(최대 6개).
기사가 거의 없으면 주제를 1~2개만 고르십시오.
출력: {{"topics":[{{"title":"소제목(20자 안팎, 사건 중심)","articles":[번호,...]}}],"others":[번호,...]}}

{article_lines(rows)}
"""
    return ask(prompt, model=os.environ.get('TM26_LIGHT_MODEL') or None)


def stage2(label, rows, plan, bodies):
    blocks = []
    for ti, t in enumerate(plan['topics']):
        blocks.append(f'## 주제 {ti + 1}: {t["title"]}')
        for i in t['articles']:
            it = rows[i]
            body = bodies.get(i)
            blocks.append(f'[기사 {i}] {it["title"]} ({it.get("source", "")})\n' +
                          (f'본문:\n{body}' if body else f'본문 읽기 실패. 요약만 사용: {it.get("summary") or "(없음)"}'))
    others = '\n'.join(f'[기사 {i}] {rows[i]["title"]}' for i in plan.get('others', []) if 0 <= i < len(rows))
    prompt = f"""당신은 TM26 리서치 터미널 산업·기업 브리핑의 작성자입니다. '{label}' 업종 편을 아래 기사 본문을 근거로 깊이 있게 쓰십시오.

구성
- 주제마다 소제목과 2개 문단. 문단당 4~6문장. 길이 제한은 없으니 내용을 줄이지 마십시오.
- 주제 안의 순서: ① 무슨 일이 있었나 ② 배경과 경과 ③ 구체적 숫자와 관련 기업 ④ 산업과 한국 기업에 주는 의미 ⑤ 앞으로 볼 일정이나 변수. 문단 사이는 자연스럽게 이어지게 쓰십시오.
- 한 문장마다 다른 기사로 넘어가지 말고 한 주제를 끝까지 풀어 쓰십시오.
- 주제 뒤에 '그 밖에' 항목을 두어 아래 작은 소식을 2~4문장으로 짧게 묶으십시오(소식이 없으면 생략).
규칙
- 기사 본문(또는 요약)에 있는 사실만 쓰십시오. 숫자·인명·회사명·날짜는 원문 그대로. 본문에 없는 원인·전망·숫자를 지어내지 마십시오. 본문을 읽지 못한 기사는 요약 범위 안에서만 쓰고, 근거가 얇은 주제는 짧게 쓰십시오.
- 해석·의미 문장은 '~로 풀이된다', '~일 수 있다'처럼 사실 문장과 구분되게 쓰십시오. 기사가 밝힌 전망은 누구의 전망인지 쓰십시오(기관·인물 이름은 써도 되지만 언론사 이름은 쓰지 마십시오).
- 본문에 매체명·출처 표기를 넣지 마십시오. 링크도 넣지 마십시오. 외신은 한국어로 풀어 쓰십시오. 문체는 '~했다/~이다' 보도체.
- 모든 문장에 근거가 된 기사 번호(src)를 붙이십시오.
출력: {{"topics":[{{"title":"소제목","paragraphs":[[{{"t":"문장","src":[번호]}},...],...]}}],"others":{{"title":"그 밖에","paragraphs":[[{{"t":"문장","src":[번호]}}]]}}}}

{chr(10).join(blocks)}

### 그 밖에 후보
{others or '(없음)'}
"""
    return ask(prompt)


def stage3(label, doc, rows, bodies):
    used = sorted({n for t in doc['topics'] + ([doc['others']] if doc.get('others') else []) for pg in t['paragraphs'] for s in pg for n in s.get('src', [])})
    ev = '\n'.join(f'[기사 {i}] {rows[i]["title"]}\n' + (bodies.get(i) or f'(본문 없음, 요약: {rows[i].get("summary") or ""})') for i in used if 0 <= i < len(rows))
    prompt = f"""아래는 '{label}' 업종 브리핑 초안(JSON)과 근거 기사입니다. 초안의 모든 문장을 기사 본문과 대조해 검증하십시오.
- 숫자·인명·회사명·날짜·인용이 본문과 다르면 본문대로 고치십시오.
- 본문에 근거가 없는 문장(지어낸 원인·전망·숫자)은 삭제하십시오. 해석 문장은 사실처럼 단정하지 않았는지 보고 완화하십시오.
- 본문·요약에 이미 있는 사실을 줄이지는 마십시오. 매체명이 문장에 섞였으면 지우십시오.
- 같은 JSON 형식으로 수정본(doc)과, 고친 내용 목록(changes: 문자열 배열)을 출력하십시오: {{"doc":{{...}},"changes":["..."]}}

초안:
{json.dumps(doc, ensure_ascii=False)}

근거 기사:
{ev}
"""
    return ask(prompt, model=os.environ.get('TM26_LIGHT_MODEL') or None)


def do_sector(sid, label, rows, now, work):
    if not rows:
        return {'topics': [], 'others': None, 'empty': True}, {}
    plan = stage1(label, rows, now)
    plan['topics'] = [t for t in plan['topics'] if t.get('articles')][:4]
    need = sorted({i for t in plan['topics'] for i in t['articles'] if 0 <= i < len(rows)})
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(8) as ex:
        got = list(ex.map(lambda i: fetch_body(rows[i]), need))
    bodies = {i: b for i, b in zip(need, got) if b}
    print(f'{label}: 주제 {len(plan["topics"])}개, 본문 읽음 {len(bodies)}/{len(need)}', file=sys.stderr)
    doc = stage2(label, rows, plan, bodies)
    ver = stage3(label, doc, rows, bodies)
    (work / f'{sid}.json').write_text(json.dumps({'plan': plan, 'bodies_read': sorted(bodies), 'draft': doc, 'verified': ver,
                                                  'articles': [{'i': i, 'title': r['title'], 'url': r['url'], 'source': r.get('source')} for i, r in enumerate(rows)]},
                                                 ensure_ascii=False, indent=1), encoding='utf8')
    return ver.get('doc', doc), ver


def to_sections(docs):
    sections = []
    for sid, label in SECTORS:
        d = docs[sid]
        if d.get('empty') or not d.get('topics'):
            sections.append((label, [f'<p>최근 {WINDOW_H}시간 안에 이 업종에서 전할 새 기사가 없습니다.</p>']))
            continue
        for t in d['topics'] + ([d['others']] if d.get('others') and d['others'].get('paragraphs') else []):
            chunks = []
            for pg in t['paragraphs']:
                sents = [x['t'].strip() for x in pg if x.get('t')]
                for k in range(0, len(sents), 3):      # 읽기 편하도록 세 문장씩 끊어 문단을 나눈다
                    chunks.append(f'<p>{html.escape(" ".join(sents[k:k + 3]))}</p>')
            if chunks:
                sections.append((f'{label} · {t["title"]}', chunks))
    return sections


def token():
    for line in (ROOT / 'web/.env.local').read_text(encoding='utf8').splitlines():
        if line.startswith('TELEGRAM_BOT_TOKEN='):
            return line.split('=', 1)[1].strip().strip('"\'')
    raise SystemExit('TELEGRAM_BOT_TOKEN 이 web/.env.local 에 없습니다.')


def send(pages, caption):
    if CHAT in BLOCKED_CHATS or CHAT != '여기에_방번호_입력':
        raise SystemExit('받는 곳이 작전실이 아닙니다. 발송하지 않습니다.')
    tok = token()
    for start in range(0, len(pages), 10):
        group = pages[start:start + 10]
        boundary = uuid.uuid4().hex
        media = [{'type': 'photo', 'media': f'attach://p{i}'} for i in range(len(group))]
        if start == 0:
            media[0]['caption'] = caption
        body = b''
        def field(name, value):
            return (f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n').encode()
        body += field('chat_id', CHAT) + field('media', json.dumps(media, ensure_ascii=False))
        for i, path in enumerate(group):
            body += (f'--{boundary}\r\nContent-Disposition: form-data; name="p{i}"; filename="{Path(path).name}"\r\n'
                     'Content-Type: image/png\r\n\r\n').encode() + Path(path).read_bytes() + b'\r\n'
        body += f'--{boundary}--\r\n'.encode()
        req = Request(f'https://api.telegram.org/bot{tok}/sendMediaGroup', data=body,
                      headers={'Content-Type': f'multipart/form-data; boundary={boundary}'})
        with urlopen(req, timeout=120) as r:
            if not json.load(r).get('ok'):
                raise SystemExit('텔레그램 발송 실패')
        time.sleep(1)


def cards_to_pdf(pages, dest):
    """2026-12-23 준성님: 카드 디자인은 그대로 두고 글자를 선택·검색할 수 있는 PDF 한 파일로 묶는다.
    카드마다 저장된 HTML(NN.html)을 같은 크기(1080x1350)로 PDF 로 인쇄해 pdfunite 로 잇는다.
    어느 단계든 실패하면 예전 방식(카드 그림을 이어 붙인 PDF)으로 만든다. 예전 파일은 .bak_20261223 에 있다."""
    try:
        return _html_cards_to_pdf(pages, dest)
    except Exception as error:
        print(f'글자 PDF 실패, 그림 PDF 로 대체: {type(error).__name__}: {error}', file=sys.stderr)
        return _image_cards_to_pdf(pages, dest)


def _html_cards_to_pdf(pages, dest):
    import subprocess, tempfile
    from playwright.sync_api import sync_playwright
    htmls = [Path(p).with_suffix('.html') for p in pages]
    if not htmls or not all(h.exists() for h in htmls):
        raise RuntimeError('카드 HTML 이 없습니다')
    tmp = Path(tempfile.mkdtemp(prefix='ind-pdf-'))
    parts = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        pg = browser.new_page(viewport={'width': 1080, 'height': 1350})
        for h in htmls:
            pg.goto(h.as_uri(), wait_until='load')
            pg.evaluate('document.fonts.ready')
            pg.add_style_tag(content='@page{size:1080px 1350px;margin:0}html,body{margin:0}')
            out = tmp / f'{h.stem}.pdf'
            pg.pdf(path=str(out), width='1080px', height='1350px', print_background=True,
                   margin={'top': '0', 'right': '0', 'bottom': '0', 'left': '0'})
            parts.append(str(out))
        browser.close()
    subprocess.run(['/opt/homebrew/bin/pdfunite', *parts, str(dest)], check=True, timeout=120)
    info = subprocess.run(['/opt/homebrew/bin/pdfinfo', str(dest)], capture_output=True, text=True).stdout
    m = re.search(r'Pages:\s+(\d+)', info)
    if not m or int(m.group(1)) != len(pages):
        raise RuntimeError(f'쪽수가 다릅니다({m.group(1) if m else "?"} / {len(pages)})')
    return dest


def _image_cards_to_pdf(pages, dest):
    from PIL import Image
    imgs = [Image.open(p).convert('RGB') for p in pages]
    imgs[0].save(dest, 'PDF', save_all=True, append_images=imgs[1:], resolution=150.0, quality=95)
    return dest


def send_document(path, caption):
    """카드 전체를 PDF 한 파일로 작전실에 한 번에 보낸다(텔레그램 앨범은 한 번에 10장까지라 여러 번으로 나뉘기 때문)."""
    if CHAT in BLOCKED_CHATS or CHAT != '여기에_방번호_입력':
        raise SystemExit('받는 곳이 작전실이 아닙니다. 발송하지 않습니다.')
    tok = token()
    boundary = uuid.uuid4().hex
    def field(name, value):
        return (f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n').encode()
    body = field('chat_id', CHAT) + field('caption', caption)
    body += (f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{Path(path).name}"\r\n'
             'Content-Type: application/pdf\r\n\r\n').encode() + Path(path).read_bytes() + b'\r\n' + f'--{boundary}--\r\n'.encode()
    req = Request(f'https://api.telegram.org/bot{tok}/sendDocument', data=body,
                  headers={'Content-Type': f'multipart/form-data; boundary={boundary}'})
    with urlopen(req, timeout=300) as r:
        if not json.load(r).get('ok'):
            raise SystemExit('텔레그램 발송 실패')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--send', action='store_true', help='작전실로 발송(기본은 카드만 만든다)')
    ap.add_argument('--force', action='store_true', help='밤 00~07시(KST)에도 발송')
    ap.add_argument('--rerender', help='저장된 업종별 JSON 폴더로 카드만 다시 만든다(글은 새로 쓰지 않음)')
    ap.add_argument('--album', action='store_true', help='PDF 대신 예전처럼 카드 앨범(10장씩)으로 발송')
    ap.add_argument('--at', help='HH:MM(KST) — 카드를 먼저 만들어 두고 이 시각까지 기다렸다가 발송')
    a = ap.parse_args()
    now = datetime.now(timezone.utc)
    if a.rerender:
        src = Path(a.rerender)
        docs = {}
        for sid, _ in SECTORS:
            j = json.loads((src / f'{sid}.json').read_text(encoding='utf8'))
            docs[sid] = (j.get('verified') or {}).get('doc') or j['draft']
        out = ROOT / 'data/industry-news/cards' / f'{now.astimezone(KST):%Y%m%d-%H%M}'
        out.mkdir(parents=True, exist_ok=True)
    else:
        picked = pick(load(), now)
        print({label: len(picked[sid]) for sid, label in SECTORS}, file=sys.stderr)
        out = ROOT / 'data/industry-news/cards' / f'{now.astimezone(KST):%Y%m%d-%H%M}'
        out.mkdir(parents=True, exist_ok=True)
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(7) as ex:
            res = list(ex.map(lambda sl: do_sector(sl[0], sl[1], picked[sl[0]], now, out), SECTORS))
        docs = {sid: r[0] for (sid, _), r in zip(SECTORS, res)}
    sections = to_sections(docs)
    from 터미널카드 import 절카드
    day = f'{now.astimezone(KST):%Y.%m.%d %H:%M}'
    pages = 절카드('리서치 · 산업·기업', day, '산업·기업 브리핑', sections, 0, slot='industry', 고정글자=27, output=out)
    print(f'카드 {len(pages)}장 · {out}')
    if a.send:
        if a.at:
            h, mi = map(int, a.at.split(':'))
            target = datetime.now(KST).replace(hour=h, minute=mi, second=0, microsecond=0)
            wait = (target - datetime.now(KST)).total_seconds()
            if 0 < wait < 3 * 3600:
                time.sleep(wait)
        now = datetime.now(timezone.utc)
        if now.astimezone(KST).hour < 7 and not a.force:
            raise SystemExit('밤 00~07시(KST)에는 보내지 않습니다.')
        cap = f'🏭 {now.astimezone(KST):%-m월 %-d일} 산업·기업 브리핑\nTM26 로컬 리서치 · {len(pages)}쪽을 PDF 한 파일로 묶었습니다(글자 선택·검색 가능)'
        if a.album:
            send(pages, cap)
        else:
            send_document(cards_to_pdf(pages, out / f'산업기업브리핑_{now.astimezone(KST):%Y%m%d}.pdf'), cap)
        print('작전실로 발송 완료')


if __name__ == '__main__':
    main()
