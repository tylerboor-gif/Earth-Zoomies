# Second try for roofs that came out badly: turn to the direction of the slopes, and look a little past the mapped outline
from s3_blocks import *; import s3_blocks as S
def again(a):
    i,B,r,ot=a
    try:
        out=[]; c,s=np.cos(r['th']),np.sin(r['th']); P=r['pts']; w=np.c_[P[:,:2]@np.array([[c,s],[-s,c]]),P[:,2]]; t=S.roof_angle(w,None)
        for buf in (1.5,3.2):
            for th in ([r['th'],t] if t is not None else [r['th']]):
                q=S.one(B,i+7,th,buf,ot)
                if q is not None: out.append(q)
        sc=lambda q:q['ok']-.004*len(q['blocks'])+.03*np.log(len(q['pts'])/len(P)+1e-9)
        b=max(out+[r],key=sc); return i,b,(round(r['ok'],2),round(b['ok'],2),None if t is None else round(np.degrees((t-r['th']+np.pi/4)%(np.pi/2)-np.pi/4),1))
    except Exception as e: return i,r,repr(e)
if __name__=='__main__':
    import multiprocessing as mp; t=time.time(); R=pickle.load(open(O+'blocks.pkl','rb')); b=gpd.read_parquet(O+'foot.parquet'); g=[p if p.geom_type=='Polygon' else max(p.geoms,key=lambda q:q.area) for p in b.geometry]; tr=shapely.STRtree(g); J=[]
    for i,r in R.items():
        if isinstance(r,dict) and r['ok']<.85 and r['area']>50: k=[j for j in tr.query(g[i].buffer(4)) if j!=i]; J.append((i,g[i],r,unary_union([g[j].buffer(.3) for j in k]) if k else None))
    print(len(J)); 
    with mp.Pool(3,init) as P:
        for i,r,m in P.imap_unordered(again,J,chunksize=2): R[i]=r; J[0]; print(i,m,end=' ')
    pickle.dump(R,open(O+'blocks.pkl','wb')); ok=[r['ok'] for r in R.values() if isinstance(r,dict)]; print('\ninl',np.percentile(ok,[5,10,25,50]),round(time.time()-t))
