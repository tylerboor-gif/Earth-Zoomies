import sys,time,numpy as np,trees,preview as V
names=sys.argv[1].split(','); V.reset(sun=(150,50),res=(1400,700),spp=24); V.bpy.context.scene.render.threads=2; x=0
def paint(e,name):
    c=e['c'].copy(); con='spruce' in name or 'pine' in name or name in('yew',); a=np.array([.035,.075,.018] if not con else [.018,.045,.022]); b=np.array([.10,.17,.035] if not con else [.05,.09,.04]); t=(c[:,0]*.6+c[:,1]*.4)[:,None]; e=dict(e); e['c']=np.c_[a+(b-a)*t,np.ones(len(c))]; return e
for i,n in enumerate(names):
    t=time.time(); g=trees.make(n); r=max(np.percentile(np.abs(g['leaves']['p'][:,0]),99),.5); x+=r+.4; print(n,{k:len(e['t']) for k,e in g.items()},round(time.time()-t,1)); g['leaves']=paint(g['leaves'],n); g['bark']['c'][:,:3]**=2.2; V.add(g,n,lambda p,x=x:p+np.array([x,0,0],np.float32)); x+=r+.4
W=x; V.add({'lawn':dict(p=np.array([[-60,-60,0],[90,-60,0],[90,90,0],[-60,90,0.]]),t=np.array([[0,1,2],[0,2,3]]),uv=np.zeros((4,2)),c=np.tile([.10,.13,.05,1],(4,1)))},'g'); D=float(sys.argv[2]) if len(sys.argv)>2 else W*.95; V.cam((W/2,-D,2.2),(W/2,0,W*.22),62); V.shot('/tmp/trees.jpg')
