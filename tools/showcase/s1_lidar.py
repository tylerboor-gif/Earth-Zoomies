from base import *
import laspy, glob
P=[]
for f in [D+f'lidar/{n}.copc.laz' for n in open(O+'laser.txt').read().split()]:
    l=laspy.read(f); x,y=to_local(l.x,l.y); m=(abs(x)<HALF+60)&(abs(y)<HALF+60)
    P.append(np.c_[x[m],y[m],np.asarray(l.z)[m]*F,np.asarray(l.classification)[m],np.asarray(l.return_number)[m],np.asarray(l.number_of_returns)[m],np.asarray(l.intensity)[m]].astype(np.float32))
    print(f[-20:],len(l.x),m.sum(), l.header.creation_date, l.header.parse_crs().name if l.header.parse_crs() else '')
P=np.concatenate(P); np.save(O+'lidar.npy',P)
print(len(P), 'per m2',len(P)/(2*(HALF+60))**2, 'last/ground',(P[:,3]==2).sum()/(2*(HALF+60))**2)
print({int(k):int(v) for k,v in zip(*np.unique(P[:,3],return_counts=True))}, P[:,2].min(),P[:,2].max())
