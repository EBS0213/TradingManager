#!/usr/bin/env python3
"""자리 비움 때 외신(영·일·중) 제목·요약을 로컬 젬마(gemma4:12b)로 미리 번역해 translations.json 에 쌓는다 (2026-12-22 준성님 승인).

뉴스 탭 '번역' 버튼은 같은 파일을 읽으므로, 미리 번역된 기사는 눌렀을 때 기다림 없이 바로 바뀐다.
지키는 규칙(젬마 메모리 지킴이 gemma_guard 와 같은 기준)
- 준성님이 사용 중이면 시작하지 않고 중간에도 멈춘다: 바탕화면 젬마 스위치 'active', 또는 키보드·마우스 입력이 10분 안.
- 학습·평가(training.lock)·학습용 MLX 프로세스가 있으면 하지 않는다(젬마는 항상 하나).
- 쓸 수 있는 메모리가 0.5GB 미만이면 멈춘다. Ollama 는 켜져 있을 때만 쓰고 직접 켜지 않는다.
- 끝나면(또는 멈출 때) 젬마를 내린다(keep_alive 0).
- Claude·유료 서비스는 쓰지 않는다. 한 번에 최대 MAX_ITEMS 건.
"""
import json, os, re, subprocess, sys, time
from pathlib import Path
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parent))
import industry_brief as brief
from local_ai import has_model, installed, model_name, ollama_url

ROOT = brief.ROOT
SNAP = ROOT / 'data/industry-news/snapshot.json'
CACHE = ROOT / 'data/industry-news/translations.json'
LOG = ROOT / 'logs/pretranslate.log'
GEMMA = Path.home() / 'Projects/gemma-code-local'
OVERRIDE = GEMMA / 'agent_hub/state/idle_override.json'
TRAINING_LOCK = GEMMA / 'training.lock'
MAX_ITEMS = int(os.environ.get('PRETRANSLATE_MAX', '400'))
USER_IDLE_SEC = 600
FLOOR_MB = 500
MAX_CACHE = 5000


def log(msg):
    LOG.parent.mkdir(exist_ok=True)
    with LOG.open('a', encoding='utf8') as f:
        f.write(time.strftime('%Y-%m-%d %H:%M:%S ') + msg + '\n')


def hid_idle():
    out = subprocess.run(['/usr/sbin/ioreg', '-c', 'IOHIDSystem', '-d', '4'], capture_output=True, text=True, timeout=5).stdout
    m = re.search(r'"HIDIdleTime" = (\d+)', out)
    return int(m.group(1)) / 1e9 if m else 0.0


def user_away():
    if os.environ.get('PRETRANSLATE_FORCE') == '1':  # 시험용: 사용 중 검사만 건너뜀
        return True
    try:
        mode = json.loads(OVERRIDE.read_text()).get('mode')
    except (OSError, ValueError):
        mode = None
    if mode == 'active':
        return False
    if mode == 'away':
        return True
    return hid_idle() >= USER_IDLE_SEC


def available_mb():
    out = subprocess.run(['/usr/bin/vm_stat'], capture_output=True, text=True).stdout
    page = int(re.search(r'page size of (\d+)', out).group(1))
    got = {k: int(v) for k, v in re.findall(r'Pages (free|inactive|purgeable):\s+(\d+)', out)}
    return sum(got.values()) * page / 1048576


def training_locked():
    # training.lock 은 파일이 있다고 학습 중이 아니다: 학습 프로세스가 flock 을 쥐고 있을 때만 사용 중.
    import fcntl
    if not TRAINING_LOCK.exists():
        return False
    with TRAINING_LOCK.open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return True
    return False


GUARD_LOG = GEMMA / 'agent_hub/state/gemma-guard.jsonl'


def guard_emergency(window_sec=900):
    # 메모리 지킴이가 비상으로 젬마를 내렸다면 배경 번역은 쉰다(내렸다 올렸다 하며 스왑을 늘리지 않게).
    try:
        last = GUARD_LOG.read_text(encoding='utf8').strip().splitlines()[-30:]
    except OSError:
        return False
    for line in reversed(last):
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if '내림' in row.get('action', '') and str(row.get('why', '')).startswith('비상'):
            return time.time() - time.mktime(time.strptime(row['time'], '%Y-%m-%d %H:%M:%S')) < window_sec
    return False


def busy_reason():
    # 학습 회차가 부른 번역은 학습이 쥔 잠금을 자기 것으로 보고 막지 않는다. 다른 실행은 그대로 확인한다.
    if os.environ.get('PRETRANSLATE_CALLER') != 'training' and training_locked():
        return '학습·평가 중(training.lock)'
    pattern = 'mlx_lm' if os.environ.get('PRETRANSLATE_CALLER') == 'training' else 'mlx_lm|training/cycle.py'  # 학습 회차가 자기 번역을 부를 땐 자기 자신을 막지 않음
    if subprocess.run(['/usr/bin/pgrep', '-f', pattern], capture_output=True).returncode == 0:
        return '학습용 프로세스 실행 중'
    if not user_away():
        return '준성님 사용 중'
    if guard_emergency():
        return '메모리 지킴이가 비상으로 젬마를 내림'
    if available_mb() < FLOOR_MB:
        return '메모리 부족'
    return None


def unload():
    try:
        req = Request(ollama_url() + '/api/generate', data=json.dumps({'model': model_name(), 'keep_alive': 0}).encode(), headers={'content-type': 'application/json'})
        urlopen(req, timeout=15).read()
    except Exception:
        pass


def load_cache():
    return json.loads(CACHE.read_text(encoding='utf8')) if CACHE.exists() else {}


def save(new):
    cache = load_cache()  # 뉴스 탭 번역이 그 사이 쓴 것과 합친다
    cache.update(new)
    if len(cache) > MAX_CACHE:
        cache = dict(list(cache.items())[-MAX_CACHE:])
    tmp = CACHE.with_suffix('.tmp')
    tmp.write_text(json.dumps(cache, ensure_ascii=False), encoding='utf8')
    tmp.replace(CACHE)


def main():
    reason = busy_reason()
    if reason:
        print('건너뜀:', reason)
        return
    names = installed(timeout=2)
    if names is None:
        print('건너뜀: Ollama 꺼져 있음(직접 켜지 않음)')
        return
    if not has_model(names, model_name()):
        print('건너뜀: 모델 없음', model_name())
        return
    items = json.loads(SNAP.read_text(encoding='utf8')).get('items', [])
    items = sorted(items, key=lambda i: i.get('publishedAt') or '', reverse=True)[:1500]
    cache = load_cache()
    titles, sums = [], []
    for it in items:
        t = (it.get('title') or '').strip()
        s = (it.get('summary') or '').strip()[:300]
        if t and brief.is_english(t) and t not in cache and t not in titles:
            titles.append(t)
        if s and brief.is_english(s) and s != t and 'S:' + s not in cache and s not in sums:
            sums.append(s)
        if len(titles) >= MAX_ITEMS:
            break
    log(f'시작: 제목 {len(titles)}건 · 요약 {len(sums)}건 대기')
    done_t = done_s = 0
    started = time.time()
    try:
        for kind, todo, size in (('t', titles, 10), ('s', sums[:MAX_ITEMS], 6)):
            for i in range(0, len(todo), size):
                reason = busy_reason()
                if reason:
                    log('멈춤: ' + reason)
                    raise StopIteration
                got = brief.translate(todo[i:i + size])
                if not got:
                    log('번역 실패 묶음 건너뜀')
                    continue
                if kind == 't':
                    save(got)
                    done_t += len(got)
                else:
                    save({'S:' + k: v for k, v in got.items()})
                    done_s += len(got)
    except StopIteration:
        pass
    finally:
        unload()
        log(f'끝: 제목 {done_t}건 · 요약 {done_s}건 · {time.time() - started:.0f}초, 젬마 내림')


if __name__ == '__main__':
    main()
