# -*- coding: utf-8 -*-
"""
미국 종목의 SIC 업종코드 — SEC 회사 정보에서 받습니다.

왜 따로 받나
  종목 상세(us_details)를 Yahoo 에서 받게 되면서 업종코드가 빠졌습니다.
  Yahoo 에는 SIC 가 없어서 거의 모든 종목이 '기타' 로 나왔습니다.
  SEC 는 상장사마다 SIC 를 매겨 두고 공개하므로 거기서 받아 채웁니다.

  업종코드는 거의 안 바뀝니다. 한 번 받아 두고, 새로 상장한 종목만 더 받습니다.
  티커 → 회사번호(CIK) 표는 tools/fetch_sec.py 가 매일 받아 적어 둔 것을 씁니다.
"""
from __future__ import annotations
import datetime as dt
import gzip
import json
import os
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from . import config
from .us_data import log

SIC = os.path.join(config.DATA_DIR, 'us_sic.parquet')
CIKS = os.path.join(config.DATA_DIR, 'us_cik.json')
URL = 'https://data.sec.gov/submissions/CIK{:010d}.json'
UA = {'User-Agent': 'python-client/1.0', 'Accept-Encoding': 'gzip'}
# SEC 권고는 초당 10건 이하 — 네 갈래가 각자 0.45초씩 쉬므로 초당 9건을 넘지 않습니다
WORKERS = 4
SLEEP = 0.45
CHUNK = 400                  # 이만큼 받을 때마다 저장합니다
TTL_DAYS = 180               # 받은 업종코드를 다시 확인하는 주기
RETRY_DAYS = 7               # 코드가 비어 있던 회사를 다시 물어보는 주기
COLS = ['code', 'cik', 'sic', 'got']


def load() -> pd.DataFrame:
    try:
        return pd.read_parquet(SIC)[COLS]
    except Exception:
        return pd.DataFrame(columns=COLS)


def save_ciks(m: dict) -> None:
    """티커 → CIK 표를 적어 둡니다 (fetch_sec 이 부릅니다)."""
    tmp = CIKS + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(m, f)
    os.replace(tmp, CIKS)


def _ciks() -> dict:
    try:
        with open(CIKS, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def _fetch(cik: int) -> str | None:
    """회사의 SIC 코드. 회사는 있는데 코드가 비어 있으면 None."""
    req = urllib.request.Request(URL.format(cik), headers=UA)
    with urllib.request.urlopen(req, timeout=20) as r:
        raw = r.read()
        if r.headers.get('Content-Encoding') == 'gzip':
            raw = gzip.decompress(raw)
    return str(json.loads(raw).get('sic') or '').strip() or None


def _try(cik: int) -> tuple:
    """(받았나, 코드). 없는 회사(404)는 '받았는데 비어 있음' 으로 봅니다."""
    try:
        return True, _fetch(cik)
    except urllib.error.HTTPError as e:
        return e.code == 404, None
    except Exception:
        return False, None
    finally:
        time.sleep(SLEEP)


def _save(known: dict) -> None:
    tmp = SIC + '.tmp'
    pd.DataFrame(list(known.values()), columns=COLS).to_parquet(tmp, index=False)
    os.replace(tmp, SIC)


def update(codes) -> pd.DataFrame:
    """codes 중 아직 업종코드가 없는 종목만 받습니다. 실패해도 멈추지 않습니다."""
    known = {r['code']: r for r in load().to_dict('records')}
    ciks = _ciks()
    today = dt.date.today()

    def due(c):
        r = known.get(c)
        if r is None:
            return True
        days = TTL_DAYS if r['sic'] else RETRY_DAYS
        return str(r['got']) < (today - dt.timedelta(days=days)).isoformat()

    # SEC 는 'BRK-B', 우리는 'BRK.B' 로 적습니다
    todo = [(c, ciks.get(c) or ciks.get(c.replace('.', '-'))) for c in codes if due(c)]
    nocik = sum(1 for _, k in todo if not k)
    todo = [(c, int(k)) for c, k in todo if k]
    if nocik:
        log(f'업종코드 — SEC 회사번호를 모르는 종목 {nocik:,}개는 건너뜁니다')
    if not todo:
        return load()

    log(f'업종코드 {len(todo):,}종목을 SEC 에서 받습니다')
    by_cik = {}                  # 한 회사가 티커를 여럿 쓰면 한 번만 묻습니다
    for code, cik in todo:
        by_cik.setdefault(cik, []).append(code)
    ids = list(by_cik)
    with ThreadPoolExecutor(WORKERS) as pool:
        for i in range(0, len(ids), CHUNK):
            part = ids[i:i + CHUNK]
            fails = 0
            for cik, (ok, sic) in zip(part, pool.map(_try, part)):
                if not ok:
                    fails += 1       # 못 받은 회사는 적지 않습니다 — 다음에 다시 묻습니다
                    continue
                for code in by_cik[cik]:
                    # 다시 물었더니 비어 있으면 알고 있던 코드를 지우지 않습니다
                    old = known.get(code) or {}
                    known[code] = {'code': code, 'cik': cik, 'sic': sic or old.get('sic'),
                                   'got': today.isoformat()}
            _save(known)
            log(f'   ... 회사 {min(i + CHUNK, len(ids)):,}/{len(ids):,}'
                + (f' (실패 {fails})' if fails else ''))
            if fails > len(part) / 2:
                log('   · SEC 응답이 계속 실패해 멈춥니다 — 다음 실행 때 이어서 받습니다')
                break
    out = load()
    log(f'업종코드 확보 {int(out["sic"].notna().sum()):,}종목')
    return out


def attach(det: pd.DataFrame, codes) -> pd.DataFrame:
    """종목 상세에 SIC 를 붙입니다. 상세가 없는 종목도 업종은 보이게 줄을 만듭니다."""
    sic = load()
    d = pd.DataFrame({'code': sorted(set(codes) | set(det['code']))})
    d = d.merge(det, on='code', how='left')
    got = d['code'].map(dict(zip(sic['code'], sic['sic'])))
    d['sic'] = got.where(got.notna(), d['sic'])
    return d
