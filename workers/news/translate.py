#!/usr/bin/env python3
"""뉴스 탭 '한/영' 버튼용 제목 번역기 (2026-12-22).

stdin: {"rows":[{"url":..,"title":..,"summary":..}]}  →  stdout: {"status":"ok|off|no-model|fail","translations":{url:한글제목},"summaries":{url:한글요약}}
영어·일본어·중국어 기사를 모두 옮긴다(한글이 거의 없으면 외국어로 본다).
- 번역은 data/industry-news/translations.json 에 쌓아 두고 같은 기사는 다시 번역하지 않는다.
- Ollama 가 꺼져 있으면 켜지 않고 status=off 로 돌려준다(켜고 끄는 일은 사람이 정한다).
"""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import translation
from local_ai import has_model, installed, model_name

CACHE = translation.ROOT / 'data/industry-news/translations.json'
MAX_CACHE = 5000


def main():
    data = json.load(sys.stdin)
    titles_only = bool(data.get('titles_only'))
    rows = data.get('rows', [])[:40]
    cache = json.loads(CACHE.read_text(encoding='utf8')) if CACHE.exists() else {}
    out = {r['url']: cache[r['title']] for r in rows if r.get('title') in cache}
    for r in rows:
        r['summary'] = (r.get('summary') or '').strip()[:300]
    sums = {r['url']: cache['S:' + r['summary']] for r in rows if r['summary'] and 'S:' + r['summary'] in cache}
    todo = sorted({r['title'] for r in rows if r.get('title') and r['title'] not in cache and translation.is_foreign(r['title'])})
    todo_s = [] if titles_only else sorted({r['summary'] for r in rows if r['summary'] and 'S:' + r['summary'] not in cache and translation.is_foreign(r['summary']) and r['summary'] != r['title']})
    status = 'ok'
    if todo or todo_s:
        names = installed(timeout=2)
        if names is None:
            status = 'off'
        elif not has_model(names, model_name()):
            status = 'no-model'
        else:
            got = {}
            for i in range(0, len(todo), 20):
                got.update(translation.translate(todo[i:i + 20]))
            for i in range(0, len(todo_s), 10):
                for k, v in translation.translate(todo_s[i:i + 10]).items():
                    cache['S:' + k] = v
            sums.update({r['url']: cache['S:' + r['summary']] for r in rows if r['summary'] and 'S:' + r['summary'] in cache})
            if got or sums:
                cache.update(got)
                if len(cache) > MAX_CACHE:
                    cache = dict(list(cache.items())[-MAX_CACHE:])
                CACHE.write_text(json.dumps(cache, ensure_ascii=False), encoding='utf8')
                out.update({r['url']: got[r['title']] for r in rows if r.get('title') in got})
            if not got and not sums and todo:
                status = 'fail'
    print(json.dumps({'status': status, 'translations': out, 'summaries': sums}, ensure_ascii=False))


if __name__ == '__main__':
    main()
