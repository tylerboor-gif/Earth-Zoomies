# What neighbours have to agree on although each sees only its own part: how wide a street is, how high a pond stands. Whoever is made first decides; the others read it.
from base import *; import json
def _f(n,p): return SH+f'{n}_{p}.json'
def told(n):
    """what the pieces around this one decided, and what this one did last time"""
    out={}
    for i in (-1,0,1):
        for j in (-1,0,1):
            f=_f(n,f'{PI+i}_{PJ+j}')
            if os.path.exists(f):
                for k,v in json.load(open(f)).items():
                    if k not in out or v[-1]<out[k][-1]: out[k]=v
    return out
def tell(n,d): json.dump(d,open(_f(n,PIECE),'w'))
def order():
    """a number that is smaller the earlier a piece was first made"""
    f=SH+'order.json'; q=json.load(open(f)) if os.path.exists(f) else {}
    if PIECE not in q: q[PIECE]=len(q); json.dump(q,open(f,'w'))
    return q[PIECE]
