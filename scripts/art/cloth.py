# The five printed cloths, drawn as clean vector art: python cloth.py  ->  cloth/<look>.png (3400x1800) and cloth/<look>-up.png (1700x3400)
import math, asyncio
from playwright.async_api import async_playwright
def P(r,a): return (r*math.sin(a),-r*math.cos(a))
def poly(pts,**k): return '<polygon points="'+' '.join(f'{x:.1f},{y:.1f}' for x,y in pts)+'" '+' '.join(f'{a.replace("_","-")}="{v}"' for a,v in k.items())+'/>'
def ln(a,b,w=3): return f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}" stroke-width="{w}"/>'
def ring(r,w=3,dash=''): return f'<circle r="{r}" fill="none" stroke-width="{w}" {f"stroke-dasharray={chr(34)}{dash}{chr(34)}" if dash else ""}/>'
T=math.tau
def star():
    o=ring(430,5)+ring(408,2)+ring(300,2)
    for i in range(72): o+=ln(P(372,T*i/72),P(396 if i%9 else 352,T*i/72),4 if i%9==0 else 2)
    for n,R,r in((8,255,96),):
        for i in range(n):
            R2=R*(1.28 if i%2==0 else .8); a=T*i/n; t=P(R2,a); l=P(r,a-T/n/2); q=P(r,a+T/n/2)
            o+=poly([(0,0),l,t],fill='currentColor',fill_opacity='.85',stroke_width=2)+poly([(0,0),t,q],fill='currentColor',fill_opacity='.18',stroke_width=2)
    return o
def ruby():
    o=ring(436,3); n=8; A=[P(400,T*i/16) for i in range(16)]; B=[P(300,T*(i+.5)/8) for i in range(8)]; C=[P(200,T*i/8) for i in range(8)]
    o+=poly(A,fill='none',stroke_width=6)+poly(C,fill='currentColor',fill_opacity='.16',stroke_width=5)
    for i in range(8):
        o+=ln(C[i],B[i],3)+ln(C[(i+1)%8],B[i],3)+ln(C[i],A[2*i],3)+ln(B[i],A[2*i],3)+ln(B[i],A[(2*i+1)],3)+ln(B[i],A[(2*i+2)%16],3)
        o+=poly([C[i],C[(i+1)%8],B[i]],fill='currentColor',fill_opacity='.45' if i%2 else '.2',stroke_width=3)
    return o
def orbit():
    o=''
    for k in range(12): o+=poly([P(400,T*i/6+k*T/72) for i in range(6)],fill='none',stroke_width=2.5)
    for k in range(6): o+=poly([P(215,T*i/6+k*T/36) for i in range(6)],fill='none',stroke_width=2.5)
    return o+ring(436,4)+poly([P(110,T*i/6) for i in range(6)],fill='none',stroke_width=5)
def sun():
    o=ring(92,6)+f'<circle r="70" fill="currentColor" fill-opacity=".8"/>'+ring(436,3)
    for i in range(48):
        a=T*i/48; R=(400,250,330,250)[i%4]; w=(.030,.012,.020,.012)[i%4]; o+=poly([P(116,a-w*1.3),P(R,a-w*.7),P(R+22,a),P(R,a+w*.7),P(116,a+w*1.3)],fill='currentColor',fill_opacity=('.85','.35','.5','.35')[i%4],stroke_width=1)
    return o
def spade():
    t=(0,-330); L=[(-120,-190),(-255,-40),(-285,90),(-205,200),(-90,190),(0,110)]; o=ring(436,4)+ring(418,1.5)
    c=[(0,-120),(0,20),(-140,60)]; F=[(t,L[0],c[0]),(L[0],L[1],c[0]),(L[1],c[2],c[0]),(L[1],L[2],c[2]),(L[2],L[3],c[2]),(L[3],L[4],c[2]),(L[4],L[5],c[2]),(c[2],L[5],c[1]),(c[2],c[1],c[0]),((0,110),(-34,240),(-110,300)),((0,110),(-110,300),(0,300))]
    op=[.8,.4,.62,.28,.5,.22,.7,.35,.15,.5,.75]
    for s in(1,-1):
        for f,q in zip(F,op): o+=poly([(x*s,y) for x,y in f],fill='currentColor',fill_opacity=q if s==1 else min(.9,q*.55+.05),stroke_width=3)
    return o
def pat(kind):
    return {'dots':('120','120','<path d="M60 50l10 10-10 10-10-10zM0 -10l10 10-10 10-10-10zM120 -10l10 10-10 10-10-10zM0 110l10 10-10 10-10-10zM120 110l10 10-10 10-10-10z" fill="currentColor"/>'),
     'lattice':('130','130','<path d="M0 65L65 0L130 65L65 130Z" fill="none" stroke-width="2.5"/>'),
     'hex':('156','270','<path d="M78 0V45L156 90V180L78 225V270M78 45L0 90V180L78 225" fill="none" stroke-width="2.500"/>'),
     'scale':('160','80','<path d="M0 80A80 80 0 0 1 160 80M27 80A53 53 0 0 1 133 80M-80 40A80 80 0 0 1 80 40M80 40A80 80 0 0 1 240 40M-53 40A53 53 0 0 1 53 40M107 40A53 53 0 0 1 213 40" fill="none" stroke-width="2.200"/>'),
     'chev':('110','64','<path d="M0 40L55 8L110 40M0 72L55 40L110 72" fill="none" stroke-width="2.500"/>')}[kind]
D={'midnight':('#24489A','#081438','#F0CB7C',star,'dots',.2),'maroon':('#A3152B','#3A040C','#F3C77A',ruby,'lattice',.17),'lotus':('#6A34B8','#1E0842','#E9C9FF',orbit,'hex',.17),'sunset':('#B8703E','#4C220B','#FFE3B0',sun,'scale',.17),'onyx':('#3C4049','#0D0E12','#DDE4F2',spade,'chev',.15)}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        for l,(c1,c2,g,em,pt,po) in D.items():
            for up,(W,H) in ((0,(3400,1800)),(1,(1700,3400))):
                w,h,d=pat(pt); s=1.0 if not up else .98
                svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" style="display:block;color:{g}"><defs><radialGradient id="b" cx=".5" cy=".5" r=".62"><stop offset="0" stop-color="{c1}"/><stop offset="1" stop-color="{c2}"/></radialGradient><radialGradient id="f" cx=".5" cy=".5" r=".5" gradientTransform="translate(.5 .5) scale({"1 1" }) translate(-.5 -.5)"><stop offset=".3" stop-color="#000"/><stop offset=".55" stop-color="#fff"/></radialGradient><mask id="m"><rect width="{W}" height="{H}" fill="#fff"/><circle cx="{W/2}" cy="{H/2}" r="{640*s}" fill="url(#f2)"/></mask><radialGradient id="f2"><stop offset=".74" stop-color="#000"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient><pattern id="p" width="{w}" height="{h}" patternUnits="userSpaceOnUse" patternTransform="translate({W/2} {H/2})"><g stroke="{g}">{d}</g></pattern></defs><rect width="{W}" height="{H}" fill="url(#b)"/><g stroke="{g}" opacity="{po}" mask="url(#m)"><rect width="{W}" height="{H}" fill="url(#p)" stroke="none"/></g><g transform="translate({W/2} {H/2}) scale({s*(.86 if not up else .78)})" stroke="{g}" stroke-linejoin="round" opacity=".27">{em()}</g></svg>'
                pg=await b.new_page(viewport={'width':W,'height':H}); await pg.set_content(f'<style>body{{margin:0}}</style>{svg}'); await pg.screenshot(path=f'cloth/{l}{"-up" if up else ""}.png'); await pg.close()
        await b.close()
asyncio.run(main())
