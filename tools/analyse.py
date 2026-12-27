# per-file loudness envelope + steady-tone search. usage: analyse.py out.json files…
import sys,subprocess,json,os
import numpy as np
from concurrent.futures import ProcessPoolExecutor
def load(f,sr=22050):
    r=subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar',str(sr),'-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(r,np.float32)
def go(f):
    sr=22050;x=load(f)
    if len(x)<sr//2:return None
    h=sr//10;n=len(x)//h;e=20*np.log10(np.sqrt((x[:n*h].reshape(n,h)**2).mean(1))+1e-6)
    bars=' .:-=+*#%@';q=max(1,n//100);env=''.join(bars[int(np.clip((v+60)/6,0,9))] for v in [e[i:i+q].max() for i in range(0,n,q)])
    # brightness and noise floor
    S=np.abs(np.fft.rfft(x[:len(x)//4096*4096].reshape(-1,4096)*np.hanning(4096),axis=1))**2;P=S.mean(0);fr=np.fft.rfftfreq(4096,1/sr);cen=(P*fr).sum()/P.sum();roll=fr[np.searchsorted(np.cumsum(P)/P.sum(),.98)]
    return dict(f=os.path.basename(f),dur=round(len(x)/sr,1),peak=round(float(np.abs(x).max()),2),floor=round(float(np.percentile(e,5))),max=round(float(e.max())),cen=int(cen),roll=int(roll),env=env)
if __name__=='__main__':
    with ProcessPoolExecutor(6) as ex: R=[r for r in ex.map(go,sys.argv[2:]) if r]
    json.dump(R,open(sys.argv[1],'w'))
    for r in R: print(f"{r['f'].split('_CS')[0].split('_CHS')[0][:62]:62} {r['dur']:5} pk{r['peak']:.2f} fl{r['floor']:4} mx{r['max']:4} c{r['cen']:5} r{r['roll']:5} |{r['env']}|")
