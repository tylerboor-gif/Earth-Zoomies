# What a wall gets when nobody has photographed it: openings by storey, width and the side it is on
from build_house import *
BR=[(.44,.27,.22),(.50,.34,.28),(.38,.25,.21),(.56,.45,.38)]; SI=[(.78,.76,.70),(.70,.67,.60),(.62,.63,.62),(.83,.81,.76),(.56,.56,.52)]; RO=[(.20,.21,.23),(.24,.22,.20),(.27,.28,.29),(.17,.17,.18),(.30,.24,.19)]
def style(rng):
    return dict(trim=(.86,.86,.84),roof=RO[rng.integers(len(RO))],door=[(.25,.06,.05),(.07,.09,.13),(.05,.05,.05),(.16,.22,.17),(.30,.17,.09)][rng.integers(5)],shutter=[(.07,.08,.10),(.10,.14,.11),(.18,.07,.06)][rng.integers(3)],gutter=True,found=.22,grid=bool(rng.random()<.6),sill=(.5,.4,.35))
def fits(fr,w,r,g=.18): return fr.poly(w['poly']).buffer(-g+1e-6).contains(box(r[0],r[1]+g if r[1]<w['base']+.4 else r[1],r[2],r[3]))
def guess(h,front,seed):
    """front: unit vector (building frame) towards the street"""
    rng=np.random.default_rng(seed); st=style(rng); brick=dict(kind='brick',color=BR[rng.integers(4)]); sid=dict(kind='siding',color=SI[rng.integers(5)]); allbrick=rng.random()<.3; P=[]
    ps=walls(h.blocks,h.base); fronts=[]; done=dict(garage=False,door=False,slider=False)
    for w in ps:
        w['base']=h.base; n=np.zeros(2); n[w['axis']]=w['sign']; w['face']=n@front; w['openings']=[]; w['mat']=brick if (w['face']>.7 or allbrick) else sid
    order=sorted(ps,key=lambda w:-100.*float(w['face']>.7)-(w['sign']*w['line'] if w['face']>.7 else 0))
    for w in order:
        fr=Frame(w); x0,z0,x1,z1=fr.poly(w['poly']).bounds; W=x1-x0; b=h.base+.15; taken=[]
        def put(r,kind,**k):
            if any(r[0]<q[2]+.25 and r[2]>q[0]-.25 and r[1]<q[3]+.15 and r[3]>q[1]-.15 for q in taken) or not fits(fr,w,r): return False
            taken.append(r); w['openings'].append(dict(r=r,kind=kind,seed=rng.random(),blind=float(np.clip(rng.normal(.25,.35),0,.95)),**k)); return True
        if z0<h.base+.5:
            if w['face']>.7 and not done['garage'] and W>5.6: c=(x0+x1)/2; done['garage']=put((c-2.44,h.base+.05,c+2.44,h.base+2.2),'garage')
            if w['face']>.7 and not done['door'] and W>1.6:
                for c in (x0+W*.25,x0+W*.5,x0+W*.75):
                    if put((c-.48,b+.05,c+.48,b+2.12),'door'): done['door']=True; break
            if w['face']<-.7 and not done['slider'] and W>4: c=x0+W*rng.uniform(.35,.65); done['slider']=put((c-.92,b+.05,c+.92,b+2.1),'slider')
        for s in range(3):
            hz=b+2.13+2.75*s; hh=1.5 if s==0 else 1.4; ww=.9
            if hz>z1-.1 or hz-hh<z0+.1: continue
            n=int(W/(2.9 if abs(w['face'])>.7 else 5.5)); 
            for i in range(n):
                c=x0+W*(i+.5)/n; k=2 if (abs(w['face'])>.7 and W/n>2.4 and rng.random()<.5) else 1
                for j in range(k): put((c+(j-k/2)*(ww+.06)+.03,hz-hh,c+(j-k/2)*(ww+.06)+.03+ww,hz),'window')
    return dict(panels=ps,style=st)
