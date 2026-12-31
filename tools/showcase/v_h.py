# a building from above: laser points by height, blocks over it
import sys; from facade import *
HW=float(sys.argv[3]) if len(sys.argv)>3 else 16
R=pickle.load(open(O+'blocks2.pkl','rb')); x,y=float(sys.argv[1]),float(sys.argv[2])
b=min([(np.hypot(*(np.array(r['c'])-[x,y])),i) for i,r in R.items() if r])[1]; r=R[b]; h=Home(r); print(b,r['c'],r['area'],r['ok'],r['left'],[ (np.round(q.r,1).tolist(),q.kind,len(q.P)) for q in h.blocks]); p=r['pts']; print(p.shape,p[:3])
L=np.load(O+'lidar.npy',mmap_mode='r'); i=(abs(L[:,0]-r['c'][0])<HW)&(abs(L[:,1]-r["c"][1])<HW); q=np.array(L[i]); s=480/HW; im=np.full((960,960,3),30,np.uint8); z=np.clip((q[:,2]-h.base)/9,0,1); col=cv2.applyColorMap((z*255).astype(np.uint8),cv2.COLORMAP_JET).reshape(-1,3)
px=np.c_[(q[:,0]-r['c'][0]+HW)*s,(HW-q[:,1]+r['c'][1])*s].astype(int); print(px.min(0),px.max(0))
for a,c in zip(px[np.argsort(z)],col[np.argsort(z)]): cv2.circle(im,(int(a[0]),int(a[1])),4,tuple(int(e) for e in c),-1)
for g,cc in [(b_.W,(255,255,255) if b_.kind=='house' else (0,255,255)) for b_ in h.blocks]: w=shapely.get_coordinates(g)@h.M.T; cv2.polylines(im,[np.c_[(w[:,0]+HW)*s,(HW-w[:,1])*s].astype(np.int32)],True,cc,2)
f=np.array(r['foot'].exterior.coords) if hasattr(r['foot'],'exterior') else np.array(r['foot']); print(f[:3]); 
print(np.unique(q[:,3],return_counts=True)); cv2.imwrite('/tmp/v.jpg',im)
