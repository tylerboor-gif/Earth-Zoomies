import place,pickle,cv2,sys; from place import *
F=dict(np.load(O+'fields.npz')); Z=np.load(O+'layers.npz'); Z={k:Z[k] for k in('near',)}; L0=pickle.load(open(O+'fences.pkl','rb')); L=place.joined(L0,Z,F); print(len(L0),round(sum(np.linalg.norm(np.array(f['b'])-f['a']) for f in L0)),'->',len(L),round(sum(f['n'] for f in L)))
A=np.load(O+'mosaic.npy',mmap_mode='r'); x0,y0,W=[float(v) for v in (sys.argv[1:4] or (60,-200,200))]; a=int((x0+512)*8); b=int((512-y0)*8); k=int(W*8); im=cv2.resize(np.array(A[b:b+k,a:a+k,::-1]),(1300,1300)); f=1300/W; t=lambda p:(int((p[0]-x0)*f),int((y0-p[1])*f))
for g in L: cv2.line(im,t(g['a']),t(g['b']),(0,220,255) if g['h']>1.58 else (255,160,0),3)
for g in L0: cv2.line(im,t(g['a']),t(g['b']),(60,60,255),1)
cv2.imwrite('/tmp/v.jpg',im)
