# What stands in every piece: trees, shrubs, cars, fences, lamps, blades of grass. Once for all. usage: shared.py <Content/Place>
import os; os.environ['OPENBLAS_NUM_THREADS']=os.environ['OMP_NUM_THREADS']='1'
import sys, pack, grass, place
if __name__=='__main__':
    to=(sys.argv[1] if len(sys.argv)>1 else '/tmp/place')+'/Shared'; os.makedirs(to,exist_ok=True)
    blades=[pack.model('Lawn',grass.patch(900,.050,.0055,1),('nanite','nofield')),pack.model('Rough',grass.patch(170,.32,.006,2,.8,dry=.35),('nanite','nofield')),pack.model('Reeds',grass.patch(120,1.35,.017,3,.28,.62,dry=.3),('nanite','nofield'))]
    print('grass',pack.write(to+'/Small.zsm',blades)>>10,'KB'); print('trees and small things',pack.write(to+'/Trees.zsm',place.models())>>20,'MB')
