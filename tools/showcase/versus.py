# The real slanted photo and our scene from the very same camera. usage: versus.py <folder> <out.jpg> x y half_width_px kind [samples]   (x y: metres in the state's grid from the middle)
from facade import *; import pack, subprocess, os, sys; from s2_roofs import ground_at
D_,OUT,x,y,S,kind=sys.argv[1:7]; spp=sys.argv[7] if len(sys.argv)>7 else '24'; x,y,S=float(x),float(y),int(S); G=np.load(O+'ground.npy',mmap_mode='r'); z=float(ground_at(np.asarray(G),np.array([x]),np.array([y]))[0])+3; q=np.array([x,y,z]); 
best=[]
for c in OBL:
    if c.kind!=kind: continue
    uv,_=c.project(q); a=CR[c.id]; m=min(uv[0]-a[0],uv[1]-a[1],a[0]+a[2]-uv[0],a[1]+a[3]-uv[1])
    if m>S: best.append((np.hypot(uv[0]-c.w/2,uv[1]-c.h/2),c.id,c,uv))
if not best: sys.exit('no photo shows all of that')
_,_,c,uv=min(best,key=lambda a:a[:2]); u0,v0=int(uv[0])-S,int(uv[1])-S; im=np.clip(patch(c,u0,v0,u0+2*S,v0+2*S),0,255).astype(np.uint8)[...,::-1]
h=int(S*9/16); im=im[S-h:S+h]; W=1000; im=cv2.resize(im,(W,int(W*9/16)),interpolation=cv2.INTER_AREA); e=pack.TE@c.C[:2]; t=pack.TE@q[:2]; fov=np.degrees(2*np.arctan(S*c.p/c.f)); reach=S*np.linalg.norm(c.C-q)*c.p/c.f*1.35
r=subprocess.run([sys.executable,os.path.dirname(os.path.abspath(__file__))+'/see.py',D_,'/tmp/versus_ours.jpg',*map(str,(e[0],e[1],c.C[2]-305.,t[0],t[1],z-305.,fov,reach,spp,W))],env=dict(os.environ,SEE_ABS='1'),capture_output=True,text=True); print(r.stdout[-200:],r.stderr[-600:] if r.returncode else '',c.id,round(fov,2),round(reach)); a=cv2.imread('/tmp/versus_ours.jpg'); cv2.imwrite(OUT,np.vstack([im,cv2.resize(a,(W,im.shape[0]))]))
