import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "desktop"))
from local_config import base_url
"""Public chat dependencies only; no local research server."""

import json, math, subprocess, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from local_ai import ollama_url

from datetime import date

from urllib.request import Request, urlopen

BASE=base_url()

def ollama(route, payload):
    if route=='chat':
        runtime=Path.home()/'Projects/gemma-code-local/training/runtime.py'
        if runtime.exists():
            sys.path.insert(0,str(runtime.parents[1]))
            from training.runtime import chat as generate
            return generate(payload,timeout=600)
    req=Request(ollama_url()+'/api/'+route,json.dumps(payload).encode(),{'Content-Type':'application/json'})
    with urlopen(req,timeout=600) as r: return json.load(r)

def remote(path):
    with urlopen(BASE+path, timeout=90) as response:
        return json.load(response)

def number(x): return isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x)

def metrics(rows, today=None):
    today=today or date.today().isoformat()
    rows=sorted({r['time']:r for r in rows if r.get('time','')<=today and r.get('isComplete') is not False and number(r.get('close')) and r['close']>0}.values(),key=lambda r:r['time'])
    c=[r['close'] for r in rows]
    if not c:return {'missing':'완료 일봉 없음'}
    out={'lastDate':rows[-1]['time'],'close':round(c[-1],4),'bars':len(c)}
    for n in (20,50,150,200):out['ma'+str(n)]=round(sum(c[-n:])/n,4) if len(c)>=n else None
    for n in (5,20,60):out['return'+str(n)+'Pct']=round((c[-1]/c[-n-1]-1)*100,2) if len(c)>n else None
    out['calendarAgeDays']=(date.fromisoformat(today)-date.fromisoformat(rows[-1]['time'][:10])).days
    out['stale']=out['calendarAgeDays']>7
    return out
