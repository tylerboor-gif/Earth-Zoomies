import sys,numpy as np,props,preview as V
V.reset(sun=(150,50),res=(1400,600),spp=24); V.bpy.context.scene.render.threads=2; x=0
def lin(g):
    for e in g.values(): e['c'][:,:3]=e['c'][:,:3]**2.2
    return g
for n,(f,_) in props.ALL.items():
    if 'Roof' in n: continue
    g=lin(f()); r=max(np.abs(e['p'][:,0]).max() for e in g.values()); x+=r+.3; V.add(g,n,lambda p,x=x:p+np.array([x,0,0],np.float32)); x+=r+.3
V.add({'lawn':dict(p=np.array([[-60,-60,0],[90,-60,0],[90,90,0],[-60,90,0.]]),t=np.array([[0,1,2],[0,2,3]]),uv=np.zeros((4,2)),c=np.tile([.10,.13,.05,1],(4,1)))},'g'); V.cam((x/2,-x*.72,2.),(x/2,0,1.2),66); V.shot('/tmp/props.jpg'); print(x)
