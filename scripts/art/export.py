# Turns the finished table renders, decks and cloths into the small files the app loads (app/public/art).
import os,sys
from PIL import Image, ImageEnhance, ImageFilter, ImageDraw
import numpy as np
A='/home/claude/art/'; O='/home/claude/danka-club/app/public/art/'; OA='/home/claude/oa/'
L=['midnight','maroon','lotus','sunset','onyx']
def deck(l):
    d=Image.open(A+f'cards/deck-{l}.png').convert('RGBA'); d.save(O+f'deck-{l}.webp',quality=84,method=6,alpha_quality=90); return d
C='A23456789TJQK'
def card(d,i):
    c,r=(2,4) if i=='back' else (C.index(i[0]),'shdc'.index(i[1])); return d.crop((c*180,r*252,(c+1)*180,(r+1)*252))
def fan(size,items,w,cx,cy,spread,gap):
    b=Image.new('RGBA',size); n=len(items)
    for k,im in enumerate(items):
        a=(k-(n-1)/2)*spread; im=im.resize((w,int(w*1.4)),Image.LANCZOS); p=Image.new('RGBA',(w*3,w*3)); p.paste(im,(w,int(w*.8))); im=p.rotate(-a,Image.BICUBIC,center=(w*1.5,w*2.6))
        sh=Image.new('RGBA',im.size,(0,0,0,0)); sh.putalpha(im.getchannel('A').filter(ImageFilter.GaussianBlur(w*.05)).point(lambda v:int(v*.55)))
        x,y=int(cx-w*1.5+(k-(n-1)/2)*gap),int(cy-w*1.5)
        for q,dx,dy in((sh,2,int(w*.05)),(im,0,0)):
            t=Image.new('RGBA',size); t.paste(q,(x+dx,y+dy)); b.alpha_composite(t)
    return b
for l in L:
    d=deck(l); fan((560,320),[card(d,'back'),card(d,'As'),card(d,'Kh'),card(d,'Qc'),card(d,'7d')],132,280,182,9,62).save(O+f'pick-deck-{l}.webp',quality=82,method=6)
    for g in('rummy','poker','danka'):
        p=A+f'looks/{g}-{l}.png'
        if os.path.exists(p):
            t=Image.open(p).convert('RGB'); sa,br={'maroon':(.86,.84),'sunset':(.76,.88),'midnight':(.88,.95),'lotus':(.9,.96)}.get(l,(1,1)); t=ImageEnhance.Brightness(ImageEnhance.Color(t).enhance(sa)).enhance(br) 
            # quiet the hall towards the edges, so names and buttons stay easy to read
            w,h=t.size; yy,xx=np.mgrid[0:h,0:w]; r=np.sqrt(((xx-w/2)/(w*.62))**2+((yy-h*(.4 if g=='danka' else .46))/(h*(.62 if g=='danka' else .72)))**2); v=np.clip(1.06-.62*np.clip(r-.55,0,1),.42,1)[...,None]
            v=v*(np.clip(1-(yy/h-.60)/.10*.62,.38,1)[...,None] if g=='danka' else 1); t=Image.fromarray((np.asarray(t)*v).clip(0,255).astype('uint8')); t.save(O+f'{g}-{l}.webp',quality=80,method=6)
            if g=='rummy': t.crop((60,0,t.width-60,t.height)).resize((640,326),Image.LANCZOS).save(O+f'pick-table-{l}.webp',quality=80,method=6)
