from facade import *; import rules, sys, time, preview as V
R=pickle.load(open(O+'blocks2.pkl','rb')); i=int(sys.argv[1]); r=R[i]; h=Home(r); a=np.radians(float(sys.argv[2])); fw=np.array([np.cos(a),np.sin(a)]); fb=h.M.T@fw; k=np.argmax(abs(fb)); f2=np.zeros(2); f2[k]=np.sign(fb[k])
t=time.time(); sp=rules.guess(h,f2,i); g=rules.build(h,sp,i); print({k:len(e['t']) for k,e in g.items()},sum(len(e['t']) for e in g.values()),round(time.time()-t,2))
V.reset(); V.add(g,tf=lambda p:h.world(p)-np.r_[h.c,h.base]); V.add({'lawn':dict(p=np.array([[-60,-60,0],[60,-60,0],[60,60,0],[-60,60,0.]]),t=np.array([[0,1,2],[0,2,3]]),uv=np.zeros((4,2)),c=np.tile([.16,.2,.08,1],(4,1)))},'g')
e=h.M@f2; s=np.array([-e[1],e[0]]); V.cam((*(e*19+s*9),2.2),(0,0,3.2),58); V.shot('/tmp/h1.jpg')
