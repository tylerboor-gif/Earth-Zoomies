# The planted bed along the street front: bark, a little curved, round the porch too, open before every door and garage. From above it lies under the eaves and the shrubs, so it goes by habit:
# six houses in seven here have one. Draws it into the picture of the ground (after s11_maps) and keeps where the shrubs stand, for place.py. usage: s11b_beds.py <Content/Place/p_..>
import os; os.environ['OPENBLAS_NUM_THREADS']=os.environ['OMP_NUM_THREADS']='1'
from facade import *; import rules, hints, porch, life, pickle, time, sys, multiprocessing as mp, cv2, assemble
from build_house import Frame
N=N25; r=2*EXT/N; SHARE=.86
def bed(a):
    i,b=a
    try:
        rng=np.random.default_rng(i*7+3); ways=[]
        h=Home(b); fr=assemble.front(h); sp=rules.guess(h,fr,i,None,None,hints.of(h),()); foot=unary_union([q.W for q in h.blocks if q.kind=='house']+[p['A'] for p in sp['ports']]).buffer(.02).buffer(-.02)
        for w in sp['panels']:                 # where people walk and cars drive, for the shrubs of every house, also those without a bed
            f=Frame(w)
            for o in w['openings']:
                if o['kind'] not in('door','slider','garage'): continue
                x0,_,x1,_=o['r']; x=(x0+x1)/2; deep=max([p['deep'] for p in sp['ports'] for q in w['port'] if q[0]<x<q[1]],default=0.); far=porch.stoop(h,f,x,o['r'][1],hints.ground,deep)[3]+1. if o['kind']=='door' else deep+2.5; e=max(.85,(x1-x0)/2+.1) if o['kind']!='garage' else (x1-x0)/2+.2
                ways.append(shapely.Polygon(h.world(f.p(np.array([x-e,x+e,x+e,x-e]),0.,np.array([0,0,far,far]))[:,:2])))
                x=life.bin_spot(w,o) if o['kind']=='garage' else None
                if x is not None: ways.append(shapely.Polygon(h.world(f.p(np.array([x-.45,x+.45,x+.45,x-.45]),0.,np.array([0,0,1.1,1.1]))[:,:2])))
        if rng.random()>SHARE: return i,None,ways
        if foot.area<55: return i,None,ways
        D=rng.uniform(1.45,2.1); E=[]; zone=[]
        for g in polys(foot,4):
            g=shapely.geometry.polygon.orient(g,1.); c=np.array(g.exterior.coords)
            for p,q in zip(c[:-1],c[1:]):
                L=np.linalg.norm(q-p)
                if L<.5: continue
                d=(q-p)/L; n=np.array([d[1],-d[0]])
                if n@fr<.7: continue
                e=rng.uniform(.2,1.)*D*.6; zone.append(shapely.Polygon([p-d*e-n*.3,q+d*e-n*.3,q+d*e+n*(D+.1),p-d*e+n*(D+.1)])); E.append((p,q,n))
        if not E: return i,None,ways
        gaps=[]
        for w in sp['panels']:                 # no bark before a door, and none where a car drives in
            f=Frame(w)
            for o in w['openings']:
                if o['kind'] in('door','slider','garage'): s=.45 if o['kind']!='garage' else .25; deep=max([p['deep'] for p in sp['ports'] for q in w['port'] if q[0]<(o['r'][0]+o['r'][2])/2<q[1]],default=0.); u=f.p(np.array([o['r'][0]-s,o['r'][2]+s,o['r'][2]+s,o['r'][0]-s]),0.,np.array([0,0,deep+4.,deep+4.]))[:,:2]; gaps.append(shapely.Polygon(u))
        # the outer edge in a soft curve: round where it turns
        B=foot.buffer(D).intersection(unary_union(zone)); B=B.buffer(.5).buffer(-1.).buffer(.5); B=B.difference(unary_union([foot.buffer(-.15),*gaps])); W=lambda q:h.world(q)
        B=shapely.transform(B,W).difference(HARD); B=B.buffer(-.28).buffer(.28); B=unary_union([shapely.Polygon(),*[g for g in polys(B,.9)]])
        if B.is_empty: return i,None,ways
        return i,B,[(W(p),W(q),n@h.M.T) for p,q,n in E],D,tuple(np.round(h.c,2)),ways
    except Exception as e: return i,repr(e)
if __name__=='__main__':
    t0=time.time(); q=pickle.load(open(O+'plan.pkl','rb')); HARD=unary_union([q['R'].buffer(.3),q['C'].buffer(.06)]); shapely.prepare(HARD); R=pickle.load(open(O+'blocks2.pkl','rb')); J=[(i,b) for i,b in R.items() if isinstance(b,dict)]; hints._plan(); hints.ground(np.zeros((1,2)))
    with mp.get_context('fork').Pool(3) as pool: X=[p for p in pool.imap_unordered(bed,J,8) if p]
    bad=[p for p in X if len(p)==2]; pickle.dump([g for p in X if len(p)>2 for g in p[-1]],open(O+'ways.pkl','wb')); X=sorted((p[:5] for p in X if len(p)==6),key=lambda p:p[0]); U=[g for p in X for g in polys(p[1])]; m=np.zeros((N,N),np.uint8)
    if not os.path.exists(O+'kind0.npy') or os.path.getmtime(O+'kind.npy')>os.path.getmtime(O+'kind0.npy')+1: np.save(O+'kind0.npy',np.load(O+'kind.npy'))
    K=np.load(O+'kind0.npy')
    for g in U: cv2.fillPoly(m,[np.round(((np.array(c.coords)[:,:2]*[1,-1]+EXT)/r-.5)*16).astype(np.int32) for c in (g.exterior,*g.interiors)],255,cv2.LINE_AA,shift=4)
    m=cv2.GaussianBlur(m,(3,3),0); K[...,0]=np.maximum(K[...,0],m); K[...,1]=np.minimum(K[...,1],255-m); K[...,2]=np.minimum(K[...,2],255-m); np.save(O+'kind.npy',K); os.utime(O+'kind0.npy')
    e=int((EXT-CUT)*4); cv2.imwrite(sys.argv[1]+'/T_ground_kind.png',K[e:-e,e:-e][...,::-1]); pickle.dump([p for p in X],open(O+'beds.pkl','wb'))
    a=np.array([p[1].area for p in X] or [0]); print(len(J),'houses',len(X),'beds, square metres',np.percentile(a,[10,50,90]).round(1),'failed',len(bad),bad[:2],round(time.time()-t0),'s')
