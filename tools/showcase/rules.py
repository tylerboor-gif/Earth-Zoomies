# What a wall gets when nobody has photographed it: openings by storey, width and the side it is on
from build_house import *
# colours and shares counted on 766 real houses (s16b_sort.py)
BR=[(.51,.42,.35),(.57,.47,.40),(.46,.37,.31),(.62,.53,.45),(.42,.33,.27),(.36,.28,.24),(.50,.31,.25),(.44,.27,.22)]; BRW=np.array([.17,.16,.14,.12,.10,.09,.12,.10])
SI=[(.87,.87,.87),(.71,.69,.65),(.65,.64,.61),(.77,.76,.73),(.45,.46,.46),(.74,.73,.69),(.60,.59,.56),(.54,.54,.54),(.52,.51,.48),(.82,.84,.83),(.81,.80,.77),(.69,.72,.76)]; SIW=np.array([.14,.12,.10,.09,.08,.08,.08,.07,.07,.06,.06,.05])
LOW=[]      # how often that was done, for a look at the rule
def pick(rng,c,w): return tuple(np.clip(np.array(c[rng.choice(len(c),p=w/w.sum())])+rng.normal(0,.012),0,.9))
RO=[(.20,.21,.23),(.24,.22,.20),(.27,.28,.29),(.17,.17,.18),(.30,.24,.19)]
def style(rng):
    return dict(trim=(.86,.86,.84),roof=RO[rng.integers(len(RO))],door=[(.25,.06,.05),(.07,.09,.13),(.05,.05,.05),(.16,.22,.17),(.30,.17,.09)][rng.integers(5)],shutter=[(.07,.08,.10),(.10,.14,.11),(.18,.07,.06)][rng.integers(3)],gutter=True,found=.22,grid=bool(rng.random()<.6),sill=(.5,.4,.35))
def fits(fr,w,r,g=.18): return fr.poly(w['poly']).buffer(-g+1e-6).contains(box(r[0],r[1]+g if r[1]<w['base']+.4 else r[1],r[2],r[3]))
def accent(h,order,st,sid,rng):
    """Gables toward the street get shakes, or boards standing upright, above a board: that is how the builders here dress a plain front"""
    cut='shake' if rng.random()<.62 else 'batten'; same=rng.random()<.45; lift=rng.random()<.5
    if rng.random()<.4: return
    color=sid['color'] if same else tuple(np.clip(np.array(sid['color'])*(rng.uniform(.68,.86) if np.mean(sid['color'])>.5 else rng.uniform(1.25,1.5)),.1,.9))
    for w in order:
        if w['face']<.7: continue
        fr=Frame(w); g=fr.poly(w['poly']); x0,z0,x1,z1=g.bounds; wide=lambda z:g.intersection(box(x0,z-.02,x1,z+.02)).bounds; Z=np.arange(z0+.3,z1-.1,.1); V=np.array([(lambda b:b[2]-b[0] if b and b[0]==b[0] else 0.)(wide(z)) for z in Z])
        if len(Z)<8 or V.max()<2.4 or V[-1]>.45*V.max(): continue
        zs=float(Z[np.flatnonzero(V>.96*V.max())[-1]]); O=[o['r'] for o in w['openings']]; floor=w['level']+2.9         # where the slopes begin, or the floor of the upper storey
        good=lambda z:z>max(h.base+2.5,z0+.15) and z1-z>1.1 and z<zs+.9 and not any(r[1]-.22<z<r[3]+.22 for r in O)
        z=next((z for z in ((floor,zs) if lift and zs-floor>1.2 else (zs,zs+.25,zs-.25,zs+.5,floor)) if good(z)),None)
        if z is None: continue
        w['mat']=dict(w['mat'],high=dict(kind='siding',color=color,cut=cut),above=z)
def guess(h,front,seed,roof=None,seen=None,hint=(),stacks=()):
    """front: unit vector (building frame) towards the street"""
    rng=np.random.default_rng(seed); st=style(rng)
    if roof is not None: st['roof']=tuple(np.clip(np.asarray(roof)/.8,.03,.6)**(1/2.2))  # measured from above; the shingles' own pattern takes a fifth of the light
    brick=dict(kind='brick',color=pick(rng,BR,BRW)); sid=dict(kind='siding',color=pick(rng,SI,SIW)); luck=rng.random(); allbrick=luck<.04; facing=luck<.5; P=[]
    import porch; from hints import flats,level,sill,ground; ports=porch.find(h,ground)
    ps=walls(h.blocks,h.base); fronts=[]; done=dict(garage=False,door=False,slider=False)
    for w in ps:
        w['base']=h.base; n=np.zeros(2); n[w['axis']]=w['sign']; w['face']=n@front; w['openings']=[]; w['mat']=brick if allbrick or (w['face']>.7 and facing) else sid
    if seen is not None:      # someone photographed it from the side: its own colours, brick where it is brick
        for k,m in (('brick',brick),('siding',sid)):
            if seen[k] is not None: m['color']=tuple(np.clip(np.asarray(seen[k]),.03,.8)**(1/2.2))
        for i,w in enumerate(ps): w['mat']=brick if seen['own'].get(i,'brick' if seen['share']>.7 else 'siding')=='brick' else sid
    for i,w in enumerate(ps): w['hint']=[q for q in hint if q['i']==i]; w['stack']=[(q['x']-q['w']/2-.15,-1e3,q['x']+q['w']/2+.15,1e3) for q in stacks if q['i']==i]
    known={q['kind'] for q in hint}
    half=facing and not allbrick and rng.random()<.4; blinds=rng.random()<.45   # brick below and boards above; shutters
    if half and seen is None:
        st['split']=h.base+2.9
        for w in ps:
            if w['mat'] is brick: w['mat']=dict(sid,low=brick)
    big=flats(h,ps)      # flats: brick below, boards above, a balcony in every third bay, garages in a row
    if big:
        done['garage']=True; blinds=False; st['grid']=True
        if seen is None:
            sid['color']=SI[[0,1,3,9][rng.integers(4)]]; st['split']=h.base+2.95
            for w in ps: w['mat']=dict(sid,low=brick)
    # the porch towards the street marks the front door, the one at the back the door to the garden
    way=dict(door=[],slider=[])
    for i,w in enumerate(ps):
        fr=Frame(w); w['port']=porch.before(ports,h,fr,w)
        if w['poly'].bounds[1]>h.base+.5 or big: continue
        for a,c,z,_ in w['port']:
            for q in w['hint']:
                if q['kind']=='garage': g=(q['x']-q['w']/2-.3,q['x']+q['w']/2+.3); a,c=max(((a,min(c,g[0])),(max(a,g[1]),c)),key=lambda v:v[1]-v[0]) if g[0]<c and g[1]>a else (a,c)
            if c-a>1.15 and w['face']>-.5: way['door'].append((round(float(w['face'])),c-a,i,(a+c)/2))
            if c-a>2.1 and w['face']<-.7: way['slider'].append((1,c-a,i,(a+c)/2))
    for k in way:
        best=max(way[k],default=None); n=next(((i,q) for i,w in enumerate(ps) for q in w['hint'] if q['kind']==k),None)
        if best is None: continue
        if n is not None:       # a walk or a patio that ends beside a porch leads to it; else only a porch that faces the street says more than a walk
            near=[x for _,_,i,x in way[k] if i==n[0] and abs(x-n[1]['x'])<3]
            if near: n[1]['x']=near[0]; continue
            if k!='door' or best[0]<1: continue
            ps[n[0]]['hint'].remove(n[1])
        ps[best[2]]['hint'].append(dict(i=best[2],kind=k,x=best[3],w=1.)); known.add(k)
    order=sorted(ps,key=lambda w:-100.*float(w['face']>.7)-(w['sign']*w['line'] if w['face']>.7 else 0))
    for w in order:
        fr=Frame(w); x0,z0,x1,z1=fr.poly(w['poly']).bounds; W=x1-x0; up=level(h,w)-h.base; w['level']=h.base+(up if (up>.3 or up<-1.7) and not big else 0.); b=w['level']+.15; taken=list(w['stack'])+[(a+.2,z+.1,c-.2,t-.05) for a,c,z,t in w['port']]
        def put(r,kind,**k):
            if any(r[0]<q[2]+.25 and r[2]>q[0]-.25 and r[1]<q[3]+.15 and r[3]>q[1]-.15 for q in taken) or not fits(fr,w,r): return False
            taken.append(r); w['openings'].append(dict(r=r,kind=kind,seed=rng.random(),blind=float(np.clip(rng.normal(.25,.35),0,.95)),**k)); return True
        for q in w['hint']:       # what the picture from above shows ending at this wall
            if q['kind']=='garage':
                mid=(x0+x1)/2; c=mid if W<8 or abs(q['x']-mid)<.8 else q['x']; big_one=4.88 if q['w']>4.2 and W>5.7 else 2.62; big_=big_one; many=2 if W>9.5 and q['w']>7.2 else 1
                if big: big_,many=2.62,max(int(min(q['w'],W-.8)/3.2),1)
                else: big_=big_one
                c=np.clip(c if not (big and q['w']>.8*W) else mid,x0+big_*many/2+.28*many,x1-big_*many/2-.28*many)
                hw=(many*(big_+.55)-.55)/2; over=lambda v:round(sum(max(min(v+hw,e)-max(v-hw,a),0.) for a,e,_,_ in w['port']),1)      # beside a porch, not behind its posts, as far as the wall has room
                if not big: c=min([c,x0+hw+.28,x1-hw-.28,*(v for a,e,_,_ in w['port'] for v in (a-hw-.2,e+hw+.2) if x0+hw+.28<=v<=x1-hw-.28)],key=lambda v:(over(v) if abs(v-c)<3.2 else 99,abs(v-c)))
                g=h.base if big else max(sill(h,w,c),h.base-.9); w['level']=max(w['level'],g); b=max(b,g+.15)
                for j in range(many): done['garage']=put((c+(j-(many-1)/2)*(big_+.55)-big_/2,g+.05,c+(j-(many-1)/2)*(big_+.55)+big_/2,g+2.2),'garage') or done['garage']
            elif q['kind']=='slider': c=np.clip(q['x'],x0+1.3,x1-1.3); done['slider']=put((c-.92,b+.05,c+.92,b+2.1),'slider') or done['slider']
            elif q['kind']=='door':
                for d in (0,.25,-.25,.5,-.5,.8,-.8,1.1,-1.1,1.5,-1.5):                # the middle may lie behind a corner that stands out
                    c=np.clip(q['x']+d,x0+.68,x1-.68)
                    if put((c-.48,b+.05,c+.48,b+2.12),'door'): done['door']=True; break
        if z0<h.base+.5:
            if w['face']>.7 and not done['garage'] and 'garage' not in known and W>5.6 and not any(a<(x0+x1)/2+2.5 and c>(x0+x1)/2-2.5 for a,c,_,_ in w['port']): c=(x0+x1)/2; g=max(sill(h,w,c),h.base-.9); done['garage']=put((c-2.44,g+.05,c+2.44,g+2.2),'garage')
            if w['face']>.7 and not done['door'] and 'door' not in known and W>1.6:
                for c in (x0+W*.25,x0+W*.5,x0+W*.75):
                    if put((c-.48,b+.05,c+.48,b+2.12),'door'): done['door']=True; break
            if w['face']<-.7 and not done['slider'] and 'slider' not in known and W>4: c=x0+W*rng.uniform(.35,.65); done['slider']=put((c-.92,b+.05,c+.92,b+2.1),'slider')
        if big:
            n=max(int(W/3.2),1); off=rng.integers(3)
            for s in range(4):
                for i in range(n):
                    c=x0+W*(i+.5)/n; z=b+2.9*s
                    if W>8 and (i+off)%3==1 and s<3 and put((c-.92,z+.02,c+.92,z+2.08),'balcony' if s else 'slider',**(dict(down=h.base) if s==1 else {})): continue
                    if (i+off)%3==0 and W>8: [put((c+j*.96-.45,z+.62,c+j*.96+.45,z+2.12),'window') for j in (-.5,.5)]
                    else: put((c-.45,z+.62,c+.45,z+2.12),'window')
            continue
        P_=fr.poly(w['poly']); tx=np.arange(x0+.025,x1,.05); street=w['face']>.7; top=[]
        def free(lo,hi,busy):
            """where a wall has room between two heights, slopes of roofs and what is there already left out: from, to"""
            ok=np.ones(len(tx),bool)
            for z in np.linspace(lo-.08,hi+.2,5): ok&=shapely.contains_xy(P_,tx,np.full(len(tx),z))
            for q in busy:
                if q[1]<hi+.15 and q[3]>lo-.15: ok&=~((tx>q[0]-.2)&(tx<q[2]+.2))
            e=np.flatnonzero(np.diff(np.r_[0,ok.astype(int),0])).reshape(-1,2); return [(tx[i]-.025,tx[j-1]+.025) for i,j in e]
        for s in range(4):
            hz=b+2.13+2.75*s; hh=(1.6 if street else 1.5) if s==0 else 1.4; ww=.9
            if hz>z1-.1 or hz-hh<z0+.1: continue
            for a_,c_ in free(hz-hh,hz,taken):        # in the middle of what is free: below a gable, beside a door
                W_=c_-a_; n=int(W_/(2.7 if street else 2.9 if w['face']<-.7 else 5.5)) or int(street and W_>1.5)
                for i in range(n):
                    c=a_+W_*(i+.5)/n; room=W_/n; k=2 if (abs(w['face'])>.7 and room>2.3 and rng.random()<(.6 if street else .5)) else 1; k=3 if k==2 and street and room>3.6 and rng.random()<.35 else k
                    R_=lambda k:[(c+(j-k/2)*(ww+.06)+.03,hz-hh,c+(j-k/2)*(ww+.06)+.03+ww,hz) for j in range(k)]; room_=lambda r:fits(fr,w,r) and not any(r[0]<q[2]+.25 and r[2]>q[0]-.25 and r[1]<q[3]+.15 and r[3]>q[1]-.15 for q in taken)
                    k=next((m for m in range(k,0,-1) if all(room_(r) for r in R_(m))),0)        # a pair stands whole, or it is one window
                    near=list(taken)
                    for r in R_(k): taken[:]=near; put(r,'window',**(dict(shutters=True) if blinds and k==1 and street and room>2.1 else {})); near.append(r); top.append(hz)
                    taken[:]=near
        # above a porch the upper floor often shows less than a full window's height: low windows there, or the front stays blank from side to side
        if street and z1-b>3.5 and max(top,default=z0)<b+3. and shapely.contains_xy(P_,tx,np.full(len(tx),z1-.12)).mean()>.55:
            for hh in (1.15,.85):
                g=[q for q in free(z1-.34-hh,z1-.34,taken) if q[1]-q[0]>1.4]
                if not g: continue
                for a_,c_ in g:
                    n=max(int((c_-a_)/2.7),1); [put((a_+(c_-a_)*(i+.5)/n-.45,z1-.34-hh,a_+(c_-a_)*(i+.5)/n+.45,z1-.34),'window') for i in range(n)]
                top.append(z1-.34); LOW.append(n); break
        # a dormer or a low gable over the garage: what is too low for the rows still has a window or two
        if street and not top and z0>b+2.2:
            for hh in (1.15,.85):
                g=[q for q in free(z0+.34,z0+.34+hh,taken) if q[1]-q[0]>1.15]
                if not g: continue
                a_,c_=max(g,key=lambda q:q[1]-q[0]); n=max(int((c_-a_)/2.2),1); [put((a_+(c_-a_)*(i+.5)/n-.45,z0+.34,a_+(c_-a_)*(i+.5)/n+.45,z0+.34+hh),'window') for i in range(n)]; top.append(z0+.34+hh); LOW.append(n); break
        # a small window under the ridge, where the gable leaves room above the last row
        peak=tx[shapely.contains_xy(P_,tx,np.full(len(tx),z1-.35))]
        if street and len(peak) and np.ptp(peak)<1.6 and z1-max(top,default=z0)>2.3 and z1>h.base+4.5:
            lo=max(top,default=z0)+.75
            for hz in np.arange(z1-.9,lo+.85,-.15):
                g=[q for q in free(hz-.85,hz,taken) if q[1]-q[0]>1.15]
                if g: a_,c_=max(g,key=lambda q:q[1]-q[0]); m=(a_+c_)/2; put((m-.32,hz-.85,m+.32,hz),'window') if abs(m-peak.mean())<.4 else None; break
    for w in order if not (done['door'] or big) else ():       # no house without a door: then in place of a window
        fr=Frame(w); x0,z0,x1,z1=fr.poly(w['poly']).bounds; b=w['level']+.15
        if z0>h.base+.5 or w['face']<-.7 or done['door']: continue
        for c in [x0+(x1-x0)*t for t in (.5,.25,.75,.12,.88)]:
            r=(c-.48,b+.05,c+.48,b+2.12); hit=[o for o in w['openings'] if r[0]<o['r'][2]+.25 and r[2]>o['r'][0]-.25 and r[1]<o['r'][3]+.15]
            if not fits(fr,w,r) or any(o['kind']!='window' for o in hit) or any(r[0]<q[2] and r[2]>q[0] for q in w['stack']): continue
            w['openings']=[o for o in w['openings'] if not any(o is q for q in hit)]+[dict(r=r,kind='door',seed=.5,blind=0.)]; done['door']=True; break
    if not big and seen is None: accent(h,order,st,sid,np.random.default_rng(seed*7+3))
    return dict(panels=ps,style=st,ports=ports,stacks=[dict(q,mat=brick if allbrick or (seen is not None and seen['share']>.7) else dict(kind='siding',color=sid['color'])) for q in stacks])
