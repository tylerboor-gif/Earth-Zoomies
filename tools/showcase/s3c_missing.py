# Buildings that the map doesn't know: large flat patches in the laser scan, well above the ground, outside every outline. Class 17 is a bridge
from s3_blocks import *; import cv2, time
def patches():
    L=np.load(O+'lidar.npy'); G=np.load(O+'ground.npy'); b=gpd.read_parquet(O+'foot.parquet'); r=.5; n=int((HALF+8)*4)
    m=(abs(L[:,0])<HALF)&(abs(L[:,1])<HALF)&(L[:,3]!=2)&(L[:,3]!=7)&(L[:,3]!=18)&(L[:,3]!=17)&(L[:,4]==L[:,5]); X=L[m]; h=X[:,2]-ground_at(G,X[:,0],X[:,1]); X=X[(h>2.2)&(h<30)]
    U=unary_union([g.buffer(1.) for g in b.geometry]); shapely.prepare(U); X=X[~shapely.contains_xy(U,X[:,0],X[:,1])].astype(float); print(len(X))
    t=cKDTree(X[:,:2]); d,nb=t.query(X[:,:2],k=9,workers=2); Q=X[nb][...,:3]-X[nb][...,:3].mean(1,keepdims=True); C=np.einsum('nki,nkj->nij',Q,Q)/9; w,v=np.linalg.eigh(C); ok=(np.sqrt(np.maximum(w[:,0],0))<.07)&(d[:,-1]<1.6)&(abs(v[:,2,0])>.55); X=X[ok]; print(len(X))
    im=np.zeros((n,n),np.uint8); c=((X[:,0]+HALF+8)/r).astype(int); q=((HALF+8-X[:,1])/r).astype(int); im[q,c]=1; im=cv2.morphologyEx(im,cv2.MORPH_CLOSE,np.ones((3,3),np.uint8)); im=cv2.morphologyEx(im,cv2.MORPH_OPEN,np.ones((3,3),np.uint8)); im=cv2.morphologyEx(im,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
    cs,_=cv2.findContours(im,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE); out=[]
    for k in cs:
        if len(k)<6: continue
        p=Polygon(np.c_[k[:,0,0]*r-HALF-8+r/2,HALF+8-k[:,0,1]*r-r/2]).buffer(r/2).buffer(0)
        if p.area<14: continue
        p=max(p.geoms,key=lambda a:a.area) if p.geom_type!='Polygon' else p; mr=p.minimum_rotated_rectangle; f=p.area/mr.area; ed=np.hypot(*np.diff(np.array(mr.exterior.coords)[:3],axis=0).T)
        if ed.min()<2.6 or f<.45: continue
        out.append(mr.buffer(-.1,join_style=2) if f>.8 else p.simplify(.6))
    return out
if __name__=='__main__':
    t=time.time(); ps=patches(); print(len(ps),[(round(p.area),np.round(p.centroid.coords[0]).astype(int).tolist()) for p in sorted(ps,key=lambda a:-a.area)[:40]],round(time.time()-t))
    S={}; import s3_blocks as M; init(); from s3b_again import again
    for k,p in enumerate(ps):
        q=one(p,k)
        if q is None: continue
        S[100000+k]=again((k,p,q,None))[1] if q['ok']<.85 else q
        if S[100000+k]['ok']<.6: del S[100000+k]
    R=pickle.load(open(O+'blocks.pkl','rb')); R={i:r for i,r in R.items() if i<100000}; R.update(S); pickle.dump(R,open(O+'blocks.pkl','wb')); print('added',len(S),[(round(s['area']),round(s['ok'],2)) for s in S.values()][:40],round(time.time()-t))
