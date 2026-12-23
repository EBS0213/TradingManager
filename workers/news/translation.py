"""외신 제목과 요약을 이 컴퓨터의 Ollama 로 번역합니다. translate.py 와 pretranslate.py 가 함께 씁니다.

Ollama 를 켜거나 끄지 않습니다. 꺼져 있으면 번역하지 않습니다.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'workers/chat'), str(ROOT / 'workers')]
from local_ai import installed, model_name

PROMPT = ('다음 영어·일본어·중국어 뉴스 제목(또는 요약)을 자연스러운 한국어로 번역하세요. 숫자는 그대로 두고, 회사명·인명·지명은 한국에서 쓰는 표기로 옮기되 확실하지 않으면 원문 그대로 두세요. 설명을 덧붙이지 마세요. 용어: リフレ派=리플레이션파(금융완화 지지파), 日銀=일본은행, 経産省=경제산업성, 工信部=공업정보화부, 人民银行=중국인민은행, 国务院=국무원, 发改委=국가발전개혁위원회, 比亚迪=BYD, 华为=화웨이, 宁德时代=CATL, 中芯国际=SMIC, 英伟达=엔비디아, 特斯拉=테슬라, 黄仁勋=젠슨 황(일본어에서는 ジェンスン・ファン 또는 엔비디아 CEO 문맥의 「ファン」만 「황」으로 옮기고, 그 밖의 ファン은 문맥대로 팬·냉각 팬·펀드(ファンド)로 옮길 것), 閣議=각의, 円安=엔저, 円高=엔고, 财政经济部=재정경제부(한국 부처 이름은 현재 공식 명칭인 재정경제부로), 半年度=반기(상반기가 아님), IT之家=IT즈자, Nvidia·NVIDIA=엔비디아, Orange County=오렌지카운티, Nikkei=닛케이. '
          '입력과 같은 길이의 JSON 문자열 배열만 출력하세요.\n')


def is_foreign(text):
    return len(re.findall(r'[가-힣]', text)) < 2


def translate(titles):
    """외국어 → 한글. 실패하면 {} 를 돌려주고 화면은 원문을 그대로 보여줍니다."""
    if not titles:
        return {}
    try:
        if installed(timeout=2) is None:
            raise RuntimeError('Ollama 가 꺼져 있습니다')
        from app import ollama
        prompt = PROMPT + json.dumps(titles, ensure_ascii=False)
        res = ollama('chat', {'model': model_name(), 'messages': [{'role': 'user', 'content': prompt}], 'think': False,
                              'stream': False, 'keep_alive': -1, 'options': {'num_ctx': 8192, 'num_predict': 2500, 'temperature': 0}})
        text = res.get('message', {}).get('content', '')
        arr, _ = json.JSONDecoder().raw_decode(text[text.index('['):])  # 뒤에 붙은 설명 글은 버린다
        if len(arr) == len(titles) and all(isinstance(x, str) and x.strip() for x in arr):
            return dict(zip(titles, [x.strip() for x in arr]))
    except Exception as e:
        print('번역 실패:', str(e)[:200], file=sys.stderr)
    return {}
