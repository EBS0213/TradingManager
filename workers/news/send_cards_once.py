#!/usr/bin/env python3
"""만들어 둔 산업·기업 브리핑 카드 폴더를 작전실로 딱 한 번 보낸다(.sent 표시로 중복 방지)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import industry_brief_doc as m
d = Path(sys.argv[1]); mark = d / '.sent'
if mark.exists():
    raise SystemExit('이미 보냄: ' + mark.read_text())
if m.CHAT != '여기에_방번호_입력':
    raise SystemExit('받는 곳 불일치')
pages = sorted(str(p) for p in d.glob('[0-9][0-9].png'))
mark.write_text('sending')
try:
    m.send(pages, '🏭 12월 22일 산업·기업 브리핑\nTM26 로컬 리서치')
except BaseException:
    mark.unlink(missing_ok=True); raise
from datetime import datetime
mark.write_text(datetime.now().isoformat())
print('작전실로 발송 완료', len(pages))
