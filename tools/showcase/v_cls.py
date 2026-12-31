import sys; from s8_class import *
cl=np.load(O+'class.npy'); a=[float(v) for v in sys.argv[1:]]
V=[]
for k in range(0,len(a),3): view(cl,a[k],a[k+1],a[k+2],'/tmp/q.jpg',820,5 if a[k+2]<90 else 20); V.append(cv2.imread('/tmp/q.jpg'))
cv2.imwrite('/tmp/v.jpg',np.vstack(V))
