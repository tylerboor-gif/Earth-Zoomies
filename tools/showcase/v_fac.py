from facade import *; import sys
R=pickle.load(open(O+'blocks.pkl','rb')); i=int(sys.argv[1]); h=Home(R[i]); near=[Home(R[j]).solid() for j in R if isinstance(R[j],dict) and np.hypot(R[j]['c'][0]-h.c[0],R[j]['c'][1]-h.c[1])<45]; sc=trimesh.util.concatenate(near)
rows=[]
for w in walls(h.blocks,h.base):
    if w['poly'].area<5: continue
    v,(ts,zs)=rectify(h,w,sc,n=3); m=inside_mask(w,ts,zs); e=cv2.Canny(m.astype(np.uint8)*255,50,100)>0
    k=[]
    for c,im,vis,s in v:
        x=(255*(im/255.)**.75).astype(np.uint8)[...,::-1].copy(); x[~vis]=x[~vis]//3; x[e]=(0,0,255); cv2.putText(x,f"{c.id[:1]} {s:.2f} {vis[m].mean():.2f}",(3,14),0,.42,(0,255,255),1); k.append(x)
    if k: rows.append(np.hstack(k))
W=1500; cur=np.zeros((0,W,3),np.uint8); line=[]; wd=0
def flush():
    global cur,line,wd
    if line: H=max(a.shape[0] for a in line); r=np.zeros((H+6,W,3),np.uint8); x=0
    else: return
    for a in line: b=a[:,:W-x]; r[:b.shape[0],x:x+b.shape[1]]=b; x+=b.shape[1]+8
    cur=np.vstack([cur,r]); line=[]; wd=0
for a in sorted(rows,key=lambda a:-a.shape[0]):
    if wd+a.shape[1]>W and line: flush()
    line.append(a); wd+=a.shape[1]+8
flush(); cv2.imwrite('/tmp/f.jpg',cur); print(cur.shape)
