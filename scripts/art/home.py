# The four game pictures on the first page, built from the finished tables, decks and chips.
from PIL import Image, ImageFilter, ImageEnhance, ImageDraw, ImageChops
import numpy as np
A='/home/claude/art/'; O='/home/claude/danka-club/app/public/art/'
chips=Image.open(A+'coins.png').convert('RGBA'); D={l:Image.open(A+f'cards/deck-{l}.png').convert('RGBA') for l in('midnight','maroon','lotus','sunset','onyx')}
C='A23456789TJQK'
def card(l,i):
    c,r=(int(i[1]),4) if i[0]=='X' else (C.index(i[0]),'shdc'.index(i[1])); return D[l].crop((c*180,r*252,(c+1)*180,(r+1)*252))
W,H=720,560
def put(b,im,x,y): L=Image.new('RGBA',b.size); L.paste(im,(int(x),int(y))); b.alpha_composite(L)
def fan(b,l,ids,cx,cy,w,spread,gap):
    n=len(ids)
    for k,i in enumerate(ids):
        a=(k-(n-1)/2)*spread; im=card(l,i).resize((w,int(w*1.4)),Image.LANCZOS); P=w*3; pad=Image.new('RGBA',(P,P)); pad.paste(im,(w,int(w*.8))); im=pad.rotate(-a,Image.BICUBIC,center=(w*1.5,w*2.8))
        al=im.getchannel('A'); x=cx-w*1.5+(k-(n-1)/2)*gap; y=cy-w*1.5
        for blur,dy,o in((20,26,.55),(5,6,.5)): sh=Image.new('RGBA',im.size,(0,0,0,0)); sh.putalpha(al.filter(ImageFilter.GaussianBlur(blur)).point(lambda v:int(v*o))); put(b,sh,x,y+dy)
        put(b,im,x,y)
def stack(b,c,n,x,y,s):
    im=chips.crop((c*192,0,(c+1)*192,168)).resize((s,int(s*.875)),Image.LANCZOS); sh=Image.new('RGBA',(s*2,s*2)); ImageDraw.Draw(sh).ellipse((s*.4,s*.75,s*1.7,s*1.5),fill=(0,0,0,170)); put(b,sh.filter(ImageFilter.GaussianBlur(s*.1)),x-s*.45,y-s*.55)
    for k in range(n): put(b,im,x,y-k*s*.155)
for g,l,dk,ids,glow in (('danka','midnight','midnight',['As','Kh','Qc'],(90,140,255)),('leastcount','onyx','onyx',['X1','Ah','2s'],(150,200,255)),('rummy','lotus','lotus',['Th','Jh','Qh','Kh'],(190,120,255)),('poker','maroon','maroon',['Ah','Kh'],(255,120,100))):
    t=ImageEnhance.Color(Image.open(A+f'looks/rummy-{l}.png').convert('RGB')).enhance(.88); s=1.5*W/t.width; t=t.resize((int(t.width*s),int(t.height*s)),Image.LANCZOS); x=(t.width-W)//2; y=0
    b=Image.new('RGB',(W,H),(6,7,11)); b.paste(t.crop((x,y,x+W,min(t.height,H))),(0,40)); b=b.filter(ImageFilter.GaussianBlur(1.6))
    yy,xx=np.mgrid[0:H,0:W]; r=np.sqrt(((xx-W/2)/(W*.6))**2+((yy-H*.44)/(H*.62))**2); a=np.asarray(b)*np.clip(1.15-.95*r,.1,1.1)[...,None]
    q=np.clip(1-np.sqrt(((xx-W/2)/300)**2+((yy-230)/220)**2),0,1)[...,None]**1.4; a=a+np.array(glow)*q*.42
    b=Image.fromarray(a.clip(0,255).astype('uint8')).convert('RGBA')
    if g in('poker','danka'): stack(b,1,7,92,372,92); stack(b,2 if g=='poker' else 3,4,168,404,92); stack(b,5,5,540,376,92)
    n=len(ids); fan(b,dk,ids,W//2,268,{2:182,3:160,4:142}[n],{2:14,3:12,4:10}[n],{2:84,3:56,4:41}[n])
    b.convert('RGB').save(O+f'home-{g}.webp',quality=84,method=6)
ims=[Image.open(O+f'home-{g}.webp') for g in('danka','leastcount','rummy','poker')]; s=Image.new('RGB',(1440,1120)); [s.paste(i,((k%2)*720,(k//2)*560)) for k,i in enumerate(ims)]; s.resize((1000,778)).save(A+'home.jpg')
