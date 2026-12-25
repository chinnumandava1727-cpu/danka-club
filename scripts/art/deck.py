import asyncio, base64, math
from playwright.async_api import async_playwright
W,H=180,252
# Five decks: python deck.py <look>. Faces are drawn here; the back pictures come from OpenArt (/home/claude/oa/foil-<look>.png).
import sys,io
from PIL import Image as PI
look=sys.argv[1]
K={'midnight':dict(paper=('#FFFFFF','#F1F2F7'),red=('#EA2E44','#C0142B'),blk=('#26304F','#0B1128'),art='gold',pan=(('#1D3C86','#0C1C49'),('#A81C32','#5C0A19'))),
 'maroon':dict(paper=('#FFFDF8','#F7EFE2'),red=('#D41B36','#9C0D22'),blk=('#2B2222','#0E0A0A'),art='line',pan=(('#33262A','#120B0D'),('#A3152B','#5A0A18'))),
 'lotus':dict(paper=('#FBF8FF','#EDE4FB'),red=('#EC2F8C','#B3106A'),blk=('#4B2FA8','#22105E'),art='chess',pan=None),
 'sunset':dict(paper=('#FFFDF9','#FBF0E2'),red=('#E8401F','#BC2805'),blk=('#33271F','#120D09'),art='gold',big=1,pan=(('#5B4030','#2A1A10'),('#CC5F34','#8A3315'))),
 'onyx':dict(paper=('#1B1C21','#08080A'),red=('#FF6272','#F2384B'),blk=('#FFFFFF','#C6CEDD'),art='tux',pan=None)}[look]
im=PI.open(f'/home/claude/oa/back-{look}.png').convert('RGB')
im=im.crop((14,14,im.width-14,im.height-14)); w=int(im.height*5/7); im=im.crop(((im.width-w)//2,0,(im.width-w)//2+w,im.height)).resize((486,680),PI.LANCZOS); bio=io.BytesIO(); im.save(bio,'PNG'); BACK=base64.b64encode(bio.getvalue()).decode()
f=lambda p: base64.b64encode(open(p,'rb').read()).decode()
F1=f('node_modules/@fontsource/outfit/files/outfit-latin-700-normal.woff2'); F2=f('node_modules/@fontsource/outfit/files/outfit-latin-600-normal.woff2')
SU=['M50 4C58 20 92 38 92 62c0 13-10 21-21 21-8 0-14-4-17-9 1 10 5 17 13 23H33c8-6 12-13 13-23-3 5-9 9-17 9C18 83 8 75 8 62 8 38 42 20 50 4z',
 'M50 93C22 69 4 53 4 31 4 16 15 6 28 6c10 0 18 6 22 15 4-9 12-15 22-15 13 0 24 10 24 25 0 22-18 38-46 62z',
 'M50 3C60 20 74 36 88 50 74 64 60 80 50 97 40 80 26 64 12 50 26 36 40 20 50 3z',
 'M50 6a21 21 0 0 1 17.500 32.600A21 21 0 1 1 54.500 67c1 12 5 21 14 29H31.500c9-8 13-17 14-29A21 21 0 1 1 32.500 38.600 21 21 0 0 1 50 6z']
RED,BLK=K['red'][1] if look!='onyx' else K['red'][0],K['blk'][1] if look!='onyx' else K['blk'][0]
def suit(s,cx,cy,sz,flip=False,fill=None,extra=''):
    g=f'url(#{"rg" if s in(1,2) else "kg"})' if fill is None else fill
    return f'<g transform="translate({cx} {cy}) rotate({180 if flip else 0}) scale({sz/100}) translate(-50 -50)" {extra}><path d="{SU[s]}" fill="{g}"/></g>'
R='A23456789TJQK'
lx,cx,rx=62,97,132; 
P={2:[(cx,58),(cx,194)],3:[(cx,58),(cx,126),(cx,194)],4:[(lx,58),(rx,58),(lx,194),(rx,194)],5:[(lx,58),(rx,58),(cx,126),(lx,194),(rx,194)],6:[(lx,58),(rx,58),(lx,126),(rx,126),(lx,194),(rx,194)],
 7:[(lx,58),(rx,58),(cx,92),(lx,126),(rx,126),(lx,194),(rx,194)],8:[(lx,58),(rx,58),(cx,92),(lx,126),(rx,126),(cx,160),(lx,194),(rx,194)],
 9:[(lx,50),(rx,50),(lx,100),(rx,100),(cx,126),(lx,152),(rx,152),(lx,202),(rx,202)],10:[(lx,50),(rx,50),(cx,75),(lx,100),(rx,100),(lx,152),(rx,152),(cx,177),(lx,202),(rx,202)]}
def b64(im,fmt='PNG',**k):
    bio=io.BytesIO(); im.save(bio,fmt,**k); return base64.b64encode(bio.getvalue()).decode()
OA='/home/claude/oa/'
import numpy as np
def art(r,w,h,cy=.5,zoom=1.0,mask=False):  # the court picture, cropped to w x h (at 2x); mask = only the gold, see-through elsewhere
    im=PI.open(f"{OA}{K['art']}-{r}.png").convert('RGB'); W0=im.width; cw=W0/zoom; ch=cw*h/w
    if ch>W0: ch=W0; cw=ch*w/h
    y0=int((W0-ch)*cy); im=im.crop((int((W0-cw)/2),y0,int((W0+cw)/2),int(y0+ch))).resize((int(w*2),int(h*2)),PI.LANCZOS)
    if mask:
        a=np.asarray(im).astype(float); m=np.clip((a[...,1]-(60 if K['art']=='gold' else 28))/70,0,1) if K['art']=='gold' else np.clip((a[...,1]-32)/60,0,1)
        if K['art']=='gold': m=np.clip((a[...,0]-38)/55,0,1)
        im=im.convert('RGBA'); im.putalpha(PI.fromarray((m*255).astype('uint8')))
    elif K['art']=='chess':
        a=np.asarray(im).astype(float); bg=a[4:30,4:30].reshape(-1,3).mean(0); im=PI.fromarray((a*(258/bg)).clip(0,255).astype('uint8'))
    return b64(im)
def court(r,s):
    red=s in(1,2); big=K.get('big'); u=f'{r}{s}'
    if K['pan']:
        x,y,w,h=(58,100,114,144) if big else (50,8,122,236); c1,c2=K['pan'][red]
        aw=w-(8 if big else 10); ay=y+(h-aw)/2-(0 if big else 6); a=art(r,aw,aw,cy=.3,zoom=1.32 if K['art']=='line' else 1.0,mask=True)
        o=f'<linearGradient id="p{u}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></linearGradient><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="15" fill="url(#p{u})"/><image href="data:image/png;base64,{a}" x="{x+4 if big else x+5}" y="{ay}" width="{aw}" height="{aw}"/><rect x="{x+3.500}" y="{y+3.500}" width="{w-7}" height="{h-7}" rx="12" fill="none" stroke="url(#foil)" stroke-width="1.600"/>'
        if not big: o+=suit(s,x+w/2,y+30,22,fill='url(#foil)')+suit(s,x+w/2,y+h-30,22,True,fill='url(#foil)')
        return o
    if K['art']=='tux':
        x,y,w,h=30,12,146,234; a=art(r,w,h,cy=0,zoom=1.0)
        return f'<clipPath id="c{u}"><path d="M30 4H160a16 16 0 0 1 16 16V232a16 16 0 0 1-16 16H30Z"/></clipPath><linearGradient id="fd{u}" x1="0" x2="1"><stop offset="0" stop-color="#101114"/><stop offset=".26" stop-color="#101114" stop-opacity="0"/></linearGradient><g clip-path="url(#c{u})" style="mix-blend-mode:screen"><image href="data:image/png;base64,{a}" x="{x}" y="{y}" width="{w}" height="{h}"/></g>'
    x,y,w,h=48,10,118,232; a=art(r,w,h)
    return f'<image style="mix-blend-mode:multiply" href="data:image/png;base64,{a}" x="{x}" y="{y}" width="{w}" height="{h}"/>'
def ring(cx,cy,d): r=d/2; return f'<g fill="none" stroke="url(#foil)"><circle cx="{cx}" cy="{cy}" r="{r}" stroke-width="2.200"/><circle cx="{cx}" cy="{cy}" r="{r-6}" stroke-width="1"/>'+''.join(f'<path d="M{cx+math.sin(a)*(r+4):.1f} {cy-math.cos(a)*(r+4):.1f}L{cx+math.sin(a)*(r+(16 if k%6==0 else 9)):.1f} {cy-math.cos(a)*(r+(16 if k%6==0 else 9)):.1f}" stroke-width="{2 if k%6==0 else 1.2}"/>' for k,a in ((k,math.tau*k/24) for k in range(24)))+'</g>'
def idx(r,s):
    t='10' if r=='T' else r; c=RED if s in(1,2) else BLK; big=K.get('big')
    fs=80 if big else 55; x=37 if big else 30; tl=f'textLength="{56 if big else 41}" lengthAdjust="spacingAndGlyphs"' if t=='10' else ''
    return f'<text x="{x}" y="{69 if big else 51}" text-anchor="middle" font-family="RS" font-weight="700" font-size="{fs}" fill="{c}" {tl}>{t}</text>'+suit(s,x,101 if big else 75,48 if big else 33)
def face(r,s):
    n=R.index(r)+1; b=''; big=K.get('big')
    if n==1: b=ring(106,132,96)+suit(s,106,131,54)
    elif n<=10: b=''.join(suit(s,x+6,y,37 if n<9 else 34,y>127) for x,y in P[n])
    else: b=court(r,s)
    if big:
        b=ring(112,174,92)+suit(s,112,173,52) if n==1 else suit(s,118,178,104) if n<=10 else court(r,s)
        return b+idx(r,s)
    small=f'<g transform="rotate(180 {W/2} {H/2})">'+(suit(s,20,22,20) if n<=10 else '')+'</g>'
    fr='' if 1 else f'<rect x="4.500" y="4.500" width="171" height="243" rx="11" fill="none" stroke="url(#foil)" stroke-width="1.600"/>' if n<=10 else ''
    return fr+b+idx(r,s)+small
def joker(col):
    x,y,w,h=50,8,122,236; P1=K['pan'] or ((('#5A2FB4','#2A0F66'),('#D02C86','#6E0C48')) if look=='lotus' else (('#2C2F38','#0E0F13'),('#7A1526','#30060E'))); c1,c2=P1[col]; tc=(K['red'][1] if col else K['blk'][1]) if look!='onyx' else (K['red'][0] if col else K['blk'][0])
    dia=''.join(f'<path d="M{x+a*24.4+12.2} {y+b*39.3}l12.2 19.7-12.2 19.7-12.2-19.7z"/>' for a in range(5) for b in range(6))
    cap='<g transform="translate(111 132) scale(.86)" stroke="#4A2C08" stroke-width="1.500" stroke-linejoin="round"><path d="M0 14L-16 -26 -30 14ZM0 14L16 -26 30 14Z" fill="#B9822A"/><path d="M-30 14L-16 -26 -34 -40 -52 -8 -58 -36 -44 -56 -22 -50 -16 -26Z" fill="url(#foil)"/><path d="M30 14L16 -26 34 -40 52 -8 58 -36 44 -56 22 -50 16 -26Z" fill="url(#foil)"/><path d="M0 14L-16 -26 0 -74 16 -26Z" fill="#FBE7A6"/><path d="M0 14V-74L16 -26Z" fill="#D9A441"/><circle cx="-55" cy="-3" r="7" fill="url(#gg)"/><circle cx="55" cy="-3" r="7" fill="url(#gg)"/><circle cx="0" cy="-81" r="7" fill="url(#gg)"/><path d="M-34 14H34L30 32H-30Z" fill="url(#foil)"/></g>'
    ltr=''.join(f'<text x="25" y="{38+i*26}" text-anchor="middle" font-family="RS" font-weight="700" font-size="27" fill="{tc}">{ch}</text>' for i,ch in enumerate('JOKER'))
    return f'<linearGradient id="jp{col}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></linearGradient><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="15" fill="url(#jp{col})"/><g fill="none" stroke="#FFE3A0" stroke-opacity=".16">{dia}</g>{cap}<rect x="{x+3.500}" y="{y+3.500}" width="{w-7}" height="{h-7}" rx="12" fill="none" stroke="url(#foil)" stroke-width="1.600"/>'+ltr
def back(a,b,g):
    return f'<clipPath id="bc{a}"><rect x="8" y="8" width="164" height="236" rx="15"/></clipPath><g clip-path="url(#bc{a})"><image href="data:image/png;base64,{BACK}" x="6" y="8" width="168" height="236" preserveAspectRatio="none"/></g><rect x="8" y="8" width="164" height="236" rx="15" fill="none" stroke="url(#foil)" stroke-width="2.600"/>'
defs='''<linearGradient id="foil" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9A6A1E"/><stop offset=".22" stop-color="#F9E7A0"/><stop offset=".45" stop-color="#B9822A"/><stop offset=".68" stop-color="#FFF3BF"/><stop offset="1" stop-color="#8E5E17"/></linearGradient><linearGradient id="rg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="R0"/><stop offset="1" stop-color="R1"/></linearGradient><linearGradient id="kg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="B0"/><stop offset="1" stop-color="B1"/></linearGradient><radialGradient id="gg" cx=".35" cy=".3"><stop offset="0" stop-color="#FFF0B8"/><stop offset="1" stop-color="#C98C22"/></radialGradient><linearGradient id="jg0" x1="0" x2="1"><stop offset="0" stop-color="#5E2AA8"/><stop offset="1" stop-color="#B3122B"/></linearGradient><linearGradient id="jg1" x1="0" x2="1"><stop offset="0" stop-color="#B3122B"/><stop offset="1" stop-color="#1D4E9A"/></linearGradient><linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="P0"/><stop offset="1" stop-color="P1"/></linearGradient><linearGradient id="bkr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A3152C"/><stop offset="1" stop-color="#5E0A1A"/></linearGradient><linearGradient id="bkp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1F3F86"/><stop offset="1" stop-color="#0B1B43"/></linearGradient>'''
def card(x,y,inner): return f'<g transform="translate({x*W} {y*H})"><rect x="1.500" y="1.500" width="{W-3}" height="{H-3}" rx="21" fill="url(#paper)" stroke="url(#foil)" stroke-width="2"/>{inner}</g>'
o=[card(i,s,face(r,s)) for s in range(4) for i,r in enumerate(R)]+[card(0,4,joker(0)),card(1,4,joker(1)),card(2,4,back('r','',''))]
svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="{13*W}" height="{5*H}"><defs>{defs}</defs>{"".join(o)}</svg>'
for k,v in zip(('R0','R1','B0','B1','P0','P1'),K['red']+K['blk']+K['paper']): svg=svg.replace(f'stop-color="{k}"',f'stop-color="{v}"')
html=f'<style>@font-face{{font-family:RS;src:url(data:font/woff2;base64,{F1})}}@font-face{{font-family:CZ;src:url(data:font/woff2;base64,{F2})}}body{{margin:0;background:transparent}}</style>{svg}'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); g=await b.new_page(viewport={'width':13*W,'height':5*H}); await g.set_content(html); await g.evaluate('document.fonts.ready'); await g.wait_for_timeout(300); await g.screenshot(path=f'deck-{look}.png',omit_background=True); await b.close()
asyncio.run(main())
