# Schools and apartment houses: more blocks, and wings that stand at another angle become parts of their own
import s3_blocks as M; from s3_blocks import *; import s2_roofs, multiprocessing as mp
def big(a):
    i,B,r=a; M.W['n']=60; s2_roofs.MAXP[0]=90; out=[]; t=time.time()
    try:
        P=r['pts']; c,s=np.cos(r['th']),np.sin(r['th']); w=np.c_[P[:,:2]@np.array([[c,s],[-s,c]]),P[:,2]]; ang=M.roof_angle(w,None); L=[r]
        for th in {round(r['th'],4),round(ang if ang is not None else r['th'],4)}:
            q=one(B,i+3,th); 
            if q is not None: L.append(q)
        q=max(L,key=lambda q:q['ok']); out.append(q); n=0
        for lv in range(3):       # what is left stands at another angle
            X=q['left']
            if len(X)<150: break
            lab=clusters(X[:,:2],1.3); k=np.bincount(lab); big_=[j for j in np.argsort(-k)[:4] if k[j]>150]; new=None
            for j in big_:
                Y=X[lab==j]; hull=shapely.concave_hull(shapely.MultiPoint(Y[:,:2]),.25).buffer(.3); 
                if hull.geom_type!='Polygon' or hull.area<40: continue
                c,s=np.cos(q['th']),np.sin(q['th']); g=Polygon(np.array(hull.exterior.coords)[:,:2]@np.array([[c,s],[-s,c]])+q['c']); w=np.c_[Y[:,:2]@np.array([[c,s],[-s,c]]),Y[:,2]]; th=M.roof_angle(w,None)
                if th is None: continue
                p=one(g,i+11+j,th,.6)
                if p is not None and p['ok']>.55: p['part']=i; out.append(p); new=p if new is None or p['area']>new['area'] else new
            break
        return i,out,(round(r['ok'],2),[(round(p['ok'],2),len(p['blocks']),round(p['area'])) for p in out],round(time.time()-t))
    except Exception as e:
        import traceback; return i,[r],traceback.format_exc()[-300:]
if __name__=='__main__':
    R=pickle.load(open(O+'blocks.pkl','rb')); b=gpd.read_parquet(O+'foot.parquet'); g=[p if p.geom_type=='Polygon' else max(p.geoms,key=lambda q:q.area) for p in b.geometry]; J=[(i,g[i],r) for i,r in R.items() if isinstance(r,dict) and i<len(g) and r['area']>900 and (r['ok']<.88)]; J.sort(key=lambda a:-a[1].area); print(len(J)); R={i:r for i,r in R.items() if i<200000}; k=200000
    with mp.Pool(3,init) as P:
        for i,o,m in P.imap_unordered(big,J):
            R[i]=o[0]; print(i,m)
            for p in o[1:]: R[k]=p; k+=1
    pickle.dump(R,open(O+'blocks.pkl','wb'))
