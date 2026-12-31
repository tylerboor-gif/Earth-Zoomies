# show.py e n z size kind [n]: the real photo around a point, full size
from cams import *; import rasterio, cv2, sys
from rasterio.windows import Window
def views(q,S,kinds=('Color','Fwd','Bwd','Left','Right'),n=1,C=None):
    C=C or load(); out=[]
    for kind in kinds:
        l=[]
        for c in C.values():
            if c.kind!=kind: continue
            uv,d=c.project(q); m=min(uv[0],uv[1],c.w-uv[0],c.h-uv[1])
            if m>S: l.append((np.hypot(uv[0]-c.w/2,uv[1]-c.h/2),c,uv))
        for m,c,uv in sorted(l,key=lambda a:a[0])[:n]:
            r=rasterio.open(c.file); u0,v0=int(uv[0])-S,int(uv[1])-S
            out.append((c,u0,v0,r.read([1,2,3],window=Window(u0,v0,2*S,2*S)).transpose(1,2,0)[...,::-1].copy()))
    return out
if __name__=='__main__':
    a=list(map(float,sys.argv[1:5])); v=views(a[:3],int(a[3])); 
    print([x[0].id for x in v]); cv2.imwrite('/tmp/s.jpg',np.vstack([np.hstack([x[3] for x in v[1:3]]),np.hstack([x[3] for x in v[3:5]])]))
