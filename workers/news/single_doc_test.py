#!/usr/bin/env python3
"""시황 브리핑 + 뉴스북 + 산업·기업 브리핑을 카드뉴스가 아닌 '하나의 문서'(PDF)로 만들어 보는 시험.
기존 카드 폴더의 글을 그대로 모아 한 문서로 조판한다. 기본은 파일만 만들고, --send 는 작전실에만 보낸다."""
import argparse, glob, html, json, re, sys
from datetime import datetime
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import industry_brief_doc as m

HOME = Path.home() / '기업분석리포트/캐시/글카드뉴스'
ROOT = m.ROOT


def card_blocks(folder):
    out = []
    for f in sorted(glob.glob(str(Path(folder) / '[0-9][0-9].html'))):
        h = Path(f).read_text(encoding='utf8')
        i = h.find('<div class="flow">')
        j = h.find('</div></div>', i)
        out.append(h[i + len('<div class="flow">'):j])
    return ''.join(out)


def industry_blocks(src):
    docs = {}
    for sid, _ in m.SECTORS:
        j = json.loads((Path(src) / f'{sid}.json').read_text(encoding='utf8'))
        docs[sid] = (j.get('verified') or {}).get('doc') or j['draft']
    out = []
    for heading, chunks in m.to_sections(docs):
        out.append(f'<section class="block"><h2>{html.escape(heading)}</h2>{"".join(chunks)}</section>')
    return ''.join(out)


CSS = """
@page{size:A4;margin:16mm 15mm 18mm}
*{box-sizing:border-box}
body{margin:0;background:#0a0a0a;color:#f2f2f2;font-family:"Apple SD Gothic Neo","Noto Sans KR",sans-serif;font-size:11.2pt;line-height:1.85;word-break:keep-all}
.top{display:flex;align-items:baseline;gap:14px;border-bottom:1px solid #333;padding-bottom:10px;margin-bottom:22px}
.logo{font-size:26pt;font-weight:900;letter-spacing:-1.5px}.logo b{color:#eda12c}.sub{color:#bbb;letter-spacing:1.5px;font-size:9pt}.date{margin-left:auto;color:#ccc;font-size:10pt}
h1{font-size:23pt;margin:6px 0 4px}.lead{color:#ccc;margin:0 0 18px}
.toc{border:1px solid #333;background:#101010;padding:12px 18px;margin:0 0 26px}.toc b{color:#ffc65c}.toc div{margin:2px 0}
.part{break-before:page}.part:first-of-type{break-before:auto}
.part>h1.ph{font-size:20pt;color:#ffc65c;border-left:5px solid #ffb02e;padding-left:14px;margin:0 0 4px}.eyebrow{color:#eda12c;letter-spacing:1.5px;font-size:9pt;margin:0 0 16px 19px}
.block{break-inside:auto;margin:0 0 14px}.block h2{font-size:13pt;color:#ffc65c;border-left:4px solid #ffb02e;padding-left:11px;margin:18px 0 8px;break-after:avoid}
.block p{margin:0 0 9px;color:#fff}.block b{color:#fff}.bullet{padding-left:16px;position:relative}.bullet:before{content:'·';position:absolute;left:3px;color:#ffb02e}.note{color:#aaa;font-size:.9em}
"""


def build(parts, day):
    toc = ''.join(f'<div><b>{i}.</b> {html.escape(t)}</div>' for i, (t, _, _) in enumerate(parts, 1))
    body = ''.join(f'<section class="part"><h1 class="ph">{html.escape(t)}</h1><p class="eyebrow">{html.escape(e)}</p>{b}</section>' for t, e, b in parts)
    return f"""<!doctype html><html lang="ko"><meta charset="utf-8"><style>{CSS}</style><body>
<div class="top"><span class="logo">TM<b>26</b></span><span class="sub">RESEARCH TERMINAL</span><span class="date">{day}</span></div>
<h1>오늘의 브리핑 문서</h1><p class="lead">시황 브리핑 · 뉴스북 · 산업·기업 브리핑을 카드 나눔 없이 한 편으로 이어 읽는 시험본입니다.</p>
<div class="toc">{toc}</div>{body}</body></html>"""


def render(htmlpath, pdfpath):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page()
        pg.goto(Path(htmlpath).as_uri(), wait_until='load'); pg.evaluate('document.fonts.ready')
        pg.pdf(path=str(pdfpath), format='A4', print_background=True, display_header_footer=True,
               header_template='<span></span>',
               footer_template='<div style="width:100%;font-size:8px;color:#999;padding:0 15mm;display:flex;justify-content:space-between;background:#0a0a0a"><span>TM26 RESEARCH TERMINAL · 브리핑 문서</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
               margin={'top': '16mm', 'bottom': '18mm', 'left': '15mm', 'right': '15mm'})
        b.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--market', required=True, help='시황 브리핑 카드 폴더(예: 12시 장중)')
    ap.add_argument('--market2', help='추가 시황 브리핑 카드 폴더(예: 아침)')
    ap.add_argument('--newsbook', required=True)
    ap.add_argument('--industry', required=True, help='산업·기업 브리핑 업종별 JSON 폴더')
    ap.add_argument('--out', required=True)
    ap.add_argument('--send', action='store_true')
    a = ap.parse_args()
    parts = []
    if a.market2:
        parts.append(('장전 브리핑', 'AM · PRE-MARKET', card_blocks(a.market2)))
    parts.append(('장중 브리핑', 'MID · INTRADAY', card_blocks(a.market)))
    parts.append(('뉴스북', 'NEWSBOOK · DAILY DIGEST', card_blocks(a.newsbook)))
    parts.append(('산업·기업 브리핑', 'INDUSTRY · COMPANY DIGEST', industry_blocks(a.industry)))
    out = Path(a.out).resolve(); out.mkdir(parents=True, exist_ok=True)
    day = datetime.now().strftime('%Y.%m.%d %H:%M')
    (out / 'doc.html').write_text(build(parts, day), encoding='utf8')
    pdf = out / 'TM26_브리핑문서_시험.pdf'
    render(out / 'doc.html', pdf)
    print(pdf)
    if a.send:
        m.send_document(pdf, '🧪 시험본 · 시황·뉴스북·산업기업 브리핑을 카드 대신 한 문서로 묶어 봤어요')
        print('작전실로 발송 완료')


if __name__ == '__main__':
    main()
