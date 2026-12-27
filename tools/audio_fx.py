"""Builds the game's sound effects: CC0 recordings (audio-src/raw) layered with synthesis. Output: public/audio/*.mp3"""
import numpy as np, subprocess, glob, os, sys
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve, resample_poly
from concurrent.futures import ThreadPoolExecutor
SR=44100; R=np.random.default_rng(7); RAW='audio-src/raw/'; OUT='public/audio/'
def load(name,t0=0,dur=None):
    f=[x for x in glob.glob(RAW+'*') if name in x]; assert f,name
    c=['ffmpeg','-v','error','-ss',str(t0)]+(['-t',str(dur)] if dur else [])+['-i',sorted(f)[0],'-ac','1','-ar',str(SR),'-f','f32le','-']
    return np.frombuffer(subprocess.run(c,capture_output=True).stdout,np.float32).astype(np.float64).copy()
def onset(x,pre=.004,k=0,thr=.35):
    """trim to the k-th strong attack"""
    h=220; e=np.sqrt(np.convolve(x*x,np.ones(h)/h,'same')); m=e.max(); on=[];i=0
    while i<len(e):
        if e[i]>m*thr: on.append(i); i+=int(.18*SR)
        else: i+=1
    p=on[min(k,len(on)-1)] if on else 0; return x[max(0,p-int(pre*SR)):]
def hit(name,t0,dur,out,k=0,thr=.35): return fade(norm(onset(load(name,t0,dur),k=k,thr=thr)[:int(out*SR)]),.001,min(.25,out*.4))
def norm(x,p=1.): m=np.abs(x).max(); return x*(p/m) if m>0 else x
def fade(x,a=.002,b=.05): x=x.copy(); n=int(a*SR); m=min(int(b*SR),len(x)); x[:n]*=np.linspace(0,1,n); x[-m:]*=np.linspace(1,0,m)**1.5; return x
def bp(x,lo=None,hi=None,o=2):
    if lo: x=sosfilt(butter(o,lo/(SR/2),'high',output='sos'),x)
    if hi: x=sosfilt(butter(o,min(hi/(SR/2),.99),'low',output='sos'),x)
    return x
def env(n,a,d,p=1.): t=np.arange(n)/SR; return np.minimum(1,t/max(a,1e-5))*np.exp(-np.maximum(0,t-a)/d)**p
def noise(d): return R.standard_normal(int(d*SR))
def T(d): return np.arange(int(d*SR))/SR
def mix(*ls):
    n=max(int(o*SR)+len(x) for x,g,o in ls); y=np.zeros(n)
    for x,g,o in ls: i=int(o*SR); y[i:i+len(x)]+=x*g
    return y
def sub(f0,f1,d,dec): t=T(d); f=f1+(f0-f1)*np.exp(-t*18); return np.sin(2*np.pi*np.cumsum(f)/SR)*env(len(t),.002,dec)
def crack(d=.05,lo=1800,dec=.006): x=bp(noise(d),lo); return norm(x*env(len(x),.0002,dec))
def sat(x,g=1.6): return np.tanh(x*g)/np.tanh(g)
def pitch(x,r): n=int(len(x)/r); return np.interp(np.arange(n)*r,np.arange(len(x)),x)
def verb(x,d=.9,wet=.2,hi=4500): ir=bp(noise(d),180,hi)*env(int(d*SR),.002,d/5); w=fftconvolve(x,ir/np.sqrt((ir**2).sum())); y=np.zeros(len(w)); y[:len(x)]=x; return y+w*wet
def loop(x,xf=.35):
    """equal-power crossfaded loop, then 60 ms of wrap padding each side so codec delay can't click"""
    n=int(xf*SR); a=x[:-n].copy(); t=np.linspace(0,np.pi/2,n); a[:n]=x[:n]*np.sin(t)+x[-n:]*np.cos(t); p=int(.06*SR); return np.concatenate([a[-p:],a,a[:p]])
def level(x,secs=.4):
    """flatten slow loudness changes so a loop doesn't pump"""
    k=int(secs*SR); e=np.sqrt(np.convolve(x*x,np.ones(k)/k,'same'))+1e-4; return x/e*np.median(e)
S={}
def put(name,x,peak=.94,soft=1.3): x=np.nan_to_num(x); x=norm(x); S[name]=norm(sat(x,soft),peak)
modes=lambda fs,d,dec: sum(np.sin(2*np.pi*f*T(d)+R.random()*6)*env(int(d*SR),.0006,dec*r)*g for f,g,r in fs)

def build():
    global t
    # --- guns
    src=[('GUNAuto_Large machine gun',.4+i*.9,.5) for i in range(4)]
    for i,(n,t,d) in enumerate(src):
        b=hit(n,t,d,.11,thr=.5); put(f'mg{i}',fade(mix((bp(b,120),.9,0),(crack(.05,2200,.0045),.75,0),(crack(.03,6000,.002),.4,0),(sub(210,70,.12,.03),.85,0),(bp(noise(.16),300,2500)*env(int(.16*SR),.001,.035),.10,.004)),.0005,.06),soft=2.2)
    for i in range(4):
        b=hit('GUNAuto_Tommy gun',.05+i*1.35,.5,.075,thr=.5); put(f'mini{i}',fade(mix((bp(b,200),.8,0),(crack(.035,2800,.003),.8,0),(sub(260,95,.08,.02),.7,0)),.0005,.04),soft=2.4)
    for i,(n,t) in enumerate([('GUNShotg_Shotgun',0),('GUNShotg_Gun Shot; very big',0),('GUNRif_Elephant gun',0)]):
        b=hit(n,t,2.3,.9); put(f'shotgun{i}',verb(mix((b,1,0),(crack(.09,1300,.011),.8,0),(crack(.05,5000,.004),.4,0),(sub(170,42,.4,.09),1.1,0),(hit('GUNMech_Cocking bolt',.2,1.2,.3),.16,.36)),.8,.12),soft=2.6)
    t=T(.9); z=np.sin(2*np.pi*np.cumsum(5200*np.exp(-t*9)+160)/SR+3*np.sin(2*np.pi*np.cumsum(900*np.exp(-t*5))/SR))*env(len(t),.001,.10); arc=bp(noise(.7),3000)*env(int(.7*SR),.001,.09)*(R.random(int(.7*SR))>.6)
    put('needle',verb(mix((hit('GUNCano_Cannon shot',0,2,1.0),.8,0),(z,.55,0),(arc,.35,.004),(crack(.06,1800,.008),.9,0),(sub(240,36,.6,.14),1.2,0)),1.2,.2),soft=2.2)
    put('rocket',mix((hit('Bazooka shot',0,2.5,1.4),.75,0),(fade(bp(noise(1.1),350,5200)*np.exp(-((T(1.1)-.12)/.28)**2),.01,.3),.5,0),(sub(150,48,.4,.1),.7,0)),soft=1.8)
    put('dry',mix((hit('MECHClik_Metal',.1,2,.09),.7,0),(crack(.02,3000,.002),.4,0)),.6)
    # --- explosions: recorded body + synthetic crack, sub drop, falling debris
    deb=[hit('GLASBrk_Small',2.0+i*7,3,1.4,thr=.3) for i in range(3)]; met=[hit('Various side swipes',3+i*6,4,1.4,thr=.4) for i in range(3)]
    for i,(n,t0,g) in enumerate([('Violent explosion and debris',.8,1),('Hand grenade; 3',0,1),('Large explosion with debris',0,1.1),('Grenade explodes',0,1)]):
        b=hit(n,t0,5,3.0,thr=.4); put(f'boom{i}',mix((b,g,0),(crack(.12,900,.016),.6,0),(sub(120,27,1.6,.42),1.15,0),(bp(noise(2.6),60,900)*env(int(2.6*SR),.02,.55),.2,.03),(bp(deb[i%3],1500),.13,.25),(bp(met[i%3],500),.12,.42)),soft=2.4)
    for i,(n,t0) in enumerate([('Explosion; good',0),('Single heavy explosions 2',0),('Dynamite explosion',0)]): put(f'pop{i}',mix((hit(n,t0,3,1.6),1,0),(crack(.07,1400,.01),.6,0),(sub(150,38,.7,.17),1,0)),soft=2.)
    # --- bodywork
    for i,(n,t0,l) in enumerate([('Heavy short car crash',0,1.5),('DESTRCrsh_Big heavy car crash',0,1.6),('Big auto car crash with glass',0,1.8)]): put(f'crash{i}',mix((hit(n,t0,3,l,thr=.4),1,0),(crack(.04,1500,.007),.35,0),(sub(130,46,.3,.07),.8,0),(bp(deb[i],2200),.16,.08)),soft=1.9)
    for i,t0 in enumerate([.2,2.6,5.2,18.6]): put(f'bump{i}',mix((hit('Various side swipes',t0,1.6,.5,thr=.45),1,0),(sub(140,60,.16,.04),.6,0),(modes([(R.uniform(230,300),1,1),(R.uniform(520,680),.7,.8),(R.uniform(1200,1500),.4,.5),(R.uniform(2300,2900),.25,.35)],.4,.08),.13,0)),soft=1.6)
    for i,t0 in enumerate([1.0,9.1,13.2,24.0]): put(f'ping{i}',mix((hit('Shooting gallery; hitting metal',t0,1.5,.35,thr=.4),.9,0),(crack(.02,3500,.002),.4,0)),.8)
    for i,t0 in enumerate([.1,3.4,6.8,10.4]): put(f'rico{i}',mix((hit('BLLTRico_Rifle',t0,2,.8,thr=.4),1,0)),.7)
    for i in range(3): put(f'glass{i}',mix((deb[i],1,0),(bp(noise(.05),5000)*env(int(.05*SR),.0005,.01),.3,0)),.8)
    put('blowout',hit('Car tire blows out',0,2,1.0),.8)
    for i,t0 in enumerate([10.6,11.0,12.0]): put(f'wood{i}',hit('Car hits lumber pile',t0,2,.7),.85)
    put('thud',mix((sub(95,38,.35,.08),1,0),(bp(noise(.2),90,700)*env(int(.2*SR),.002,.045),.5,0),(hit('Various side swipes',.2,1,.3),.3,.01)),.85)
    put('land',mix((sub(110,40,.4,.09),1,0),(bp(noise(.35),200,2600)*env(int(.35*SR),.004,.07),.28,0),(hit('Various side swipes',5.2,1,.45),.45,.012)),.9)
    put('gear',fade(bp(hit('Car gear shift lever',2.0,3,.2),250),.001,.08),.6)
    for i,t0 in enumerate([.0,3.4]): put(f'backfire{i}',mix((hit('Car backfires',t0,2,.5),1,0),(crack(.04,1200,.007),.5,0),(sub(170,70,.12,.03),.6,0)),.9)
    # --- loops
    put('skid',loop(level(bp(load('Crazy distorted car skids',.4,4.6),350)),.5),.8,1.2)
    put('skid2',loop(level(bp(load('Cars skidding around corners',4.6,2.6),400)),.5),.8,1.2)
    put('dirt',loop(level(bp(load('Car skid on dirt; no engine',.9,3.2),150)),.6)+0,.8,1.2)
    x=noise(3.2); g=np.interp(np.arange(len(x)),np.arange(0,len(x),900),R.random(len(range(0,len(x),900)))**2); scr=sum(bp(x,f*.97,f*1.03,1)*a for f,a in [(610,1),(1170,.9),(1840,.8),(2900,.7),(4300,.5)])*(.35+g)+bp(x,900,7000)*.08*(.3+g); put('scrape',loop(scr,.4),.8,1.8)
    put('nitro',loop(level(mix((bp(load('Flame thrower',22,4.4),90),1,0),(bp(noise(4.4),900,7000),.05,0))),.7),.85,1.6)
    put('burn',loop(level(load('Heavy fire crackle',1,6)),.7),.7,1.1)
    put('rain',loop(level(mix((load('Rain on kitchen roof',.5,11),1,0),(bp(noise(11),2500,9000),.018,0))),1.),.7,1.)
    for n,o,a,l in [('WIND_Gusty desert','windd',1,14),('WIND_Whistling','winds',4,16),('WIND_Steady','windc',.5,13)]:
        try: put(o,loop(load(n,a,l),1.5),.7,1.)
        except AssertionError: print('missing',n)
    put('machines',loop(level(load('Engine room; high whine',2,14)),1.),.6,1.)
    put('whine',loop(level(bp(load('Spaceship servo',12,5),200),.2),.6),.7,1.2)
    put('garage',loop(mix((level(load('Engine room; high whine',4,14)),.12,0),(bp(noise(14),40,240),.05,0),(np.sin(2*np.pi*100*T(14))*.012+np.sin(2*np.pi*200*T(14))*.007,1,0)),1.),.35,1.)
    # --- crowds
    for n,o,a,l in [('Outdoor crowd reactions','crowd',1,24),('Football cheers; huge','roar0',2,6),('Large group of men cheer','roar1',.5,6)]:
        try:
            x=load(n,a,l); put(o,loop(x,2.) if o=='crowd' else fade(x,.15,2.),.75,1.)
        except AssertionError: print('missing',n)
    try: put('thunder0',fade(load('Thunder claps with long',0,9),.005,3),.9)
    except AssertionError: pass
    # --- pick-ups, menu, signals
    bell=lambda f,d,dec: modes([(f,1,1),(f*2.76,.5,.6),(f*5.4,.3,.35),(f*8.9,.16,.2)],d,dec)
    put('cash',mix((bell(1318,.5,.13),.5,0),(bell(1976,.6,.18),.6,.07),(hit('Ejecting shells',6.2,2,.25),.35,0),(crack(.02,4000,.003),.2,.07)),.75)
    put('ammo',mix((hit('Loading a clip',4.2,2.5,.5,thr=.5),1,0),(hit('Slide breech',4.4,3,.3),.6,.16),(sub(150,80,.1,.03),.4,0)),.85)
    t=T(.7); put('nitrop',mix((bp(noise(.7),1500,9000)*np.exp(-((t-.1)/.16)**2),.5,0),(np.sin(2*np.pi*np.cumsum(300+900*t**1.3)/SR)*env(len(t),.02,.2),.35,0),(sub(90,140,.3,.1),.4,0)),.8)
    rat=mix(*[(hit('MECHLock_Lock',i*2.4+.1,1.2,.07),.8,i*.055) for i in range(6)]); put('repair',mix((rat,1,0),(bell(880,.6,.2),.3,.33),(bell(1174,.6,.2),.3,.42)),.8)
    put('click',mix((hit('MECHSwtch_Footsteps',2.4,2,.06),1,0),(sub(220,140,.04,.01),.3,0)),.6)
    put('hover',mix((crack(.015,2500,.0018),.6,0),(sub(520,420,.03,.007),.3,0)),.35)
    put('back',mix((hit('MECHLock_Lock',7.1,2,.12),1,0),(sub(160,90,.08,.02),.4,0)),.6)
    put('buy',mix((hit('MECHClik_Metal',.1,2,.35),.8,0),(hit('GUNMech_Slide breech',4.4,3,.3),.8,.1),(bell(1568,.7,.22),.25,.2),(bell(2093,.8,.26),.28,.27),(sub(120,60,.2,.05),.6,0)),.85)
    put('deny',mix((bp(np.sign(np.sin(2*np.pi*98*T(.24)))*env(int(.24*SR),.004,.2),60,900),.6,0),(hit('MECHLock_Lock',7.1,2,.12),.5,0)),.55)
    put('weld',fade(bp(noise(1.1),1800,9000)*(R.random(int(1.1*SR))>.72)*(.5+.5*np.sign(np.sin(2*np.pi*100*T(1.1))))*np.interp(T(1.1),[0,.05,.5,.55,.65,1.1],[0,1,.8,.1,1,.4])+0,.01,.2)+np.sin(2*np.pi*100*T(1.1))*.1,.6)
    put('drill',mix((fade(load('Dentist drill',2,1.0),.02,.2),1,0),(rat,.5,.75)),.6)
    put('spray',fade(bp(noise(1.),2500,10000)*np.interp(T(1.),[0,.06,.8,1],[0,1,.8,0]),.01,.2),.45)
    def horn(f,d): t=T(d); x=sum(np.tanh(2.5*np.sin(2*np.pi*f*r*t+np.sin(2*np.pi*5*t)*.02))*g for r,g in [(1,1),(1.26,.7),(1.498,.6),(.5,.5)]); return bp(x,110,3600)*np.interp(t,[0,.015,d-.12,d],[0,1,.85,0])
    put('count',verb(mix((horn(185,.26),.7,0),(sub(110,48,.4,.1),.8,0),(hit('GUNCano_Big cannon',0,2,.5),.25,0)),1.1,.18),.8); put('go',verb(mix((horn(370,.75),.8,0),(sub(130,38,.8,.2),1,0),(hit('Single heavy explosions 1',0,2,1.),.4,0)),1.4,.2),.9)
    t=T(1.5); put('emp',verb(mix((np.sin(2*np.pi*np.cumsum(1900*np.exp(-t*3.2)+32)/SR+4*np.sin(2*np.pi*np.cumsum(420*np.exp(-t*2))/SR))*env(len(t),.004,.35),.6,0),(bp(noise(1.),2500)*env(int(1.*SR),.001,.12)*(R.random(int(1.*SR))>.7),.5,0),(sub(160,26,1.2,.35),1,0)),1.3,.22),.9)
    put('gaff',mix((hit('Bazooka shot',0,1,.35),.4,0),(hit('Shooting gallery; hitting metal',9.1,1.5,.4),.8,.13),(fade(bp(noise(.35),800,5000)*np.linspace(.2,1,int(.35*SR)),.01,.05),.25,0)),.85)
    put('mine',mix((hit('MECHClik_Metal',.1,2,.2),.8,0),(np.sin(2*np.pi*1900*T(.07))*env(int(.07*SR),.002,.05),.25,.16),(np.sin(2*np.pi*2400*T(.07))*env(int(.07*SR),.002,.05),.25,.26)),.7)
    t=T(.5); put('oil',mix((bp(noise(.5),200,1500)*env(len(t),.02,.12)*(.6+.4*np.sin(2*np.pi*(18+30*t)*t)),1,0),(sub(170,60,.3,.08),.6,0)),.7)
    put('flame',mix((fade(load('Flame thrower',8.4,1.8),.01,.7),1,0),(sub(110,50,.5,.12),.6,0)),.85)
    put('boost',mix((fade(bp(noise(.8),250,6000)*np.exp(-((T(.8)-.09)/.17)**2),.004,.2),.8,0),(sub(75,150,.35,.12),.7,0),(hit('Car backfires',0,2,.35),.45,0)),.85)
    put('whoosh',fade(bp(noise(.45),300,3800)*np.exp(-((T(.45)-.2)/.09)**2),.01,.05),.6)
    put('ladder',mix(*[(bell(f,.9,.28),.4,i*.09) for i,f in enumerate([523,659,784,1046])],(sub(120,50,.4,.1),.7,0)),.75); put('stamp',mix((hit('Gavel pounding',.3,2,.4),1,0),(sub(110,42,.4,.1),1,0)),.9)
    t=T(1.2); put('eliminate',mix((bp(np.tanh(3*np.sin(2*np.pi*np.cumsum(230-70*(t%.6>.3))/SR)),120,2200)*np.interp(t,[0,.02,1.1,1.2],[0,1,.8,0]),.6,0),(sub(90,40,.6,.2),.5,0)),.7)

if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True); build()
    import json; json.dump({n:round(len(S[n])/SR-.12,6) for n in 'skid skid2 dirt scrape nitro burn rain windd winds windc machines whine garage crowd'.split() if n in S},open('shots/loop_fx.json','w'))
    def enc(kv):
        n,x=kv; br='96k' if len(x)>4*SR else '112k'; p=subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','1','-i','-','-c:a','libmp3lame','-b:a',br,OUT+n+'.mp3'],input=x.astype(np.float32).tobytes(),capture_output=True); return p.returncode
    with ThreadPoolExecutor(6) as ex: bad=sum(ex.map(enc,S.items()))
    print(len(S),'sounds',sum(os.path.getsize(OUT+n+'.mp3') for n in S)//1024,'KB, failed',bad)
    for n,x in S.items():
        P=np.abs(np.fft.rfft(x*np.hanning(len(x))))**2; f=np.fft.rfftfreq(len(x),1/SR); b=[P[(f>=a)&(f<c)].sum() for a,c in [(20,120),(120,500),(500,2000),(2000,6000),(6000,20000)]]; b=10*np.log10(np.array(b)/sum(b)+1e-9)
        print(f"{n:10} {len(x)/SR:5.2f}s rms {20*np.log10(np.sqrt((x**2).mean())):6.1f}  bands "+' '.join(f'{v:6.1f}' for v in b))
