import asyncio, base64, math
from playwright.async_api import async_playwright
W,H=180,252
f=lambda p: base64.b64encode(open(p,'rb').read()).decode()
F1=f('node_modules/@fontsource/roboto-slab/files/roboto-slab-latin-700-normal.woff2'); F2=f('node_modules/@fontsource/cinzel/files/cinzel-latin-700-normal.woff2')
SU=['M50 4C58 20 92 38 92 62c0 13-10 21-21 21-8 0-14-4-17-9 1 10 5 17 13 23H33c8-6 12-13 13-23-3 5-9 9-17 9C18 83 8 75 8 62 8 38 42 20 50 4z',
 'M50 93C22 69 4 53 4 31 4 16 15 6 28 6c10 0 18 6 22 15 4-9 12-15 22-15 13 0 24 10 24 25 0 22-18 38-46 62z',
 'M50 3C60 20 74 36 88 50 74 64 60 80 50 97 40 80 26 64 12 50 26 36 40 20 50 3z',
 'M50 6a21 21 0 0 1 17.500 32.600A21 21 0 1 1 54.500 67c1 12 5 21 14 29H31.500c9-8 13-17 14-29A21 21 0 1 1 32.500 38.600 21 21 0 0 1 50 6z']
RED,BLK='#C9162B','#15161C'
def suit(s,cx,cy,sz,flip=False,fill=None,extra=''):
    g=f'url(#{"rg" if s in(1,2) else "kg"})' if fill is None else fill
    return f'<g transform="translate({cx} {cy}) rotate({180 if flip else 0}) scale({sz/100}) translate(-50 -50)" {extra}><path d="{SU[s]}" fill="{g}"/></g>'
R='A23456789TJQK'
lx,cx,rx=62,97,132; 
P={2:[(cx,58),(cx,194)],3:[(cx,58),(cx,126),(cx,194)],4:[(lx,58),(rx,58),(lx,194),(rx,194)],5:[(lx,58),(rx,58),(cx,126),(lx,194),(rx,194)],6:[(lx,58),(rx,58),(lx,126),(rx,126),(lx,194),(rx,194)],
 7:[(lx,58),(rx,58),(cx,92),(lx,126),(rx,126),(lx,194),(rx,194)],8:[(lx,58),(rx,58),(cx,92),(lx,126),(rx,126),(cx,160),(lx,194),(rx,194)],
 9:[(lx,50),(rx,50),(lx,100),(rx,100),(cx,126),(lx,152),(rx,152),(lx,202),(rx,202)],10:[(lx,50),(rx,50),(cx,75),(lx,100),(rx,100),(lx,152),(rx,152),(cx,177),(lx,202),(rx,202)]}
def court(r,s):
    red=s in(1,2); A,B,G='#B5152A','#17356F','#DDA63A'; m=A if red else B; o=B if red else A; sk='#F3D3B4'; ink='#1B1420'; hair={'K':'#6E4A22','Q':'#3A2314','J':'#8A5A24'}[r]
    # one half, drawn above y=0 (centre line); the other half is the same turned round
    h=[]
    h.append(f'<path d="M-52 0L-52 -26C-46 -46 -24 -52 0 -52S46 -46 52 -26L52 0Z" fill="{m}" stroke="{ink}" stroke-width="1.6"/>')
    for i in range(-3,4): h.append(f'<path d="M{i*16-8} 0l8 -11 8 11z" fill="{G}" stroke="{ink}" stroke-width=".7"/>')
    h.append(f'<path d="M-52 -26C-40 -22 -26 -20 -15 -46L-9 -50 0 -22 9 -50 15 -46C26 -20 40 -22 52 -26L52 -18C34 -12 18 -10 0 -13S-34 -12 -52 -18Z" fill="{G}" stroke="{ink}" stroke-width="1.2"/>')
    h.append(f'<path d="M-9 -50L0 -20 9 -50Z" fill="#FFF8E8" stroke="{ink}" stroke-width="1"/>')
    for x,y in((-34,-34),(34,-34),(-42,-9),(42,-9),(-20,-7),(20,-7),(0,-6)): h.append(f'<circle cx="{x}" cy="{y}" r="2.600" fill="{o}" stroke="{G}" stroke-width="1"/>')
    if r=='Q': h.append(f'<path d="M-19 -78C-27 -60 -25 -42 -15 -38L-9 -52M19 -78C27 -60 25 -42 15 -38L9 -52" fill="{hair}" stroke="{ink}" stroke-width="1.200"/>')
    elif r=='K': h.append(f'<path d="M-16 -80C-22 -68 -21 -56 -14 -52M16 -80C22 -68 21 -56 14 -52" fill="none" stroke="{hair}" stroke-width="7" stroke-linecap="round"/>')
    else: h.append(f'<path d="M-15 -82C-22 -70 -21 -58 -16 -53M15 -82C22 -70 21 -58 16 -53" fill="none" stroke="{hair}" stroke-width="8" stroke-linecap="round"/>')
    h.append(f'<path d="M-6 -58h12v10l-6 5 -6 -5z" fill="{sk}" stroke="{ink}" stroke-width="1"/>')
    h.append(f'<path d="M-14 -84C-15 -68 -9 -55 0 -54S15 -68 14 -84Z" fill="{sk}" stroke="{ink}" stroke-width="1.300"/>')
    h.append(f'<path d="M-9.500 -77.500q3.500 -2.600 7 0M2.500 -77.500q3.500 -2.600 7 0" stroke="{ink}" stroke-width="1.300" fill="none"/><circle cx="-5.800" cy="-74.500" r="1.350" fill="{ink}"/><circle cx="5.800" cy="-74.500" r="1.350" fill="{ink}"/><path d="M0 -75l-1.800 7h3" fill="none" stroke="{ink}" stroke-width="1"/>')
    if r=='K': h.append(f'<path d="M-13 -72C-13 -58 -8 -44 0 -42S13 -58 13 -72C9 -66 5 -66 0 -66.500S-9 -66 -13 -72Z" fill="{hair}" stroke="{ink}" stroke-width="1"/><path d="M-4 -62q4 2.500 8 0" stroke="#E7A08D" stroke-width="1.800" fill="none"/>')
    elif r=='J': h.append(f'<path d="M-6 -64.500q3 -2 6 0q3 -2 6 0" stroke="{hair}" stroke-width="1.600" fill="none"/><path d="M-3 -61q3 1.600 6 0" stroke="#B4483C" stroke-width="1.500" fill="none"/>')
    else: h.append('<path d="M-4 -62.500q2 -1.800 4 -.600q2 -1.200 4 .600q-4 3.600 -8 0z" fill="#B7142B"/>')
    if r=='K':
        h.append(f'<path d="M-18 -82L-21 -101 -11 -93 0 -107 11 -93 21 -101 18 -82Z" fill="{G}" stroke="{ink}" stroke-width="1.400"/><rect x="-18" y="-86" width="36" height="5.500" rx="1.500" fill="{m}" stroke="{ink}" stroke-width="1"/>'+''.join(f'<circle cx="{x}" cy="{y}" r="2.400" fill="{o}" stroke="{ink}" stroke-width=".7"/>' for x,y in((-21,-102),(0,-108),(21,-102))))
        h.append(f'<g transform="translate(37 -40) rotate(9)"><path d="M-2.400 24L-2.400 -46 0 -52 2.400 -46 2.400 24Z" fill="#DDE4EE" stroke="{ink}" stroke-width="1"/><rect x="-10" y="6" width="20" height="4.500" rx="2" fill="{G}" stroke="{ink}" stroke-width="1"/><circle cx="0" cy="28" r="3.600" fill="{G}" stroke="{ink}" stroke-width="1"/></g>')
    if r=='Q':
        h.append(f'<path d="M-17 -83C-14 -98 -8 -92 -6 -97 -3 -105 3 -105 6 -97 8 -92 14 -98 17 -83Z" fill="{G}" stroke="{ink}" stroke-width="1.300"/><rect x="-17" y="-86" width="34" height="4.500" rx="2" fill="{o}" stroke="{ink}" stroke-width=".9"/><circle cx="0" cy="-104" r="2.500" fill="{m}" stroke="{ink}" stroke-width=".7"/>')
        h.append(f'<g transform="translate(36 -38)"><path d="M0 26C-3 10 3 0 0 -14" stroke="#2D6B45" stroke-width="2.200" fill="none"/>'+''.join(f'<ellipse cx="0" cy="-23" rx="4" ry="7.500" fill="{["#F6C9D0","#E88A9B"][k%2]}" stroke="{ink}" stroke-width=".7" transform="rotate({k*60} 0 -17)"/>' for k in range(6))+f'<circle cx="0" cy="-17" r="3.300" fill="{G}" stroke="{ink}" stroke-width=".7"/></g>')
    if r=='J':
        h.append(f'<path d="M-20 -82C-22 -95 -10 -101 2 -99 14 -98 21 -92 20 -82Z" fill="{m}" stroke="{ink}" stroke-width="1.300"/><rect x="-20" y="-86" width="40" height="5" rx="2" fill="{G}" stroke="{ink}" stroke-width=".9"/><path d="M14 -94C26 -112 38 -104 34 -90 30 -96 24 -94 14 -90Z" fill="#FFF3D8" stroke="{ink}" stroke-width="1"/>')
        h.append(f'<g transform="translate(-38 -40) rotate(-6)"><path d="M0 26V-46" stroke="#6B4520" stroke-width="3.200"/><path d="M0 -60L7 -44 0 -39 -7 -44Z" fill="#DDE4EE" stroke="{ink}" stroke-width="1"/><path d="M2 -36C12 -40 14 -28 24 -32 20 -24 14 -20 2 -22Z" fill="{o}" stroke="{ink}" stroke-width=".9"/></g>')
    half=''.join(h); sf=suit(s,-34 if r!='J' else 36,-88,26)
    return f'<g transform="translate(98 126)"><rect x="-55" y="-111" width="110" height="222" rx="5" fill="#FFFDF6" stroke="{G}" stroke-width="1.500"/><rect x="-51.500" y="-107.500" width="103" height="215" rx="3" fill="none" stroke="{m}" stroke-width=".7" opacity=".6"/><clipPath id="ch{r}{s}"><rect x="-54" y="-110" width="108" height="110"/></clipPath><g clip-path="url(#ch{r}{s})">{half}{sf}</g><g transform="rotate(180)" clip-path="url(#ch{r}{s})">{half}{sf}</g><path d="M-54 0H54" stroke="{G}" stroke-width="2"/></g>'
def idx(r,s):
    t='10' if r=='T' else r; c=RED if s in(1,2) else BLK
    fs=54; tl=f'textLength="42" lengthAdjust="spacingAndGlyphs"' if t=='10' else ''
    one=f'<text x="25" y="48" text-anchor="middle" font-family="RS" font-weight="700" font-size="{fs}" fill="{c}" {tl}>{t}</text>'+suit(s,25,72,33)
    return one
def face(r,s):
    n=R.index(r)+1; b=''
    if n==1: b=f'<circle cx="98" cy="126" r="58" fill="none" stroke="#DDA63A" stroke-width="1.200" opacity=".55"/><circle cx="98" cy="126" r="53" fill="none" stroke="#DDA63A" stroke-width=".6" opacity=".55"/>'+suit(s,98,126,86)
    elif n<=10: b=''.join(suit(s,x+6,y,37 if n<9 else 34,y>127) for x,y in P[n])
    else: b=court(r,s)
    small=f'<g transform="rotate(180 {W/2} {H/2})">'+(suit(s,20,22,20) if n<=10 else '')+'</g>'
    return b+idx(r,s)+small
def joker(col):
    c2='#8E1733' if col else '#4A1C8C'; pts=lambda R,rr,n,rot=0:' '.join(f'{98+(R if i%2==0 else rr)*math.sin(math.pi*i/n+rot):.1f},{122-(R if i%2==0 else rr)*math.cos(math.pi*i/n+rot):.1f}' for i in range(2*n))
    rays=''.join(f'<path d="M98 122L{98+72*math.cos(a-.09):.1f} {122+72*math.sin(a-.09):.1f}L{98+72*math.cos(a+.09):.1f} {122+72*math.sin(a+.09):.1f}Z" fill="{c2}" opacity=".10"/>' for a in [math.pi*k/9 for k in range(18)])
    # jester cap
    j=f'<g transform="translate(98 128)"><path d="M-34 10C-60 -2 -58 -44 -36 -46 -40 -32 -30 -24 -18 -26 -22 -52 -8 -66 0 -72 8 -66 22 -52 18 -26 30 -24 40 -32 36 -46 58 -44 60 -2 34 10Z" fill="url(#jg{col})" stroke="#2A1020" stroke-width="2"/><path d="M0 -72C8 -66 22 -52 18 -26 12 -10 6 0 0 8 -6 0 -12 -10 -18 -26 -22 -52 -8 -66 0 -72Z" fill="#E3AC3C" stroke="#2A1020" stroke-width="2"/><circle cx="-38" cy="-49" r="6.500" fill="url(#gg)" stroke="#2A1020" stroke-width="1.500"/><circle cx="38" cy="-49" r="6.500" fill="url(#gg)" stroke="#2A1020" stroke-width="1.500"/><circle cx="0" cy="-77" r="6.500" fill="url(#gg)" stroke="#2A1020" stroke-width="1.500"/><path d="M-38 8Q0 26 38 8L40 20Q0 38 -40 20Z" fill="url(#gg)" stroke="#2A1020" stroke-width="2"/></g>'
    ltr=''.join(f'<text x="24" y="{36+i*24}" text-anchor="middle" font-family="RS" font-weight="700" font-size="25" fill="{c2}">{ch}</text>' for i,ch in enumerate('JOKER'))
    return rays+j+ltr+f'<text x="100" y="205" text-anchor="middle" font-family="CZ" font-size="19" fill="{c2}" letter-spacing="2">JOKER</text>'
def back(a,b,g):
    o=[f'<rect x="9" y="9" width="162" height="234" rx="9" fill="url(#bk{a})"/><rect x="13" y="13" width="154" height="226" rx="6" fill="none" stroke="{g}" stroke-width="1.600"/><rect x="17" y="17" width="146" height="218" rx="4" fill="none" stroke="{g}" stroke-width=".7"/>',f'<clipPath id="bc{a}"><rect x="19" y="19" width="142" height="214" rx="3"/></clipPath><g clip-path="url(#bc{a})">']
    for i in range(-1,9):
        for j in range(-1,12):
            x,y=19+i*20.3+(j%2)*10.15,19+j*21.4; o.append(f'<path d="M{x} {y-10.7}C{x+4} {y-4} {x+6} {y-3} {x+10.1} {y} {x+6} {y+3} {x+4} {y+4} {x} {y+10.7} {x-4} {y+4} {x-6} {y+3} {x-10.1} {y} {x-6} {y-3} {x-4} {y-4} {x} {y-10.7}Z" fill="none" stroke="{g}" stroke-width=".8" opacity=".55"/><circle cx="{x}" cy="{y}" r="1.700" fill="{g}" opacity=".7"/>')
    o.append('</g>'); o.append(f'<circle cx="90" cy="126" r="37" fill="url(#bk{a})" stroke="{g}" stroke-width="2"/><circle cx="90" cy="126" r="32.500" fill="none" stroke="{g}" stroke-width=".8"/>')
    o.append(''.join(f'<path d="M90 {126-31}C{90+5} {126-25} {90+5} {126-20} 90 {126-15} {90-5} {126-20} {90-5} {126-25} 90 {126-31}Z" fill="{g}" opacity=".85" transform="rotate({k*30} 90 126)"/>' for k in range(12)))
    o.append(f'<text x="90" y="133" text-anchor="middle" font-family="CZ" font-size="21" font-weight="700" fill="{g}">D</text>'); return ''.join(o)
defs='''<linearGradient id="rg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E2273C"/><stop offset="1" stop-color="#B10E22"/></linearGradient><linearGradient id="kg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B2D38"/><stop offset="1" stop-color="#0C0D12"/></linearGradient><radialGradient id="gg" cx=".35" cy=".3"><stop offset="0" stop-color="#FFF0B8"/><stop offset="1" stop-color="#C98C22"/></radialGradient><linearGradient id="jg0" x1="0" x2="1"><stop offset="0" stop-color="#5E2AA8"/><stop offset="1" stop-color="#B3122B"/></linearGradient><linearGradient id="jg1" x1="0" x2="1"><stop offset="0" stop-color="#B3122B"/><stop offset="1" stop-color="#1D4E9A"/></linearGradient><linearGradient id="paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".6" stop-color="#FCFAF5"/><stop offset="1" stop-color="#F1ECE1"/></linearGradient><linearGradient id="bkr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A3152C"/><stop offset="1" stop-color="#5E0A1A"/></linearGradient><linearGradient id="bkp" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1F3F86"/><stop offset="1" stop-color="#0B1B43"/></linearGradient>'''
def card(x,y,inner): return f'<g transform="translate({x*W} {y*H})"><rect x="1" y="1" width="{W-2}" height="{H-2}" rx="14" fill="url(#paper)" stroke="#C9C1AF" stroke-width="1.200"/>{inner}</g>'
o=[card(i,s,face(r,s)) for s in range(4) for i,r in enumerate(R)]+[card(0,4,joker(0)),card(1,4,joker(1)),card(2,4,back('r','', '#F0C869')),card(3,4,back('p','', '#E6C98A'))]
svg=f'<svg xmlns="http://www.w3.org/2000/svg" width="{13*W}" height="{5*H}"><defs>{defs}</defs>{"".join(o)}</svg>'
html=f'<style>@font-face{{font-family:RS;src:url(data:font/woff2;base64,{F1})}}@font-face{{font-family:CZ;src:url(data:font/woff2;base64,{F2})}}body{{margin:0;background:transparent}}</style>{svg}'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); g=await b.new_page(viewport={'width':13*W,'height':5*H}); await g.set_content(html); await g.evaluate('document.fonts.ready'); await g.wait_for_timeout(300); await g.screenshot(path='sheet.png',omit_background=True); await b.close()
asyncio.run(main())
