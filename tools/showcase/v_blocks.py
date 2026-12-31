from cams import *; import pickle, cv2, sys
from show import views
R=pickle.load(open(O+(sys.argv[2] if len(sys.argv)>2 else 'blocks.pkl'),'rb')); C=load()
kinds=('Color','Bwd') if len(sys.argv)<5 else tuple(sys.argv[4].split(','))
def cornerloop(b):
    """outline and roof lines of one block in building metres"""
    from shapely.geometry import box; import itertools
    r=b['r']; P=b['P']; R_=box(*r); segs=[]
    # each plane's own region: where it is the lowest
    for i,p in enumerate(P):
        poly=R_
        for j,q in enumerate(P):
            if i==j: continue
            d=p-q   # keep d.u<=0
            if np.hypot(d[0],d[1])<1e-6:
                if d[2]>0: poly=poly.buffer(-1e9)
                continue
            n=np.array(d[:2])/np.hypot(*d[:2]); o=-d[2]*n/np.hypot(*d[:2]); t=np.array([-n[1],n[0]]); from shapely.geometry import Polygon
            half=Polygon([o+t*99,o-t*99,o-t*99-n*99,o+t*99-n*99]); poly=poly.intersection(half)
        if poly.area>.01: segs.append((p,np.array(poly.exterior.coords)))
    return segs
if __name__=='__main__':
    out=[]
    for i in map(int,sys.argv[1].split(',')):
        r=R[i]
        if not isinstance(r,dict): print(i,r); continue
        c_,s_=np.cos(r['th']),np.sin(r['th']); M=np.array([[c_,-s_],[s_,c_]]); row=[]
        S=min(400,int(max(210,np.sqrt(r['area'])*9)))
        for c,u0,v0,im in views((*r['c'],r['base']+4),S,kinds,1,C):
            im=(255*(im/255.)**.7).astype(np.uint8)
            for k,b in enumerate(r['blocks']):
                col=[(0,255,255),(0,255,0),(255,120,0),(255,0,255),(0,128,255),(255,255,0),(128,255,128)][k%7]
                for p,uv in cornerloop(b):
                    z=uv@p[:2]+p[2]; q,_=c.project(np.c_[uv@M.T+r['c'],z]); cv2.polylines(im,[np.round((q-[u0,v0])*8).astype(np.int32)],True,col,1,cv2.LINE_AA,3)
            cv2.putText(im,f"{i} {r['ok']:.2f}",(5,30),0,1,(0,0,255),2); row.append(cv2.resize(im,(420,420),interpolation=cv2.INTER_AREA))
        out.append(np.hstack(row))
    W=int(sys.argv[3]) if len(sys.argv)>3 else 2
    while len(out)%W: out.append(out[-1]*0)
    cv2.imwrite('/tmp/v.jpg',np.vstack([np.hstack(out[k:k+W]) for k in range(0,len(out),W)]))
