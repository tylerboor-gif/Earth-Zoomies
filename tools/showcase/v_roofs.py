from cams import *; import pickle, cv2, sys, rasterio
from show import views
R=pickle.load(open(O+(sys.argv[2] if len(sys.argv)>2 else 'roofs.pkl'),'rb')); C=load()
def world(r,uv,z=None):
    c,s=np.cos(r['th']),np.sin(r['th']); M=np.array([[c,-s],[s,c]]); return np.asarray(uv)@M.T+r['c']
out=[]
for i in map(int,sys.argv[1].split(',')):
    r=R[i]
    if not isinstance(r,dict): print(i,r); continue
    row=[]
    for c,u0,v0,im in views((*r['c'],r['base']+4),210,('Color','Bwd'),1,C):
        im=(255*(im/255.)**.7).astype(np.uint8)
        for k,(pl,p) in enumerate(r['planes']):
            for ring in [p.exterior,*p.interiors]:
                uv=np.array(ring.coords); z=uv@pl[:2]+pl[2]; q,_=c.project(np.c_[world(r,uv),z]); cv2.polylines(im,[np.round((q-[u0,v0])*8).astype(np.int32)],True,(0,255,255) if k%2 else (0,200,0),1,cv2.LINE_AA,3)
        cv2.putText(im,str(i),(5,30),0,1,(0,0,255),2); row.append(im)
    out.append(np.hstack(row))
W=int(sys.argv[3]) if len(sys.argv)>3 else 2
while len(out)%W: out.append(out[-1]*0)
cv2.imwrite('/tmp/v.jpg',np.vstack([np.hstack(out[k:k+W]) for k in range(0,len(out),W)]))
