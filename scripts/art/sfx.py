# Original sound set for Rummy and Poker, built by physical modelling (struck modes, granular chips, formant crowds).
import numpy as np, subprocess, os
from scipy.signal import butter, sosfilt, fftconvolve
SR=44100; rng=np.random.default_rng(7)
T=lambda d: np.arange(int(d*SR))/SR
def bp(x,lo,hi,o=2): return sosfilt(butter(o,[lo,hi],'band',fs=SR,output='sos'),x)
def lp(x,f,o=2): return sosfilt(butter(o,f,'low',fs=SR,output='sos'),x)
def hp(x,f,o=2): return sosfilt(butter(o,f,'high',fs=SR,output='sos'),x)
def N(d): return rng.standard_normal(int(d*SR))
def mix(L,parts):
    o=np.zeros(int(L*SR))
    for t,x,g in parts:
        i=int(t*SR); n=min(len(x),len(o)-i)
        if n>0: o[i:i+n]+=x[:n]*g
    return o
def room(x,size=.25,wet=.18,bright=6000):
    ir=N(size)*np.exp(-T(size)*(6.9/size)); ir=lp(ir,bright); ir/=np.sqrt((ir**2).sum()); y=np.concatenate([x,np.zeros(len(ir))]); return y+wet*fftconvolve(y,ir)[:len(y)]
def sat(x,d=1.4): return np.tanh(x*d)/np.tanh(d)
def save(n,x,vol=.9,br=64):
    x=x-np.mean(x); x=x/np.max(np.abs(x))*vol; k=int(.004*SR); x[-k*4:]*=np.linspace(1,0,k*4)
    e=np.nonzero(np.abs(x)>.0015)[0]; x=x[:e[-1]+1]
    raw=(x*32767).astype('<i2').tobytes(); subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar',str(SR),'-ac','1','-i','-','-codec:a','libmp3lame','-b:a',f'{br}k',f'sfx/{n}.mp3'],input=raw,check=True)
# ---- clay chip: short, inharmonic ceramic-like modes + a dry click
def chip(p=1.0,hard=1.0):
    d=.09; t=T(d); base=2350*p*rng.uniform(.93,1.08); y=np.zeros(len(t))
    for r,a,dec in ((1,.9,75),(1.52,.75,95),(2.31,.55,130),(3.17,.32,170),(4.4,.18,230)): y+=a*np.sin(2*np.pi*base*r*rng.uniform(.985,1.015)*t+rng.uniform(0,6))*np.exp(-t*dec*rng.uniform(.8,1.3))
    c=bp(N(d),2500,9000)*np.exp(-t*420)*1.6; low=np.sin(2*np.pi*rng.uniform(300,420)*t)*np.exp(-t*90)*.25
    return (y*.5+c*hard+low)*rng.uniform(.55,1)
def cascade(n,L,shape,p=1.0,thump=True):
    ps=[(shape(i/n)*L+rng.uniform(0,.012),chip(p*rng.uniform(.88,1.15)),rng.uniform(.35,1)) for i in range(n)]
    if thump: ps.append((0,lp(N(.12),240)*np.exp(-T(.12)*45)*6,.6))
    x=mix(L+.2,ps); slide=bp(N(L+.2),500,2600)*np.exp(-((T(L+.2)-L*.3)/(L*.4))**2)*.10; return x+slide[:len(x)]
for k in range(3): save(f'chip{k+1}',room(cascade(5+k,.17,lambda u:u**.8,1.0),.12,.12),.8)
save('chipall',room(cascade(70,1.25,lambda u:u**1.25*.95,.95),.3,.2),.95)
save('chipwin',room(cascade(85,1.5,lambda u:(u*.9+.08*np.sin(u*14)),1.04),.3,.2),.9)
# ---- knuckles on a padded table
def knock(): t=T(.16); return np.sin(2*np.pi*(128+40*np.exp(-t*60))*t)*np.exp(-t*38)+.5*np.sin(2*np.pi*286*t)*np.exp(-t*60)+bp(N(.16),700,2600)*np.exp(-t*190)*.8
save('check',room(mix(.45,[(0,knock(),.9),(.145,knock(),1)]),.18,.2),.85)
# ---- card slapped on felt: air, paper crack, table body
def slap(w=1): 
    t=T(.22); air=bp(N(.22),900,3800)*np.exp(-((t-.028)/.014)**2)*.35; h=np.maximum(0,t-.036)
    on=(t>.036); crack=hp(N(.22),2600)*np.exp(-h*210)*on*1.5; crack2=bp(N(.22),1200,5200)*np.exp(-h*85)*on*.7; body=(np.sin(2*np.pi*(150+60*np.exp(-h*50))*h)*np.exp(-h*34)*1.3+.4*np.sin(2*np.pi*312*h)*np.exp(-h*60))*on
    return air+crack+crack2+body*w
for k in range(3): save(f'slap{k+1}',room(sat(slap(.8+.2*k)),.14,.16),.95)
# ---- cards thrown in (fold / drop)
def flutter(L=.55,n=9):
    t=T(L); sw=bp(N(L),700,4200)*np.exp(-((t-.13)/.10)**2)*.8; ps=[(0,sw,1)]
    for i in range(n):
        s=slap(.35)[int(.03*SR):]; ps.append((.12+.035*i+rng.uniform(0,.02),s*np.exp(-np.arange(len(s))/SR*18),rng.uniform(.18,.5)*(1-i/n*.6)))
    ps.append((.17,bp(N(.35),1500,5000)*np.exp(-T(.35)*11),.18)); return mix(L+.1,ps)
save('fold',room(flutter(),.2,.2),.85); 
def whoosh(L=.8):
    t=T(L); x=N(L); y=np.zeros(len(t)); seg=512
    for i in range(0,len(t)-seg,seg//2):
        u=i/len(t); f=400+2600*np.sin(np.pi*u)**2; w=np.hanning(seg); y[i:i+seg]+=bp(x[i:i+seg],f*.6,min(18000,f*1.7),1)*w
    return y*np.sin(np.pi*np.clip(t/L,0,1))**1.5
save('drop',room(sat(mix(1.3,[(0,whoosh(.6),1.3),(.34,flutter(.5,13),1),(.42,np.sin(2*np.pi*(95*np.exp(-T(.6)*3)+38)*T(.6))*np.exp(-T(.6)*6),1.1)])),.5,.3),.95)
# ---- finish slot: deep impact + bell metal
def boom(L=1.8): t=T(L); ph=2*np.pi*np.cumsum(38+90*np.exp(-t*14))/SR; return np.sin(ph)*np.exp(-t*2.6)*1.3+lp(N(L),500)*np.exp(-t*14)*2+bp(N(L),1500,6000)*np.exp(-t*55)*.7
def bell(f,L=2,dec=2.4): t=T(L); return sum(a*np.sin(2*np.pi*f*r*t)*np.exp(-t*dec*q) for r,a,q in ((.5,.35,.6),(1,1,1),(1.19,.45,1.3),(1.5,.35,1.5),(2,.6,1.8),(2.52,.3,2.4),(3.01,.25,3),(4.1,.18,4)))
save('finish',room(sat(mix(2.4,[(0,boom(),1),(.01,bell(523),.18),(.01,bell(784),.12)])),1.1,.35),.95)
# ---- brass (additive with moving brightness) and dhol
def brass(f,L,v=1):
    t=T(L); env=np.minimum(1,t/.035)*np.minimum(1,np.maximum(0,(L-t)/.09)); vib=1+.004*np.sin(2*np.pi*5.4*t)*np.minimum(1,t/.25); ph=2*np.pi*np.cumsum(f*vib)/SR; y=0
    for k in range(1,15): y=y+np.sin(k*ph+.3*k)/k**1.05*np.exp(-k*(.10+.30*np.exp(-t*16)))
    return y*env*v
def dhol(lo=True):
    t=T(.42)
    if lo: return np.sin(2*np.pi*np.cumsum(62+58*np.exp(-t*26))/SR)*np.exp(-t*9)*1.5+bp(N(.42),200,1200)*np.exp(-t*60)
    return bp(N(.42),900,4200)*np.exp(-t*48)*1.3+np.sin(2*np.pi*335*t)*np.exp(-t*34)*.7+np.sin(2*np.pi*512*t)*np.exp(-t*45)*.35
C,E,G_,C2,E2,G2=261.63,329.63,392,523.25,659.25,784
def fanfare(big):
    p=[]; b=.155
    for i,ch in enumerate([(C,E,G_),(C,E,G_),(C,E,G_),(E,G_,C2)]): p+= [(i*b if i<3 else 3*b+.04,brass(f,b*.9 if i<3 else .42),.30) for f in ch]
    last=3*b+.55; p+=[(last-.12,brass(f,.13),.26) for f in (349.23,440,523.25)]+[(last+.05,brass(f,1.25 if big else .8),.34) for f in (C,G_,C2,E2,G2)]
    for i in range(18 if big else 12): p.append((i*b/1.0*.5+.0,dhol(i%4==0 or i%8==5),.75 if i%2==0 else .5))
    p+=[(last+.05,hp(N(1.3),5000)*np.exp(-T(1.3)*3.4),.30),(last+.05,boom(1),.5)]+[(last+.05+.07*k,bell(1046.5*2**(k*4/12),.9,5),.05) for k in range(5)]
    return mix(2.6 if big else 2.0,p)
save('fanfare',room(sat(fanfare(True),1.2),.9,.3),.92,96); save('smallwin',room(sat(fanfare(False),1.2),.6,.25),.85,80)
# ---- crowd: many voices through vowel formants, claps, whistles
def voice(L,f0,f1,vow,seed):
    r=np.random.default_rng(seed); t=T(L); u=t/L; f=f0+(f1-f0)*np.sin(np.pi*np.clip(u*1.15,0,1))**.8; f=f*(1+.012*np.sin(2*np.pi*r.uniform(4.5,6.5)*t+r.uniform(0,6))+.006*lp(r.standard_normal(len(t)),12)*8)
    ph=np.cumsum(f)/SR; src=(2*(ph%1)-1)*.8+hp(r.standard_normal(len(t)),1500)*.10; y=0
    for F,B,A in vow: y=y+sosfilt(butter(1,[max(80,F-B),F+B],'band',fs=SR,output='sos'),src)*A
    return y*np.minimum(1,t/r.uniform(.05,.16))*np.minimum(1,(L-t)/(L*.45))
YEH=((640,110,1),(1750,160,.75),(2600,220,.45),(3500,300,.25)); AH=((780,120,1),(1220,140,.7),(2700,220,.35)); OH=((480,90,1),(880,110,.55),(2500,220,.18))
def clap(): t=T(.05); return bp(N(.05),900,3200)*np.exp(-t*rng.uniform(110,190))*(1+.8*(t<.004))
def whistle(L=.75): t=T(L); f=2100+1100*np.sin(np.pi*np.clip(t/L*1.1,0,1))**2-500*(t>L*.7)*(t/L-.7)/.3; return (np.sin(2*np.pi*np.cumsum(f)/SR)+.05*hp(N(L),2000))*np.minimum(1,t/.03)*np.minimum(1,(L-t)/.08)
def crowd(L,nv,nc,nw):
    p=[]
    for i in range(nv):
        m=rng.random()<.6; f0=rng.uniform(150,235) if m else rng.uniform(270,390); p.append((rng.uniform(0,.35)+(rng.uniform(.6,1.6) if i%3==2 else 0),voice(rng.uniform(1.1,2.3),f0*.85,f0*rng.uniform(1.25,1.6),[YEH,AH][i%2],100+i),rng.uniform(.4,1)))
    for i in range(nc): p.append((.25+rng.beta(1.3,1.8)*(L-.6),clap(),rng.uniform(.5,1.5)))
    for i in range(nw): p.append((.35+.55*i+rng.uniform(0,.3),whistle(rng.uniform(.5,.8)),.16))
    return mix(L,p)
save('crowd',room(sat(crowd(3.4,26,230,3),1.1),.55,.35,5000),.9,80)
save('aww',room(sat(mix(1.7,[(rng.uniform(0,.12),voice(rng.uniform(.9,1.3),*(lambda f:(f*1.35,f*.8))(rng.uniform(140,300)),OH,300+i),rng.uniform(.4,1)) for i in range(13)]),1.1),.5,.3,4000),.7,64)
# ---- confetti cannon and crackle
def pop(): t=T(.35); return np.sin(2*np.pi*np.cumsum(70+260*np.exp(-t*40))/SR)*np.exp(-t*16)*1.4+N(.35)*np.exp(-t*70)*1.2
ck=[(.08+rng.beta(1.4,2.4)*2.4,hp(N(.02),3000)*np.exp(-T(.02)*rng.uniform(180,420)),rng.uniform(.15,.9)) for _ in range(240)]
save('fire',room(sat(mix(2.8,[(0,pop(),1.1),(.42,pop(),.8),(1.02,pop(),.9)]+ck)),.9,.35),.85,64)
# ---- coins
def coin(): t=T(.35); f=rng.uniform(3300,4700); return sum(a*np.sin(2*np.pi*f*r*t+rng.uniform(0,6))*np.exp(-t*d) for r,a,d in ((1,.8,14),(1.47,.6,18),(2.09,.5,24),(2.77,.25,34)))+hp(N(.35),5000)*np.exp(-t*500)
save('coins',room(mix(1.9,[(1.35*(i/60)**1.1+rng.uniform(0,.02),coin(),rng.uniform(.12,.5)) for i in range(60)]),.35,.2,9000),.7,64)
# ---- tension, joker shimmer, radio click (mic), your turn, street reveal, tick
def heart(L=2.6):
    t=T(L); p=[]
    for k in range(4):
        for d,g in ((0,1),(.19,.65)): p.append((.62*k+d,np.sin(2*np.pi*np.cumsum(44+34*np.exp(-T(.3)*28))/SR)*np.exp(-T(.3)*11),g*1.3))
    dr=lp((2*((np.cumsum(55+22*(t/L)**2)/SR)%1)-1),220+0)*.10*(t/L)**1.5+bp(N(L),900,3000)*.05*(t/L)**3; return mix(L,p+[(0,dr,1)])
save('heart',room(sat(heart()),.4,.2),.9,48)
sc=[1046.5,1318.5,1568,2093,2637,3136,4186]
save('joker',room(mix(1.7,[(.055*i,bell(f,1.2,4.5),.35) for i,f in enumerate(sc)]+[(rng.uniform(.1,.9),bell(rng.choice(sc)*2,.5,9),.05) for _ in range(26)]),.9,.4,9000),.7,64)
def click(): return bp(N(.02),1200,6000)*np.exp(-T(.02)*300)
def rad(fs): return bp(mix(.34,[(0,click(),1.6)]+[(.045+.085*i,np.sign(np.sin(2*np.pi*f*T(.075)))*.35*np.minimum(1,T(.075)/.004)*np.minimum(1,(.075-T(.075))/.006),1) for i,f in enumerate(fs)]+[(.02+.085*len(fs)+.04,N(.07)*np.exp(-T(.07)*30),.35)]),450,3300)
save('micon',rad((1180,1570)),.6,48); save('micoff',rad((1570,1050)),.5,48)
save('turn',room(mix(1.1,[(0,bell(880,1,5),.6),(.13,bell(1318.5,1,4.5),.6)]),.4,.25),.7,48)
t=T(.6); save('street',room(mix(.9,[(0,whoosh(.28),.9),(.17,slap(.9),.9)]),.25,.2),.85)
save('tick',room(mix(.12,[(0,bp(N(.03),1800,5200)*np.exp(-T(.03)*260),1),(0,np.sin(2*np.pi*1450*T(.05))*np.exp(-T(.05)*110),.5)]),.06,.1),.6,48)
