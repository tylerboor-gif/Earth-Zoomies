# The way from the drive to the front door. From above it often lies under the eaves or a tree, but no one walks over the lawn: where a front door opens onto grass, a path leads from it
# a few steps out and then along the house to the drive, or straight to the sidewalk, whichever is shorter. Needs fields.npz (how high the lawn is at a door); afterwards s9_fields runs once more
import os; os.environ['OPENBLAS_NUM_THREADS']=os.environ['OMP_NUM_THREADS']='1'
from facade import *; import rules, hints, pickle, time, sys, multiprocessing as mp, cv2, assemble
from build_house import Frame
N=N25; r=2*EXT/N; WIDE=1.15
def at(m,p): i=np.floor((p[:,0]+EXT)/r).astype(int); j=np.floor((EXT-p[:,1])/r).astype(int); k=(i>=0)&(j>=0)&(i<N)&(j<N); return np.where(k,m[np.clip(j,0,N-1),np.clip(i,0,N-1)],False)
def path(a):
    i,b=a
    try:
        h=Home(b); sp=rules.guess(h,assemble.front(h),i,None,None,hints.of(h),()); U=unary_union([q.W for q in h.blocks]).buffer(.45); shapely.prepare(U)
        D=[(w,o) for w in sp['panels'] for o in w['openings'] if o['kind']=='door']
        if not D or hints.flats(h,walls(h.blocks,h.base)): return None
        w,o=max(D,key=lambda d:d[0]['face']); fr=Frame(w); x=(o['r'][0]+o['r'][2])/2; deep=max([p['deep'] for p in sp['ports'] for q in w['port'] if q[0]<x<q[1] and abs(q[2]-p['z'])<.01],default=0.); P=lambda s,u:fr.p(np.atleast_1d(np.asarray(s,float)),0.,u)[:,:2]; W=lambda q:h.world(q)
        if at(PAVED,W(np.concatenate([P(x+np.array([-.8,0,.8]),deep+v) for v in (.5,1.)]))).any(): return None
        best=None; t=np.arange(.25,15,.25)
        for u in np.arange(deep+1.,deep+13,.5):
            q=P(x,u); 
            if shapely.contains_xy(U,*q.T).any() and u>deep+1.2 or at(HOUSE,W(q)).any() and u>deep+1.: break
            if at(PAVED,W(q)).any():
                if best is None or u-deep<best[0]: best=(u-deep,[P(x,deep+.1)[0],P(x,u+.3)[0]])
                break
            if u<deep+1.5 or u>deep+9: continue
            for s in (-1,1):
                q=P(x+s*t,u); hit=at(PAVED,W(q)); stop=shapely.contains_xy(U,*q.T)|at(HOUSE,W(q)); k=int(hit.argmax()) if hit.any() else 999; 
                if k<(int(stop.argmax()) if stop.any() else 998):
                    c=u-deep+t[k]+.6
                    if best is None or c<best[0]: a_=P(x,u)[0]; e=P(x+s*(t[k]+.4),u)[0]; f=min(.9,t[k]/2); best=(c,[P(x,deep+.1)[0],P(x,u-f)[0],P(x+s*f*.3,u-f*.3)[0],P(x+s*f,u)[0],e])
        if best is None or best[0]>17: return None
        L=W(np.array(best[1])); g=shapely.LineString(L).buffer(WIDE/2,cap_style='flat',join_style='round').difference(shapely.Polygon(W(np.array(unary_union([q.W for q in h.blocks]).convex_hull.exterior.coords))).intersection(unary_union([shapely.transform(q.W,W) for q in h.blocks])))
        return i,g,np.r_[W(P(x,.5)),L[1:]],float(best[0])
    except Exception as e: return i,repr(e)
if __name__=='__main__':
    t0=time.time(); F=np.load(O+'fields.npz'); z=np.load(O+'plan.npz'); bits=lambda k:np.unpackbits(z[k]).reshape(N,N).astype(bool); PAVED=bits('road')|bits('conc'); HOUSE=F['hm']>0; q=pickle.load(open(O+'plan.pkl','rb')); R=pickle.load(open(O+'blocks2.pkl','rb')); J=[(i,b) for i,b in R.items() if isinstance(b,dict)]; hints._plan(); hints.ground(np.zeros((1,2)))
    with mp.get_context('fork').Pool(3) as pool: X=[p for p in pool.imap_unordered(path,J,8) if p]
    bad=[p for p in X if len(p)==2]; X=[p for p in X if len(p)==4]; G=[p[1] for p in X if not p[1].is_empty]; new=unary_union(G+[shapely.Polygon()]).difference(q['R'].buffer(.12)); RO=q['R'].buffer(.12); C=unary_union([q['C'],new,RO.buffer(.01)]).buffer(.3).buffer(-.55).buffer(.25).difference(RO).buffer(-.02,join_style='mitre').buffer(.02,join_style='mitre'); C=unary_union(polys(C,1.)); m=np.zeros((N,N),np.uint8)        # no stubs, no notches; the street counts as concrete here, or corners at the curb would get round
    for g in polys(C): cv2.fillPoly(m,[np.round(((np.array(c.coords)[:,:2]*[1,-1]+EXT)/r-.5)*16).astype(np.int32) for c in (g.exterior,*g.interiors)],1,shift=4)
    d={k:z[k] for k in z.files}; d['conc']=np.packbits((m>0)&~HOUSE&~bits('road')); q['C']=C; q['F']=list(q.get('F',[]))+[p[2] for p in X]; pickle.dump(q,open(O+'plan.pkl','wb')); np.savez_compressed(O+'plan.npz',**d)
    print(len(J),'houses',len(G),'new paths, metres',np.percentile([p[3] for p in X] or [0],[10,50,90]).round(1),'failed',len(bad),bad[:2],round(time.time()-t0),'s')
