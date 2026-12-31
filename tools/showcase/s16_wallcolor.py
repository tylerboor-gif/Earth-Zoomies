# What colour every wall is, from the slanted photos (Kentucky has them; elsewhere rules.py draws from the shares counted here)
import os; os.environ['OPENBLAS_NUM_THREADS']=os.environ['OMP_NUM_THREADS']='1'
from facade import *; import sys, time, multiprocessing as mp; from scipy.spatial import cKDTree; cv2.setNumThreads(1)
R={k:v for k,v in pickle.load(open(O+'blocks2.pkl','rb')).items() if isinstance(v,dict)}; K=sorted(R); C=np.array([R[k]['c'] for k in K]); T=cKDTree(C)
def mode(p):
    """the colour most of the wall has, not the mean of wall, window and trim"""
    q=(p//10).astype(int); k=q[:,0]*676+q[:,1]*26+q[:,2]; H=np.zeros((26,26,26),np.float32); np.add.at(H,(q[:,0],q[:,1],q[:,2]),1); from scipy.ndimage import gaussian_filter; H=gaussian_filter(H,1.); m=(np.array(np.unravel_index(H.argmax(),H.shape))+.5)*10; near=np.abs(p-m).max(1)<16; return (np.median(p[near],0),near.mean()) if near.sum()>30 else (np.median(p,0),0.)
def one(k):
    try:
        h=Home(R[k]); near=[Home(R[K[j]]).solid() for j in T.query_ball_point(h.c,40)]; sc=trimesh.util.concatenate(near); out=[]
        for i,w in enumerate(walls(h.blocks,h.base)):
            if w['poly'].area<6: continue
            v,(ts,zs)=rectify(h,w,sc,n=2,res=.08); q=dict(w,poly=w['poly'].buffer(-.25)); 
            if q['poly'].is_empty: continue
            m=inside_mask(q,ts,zs); n=normal(h,w); got=[]
            for c,im,vis,s in v:
                o=m&vis
                if o.sum()<150: continue
                p=im[o].astype(np.float32); a,sh=mode(np.clip(p,0,255)); got.append((a,sh,int(o.sum()),s,c.id[:1]))
            if got: out.append(dict(i=i,n=n,area=w['poly'].area,z=w['poly'].bounds[1]-h.base,got=got))
        return k,out
    except Exception as e: return k,repr(e)
if __name__=='__main__':
    t=time.time(); D={}; J=K if len(sys.argv)<2 else K[:int(sys.argv[1])]
    with mp.Pool(2) as p:
        for j,(k,o) in enumerate(p.imap_unordered(one,J,chunksize=4)):
            D[k]=o
            if j%100==99: print(j+1,round(time.time()-t),flush=True)
    bad=[o for o in D.values() if isinstance(o,str)]; print('done',len(D),'failed',len(bad),bad[:2],'walls',sum(len(o) for o in D.values() if not isinstance(o,str)),round(time.time()-t)); pickle.dump(D,open(O+'wallcolor_raw.pkl','wb'))
