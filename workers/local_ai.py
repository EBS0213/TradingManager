"""번역과 챗봇이 함께 쓰는 로컬 모델 설정. 웹의 web/lib/local-ai.mjs 와 같은 파일과 순서를 씁니다.

순서: 환경 변수 TM26_CHAT_MODEL → 설정 화면에서 고른 모델(data/local-ai.json) → gemma4:12b
"""
import json
import os
import re
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
SAVED = ROOT / 'data/local-ai.json'
DEFAULT_MODEL = 'gemma4:12b'
NAME = re.compile(r'[A-Za-z0-9][\w.:/-]{0,119}')


def ollama_url():
    """시험용 주소는 이 컴퓨터(127.0.0.1)만 받습니다."""
    value = os.environ.get('TM26_OLLAMA_URL', '')
    return value if re.fullmatch(r'http://127\.0\.0\.1:\d{2,5}', value) else 'http://127.0.0.1:11434'


def _valid(value):
    return value if isinstance(value, str) and NAME.fullmatch(value) else None


def _env_file_model():
    # 예약 작업은 web/.env.local 을 환경 변수로 받지 않으므로 이 한 줄만 직접 찾습니다.
    try:
        for line in (ROOT / 'web/.env.local').read_text(encoding='utf-8').splitlines():
            key, _, value = line.partition('=')
            if key.strip() == 'TM26_CHAT_MODEL':
                return value.strip().strip('"\'')
    except OSError:
        pass
    return None


def model_name():
    """실행 중에 설정이 바뀔 수 있으므로 쓸 때마다 읽습니다."""
    chosen = _valid(os.environ.get('TM26_CHAT_MODEL')) or _valid(_env_file_model())
    if chosen:
        return chosen
    try:
        return _valid(json.loads(SAVED.read_text(encoding='utf-8')).get('model')) or DEFAULT_MODEL
    except (OSError, ValueError, AttributeError):
        return DEFAULT_MODEL


def installed(timeout=3):
    """설치된 모델 이름. Ollama 가 꺼져 있으면 None."""
    try:
        with urlopen(ollama_url() + '/api/tags', timeout=timeout) as response:
            return {row['name'] for row in json.load(response).get('models') or []}
    except Exception:
        return None


def has_model(names, model):
    return model in names or (':' not in model and model + ':latest' in names)
