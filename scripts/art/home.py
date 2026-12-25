from PIL import Image, ImageFilter, ImageEnhance, ImageDraw
A='/home/claude/art/'; O='/home/claude/danka-club/app/public/art/'
sheet=Image.open(A+'cards/sheet.png').convert('RGBA'); chips=Image.open(A+'chips.png').convert('RGBA')
C='A23456789TJQK'
def card(i):
    c,r=(int(i[1]),4) if i[0]=='X' else (C.index(i[0]),'shdc'.index(i[1])); return sheet.crop((c*180,r*252,(c+1)*180,(r+1)*252))
def fan(base,ids,cx,cy,w,spread,gap):
    n=len(ids)
    for k,i in enumerate(ids):
        a=(k-(n-1)/2)*spread; im=card(i).resize((w,int(w*1.4)),Image.LANCZOS); pad=Image.new('RGBA',(w*3,w*3)); pad.paste(im,(w,int(w*.8)))
        im=pad.rotate(-a,Image.BICUBIC,center=(w*1.5,w*2.6)); sh=Image.new('RGBA',im.size,(0,0,0,0)); sh.putalpha(im.getchannel('A').filter(ImageFilter.GaussianBlur(7)).point(lambda v:int(v*.6)))
        L=Image.new('RGBA',base.size); x=int(cx-w*1.5+(k-(n-1)/2)*gap); y=int(cy-w*1.5)
        L.paste(sh,(x+3,y+8)); base.alpha_composite(L); L=Image.new('RGBA',base.size); L.paste(im,(x,y)); base.alpha_composite(L)
W,H=640,440
def stack(base,c,n,x,y,s):
    im=chips.crop((c*128,0,(c+1)*128,112)).resize((s,int(s*.875)),Image.LANCZOS)
    for k in range(n): base.alpha_composite(im,(x,int(y-k*s*.15)))
for g,src,ids in (('danka','danka.png',['As','Ah','Ad']),('leastcount','leastcount.png',['X0','Ah','2s']),('rummy','rummy2.png',['5h','6h','7h','8h']),('poker','poker.png',['Ah','Kh'])):
    t=Image.open(A+src).convert('RGBA'); sc=1.75*W/t.width; t=t.resize((int(t.width*sc),int(t.height*sc)),Image.LANCZOS)
    x=(t.width-W)//2; y=max(0,int(t.height*.47-H*.5)); b=Image.new('RGBA',(W,H),(10,8,14,255)); b.paste(t.crop((x,y,x+W,y+H)),(0,0))
    v=Image.new('L',(W,H),0); d=ImageDraw.Draw(v); d.ellipse((-140,-160,W+140,H+100),fill=255); v=v.filter(ImageFilter.GaussianBlur(90)); b=Image.composite(b,ImageEnhance.Brightness(b).enhance(.42),v)
    if g in('poker','danka'): stack(b,1,6,126,262,66); stack(b,3,4,178,288,66); stack(b,5,5,446,268,66)
    fan(b,ids,W//2,222,122 if len(ids)<4 else 112,12 if len(ids)>2 else 14,38 if len(ids)==3 else 34 if len(ids)==4 else 54)
    b.convert('RGB').save(O+f'home-{g}.webp',quality=82,method=6)
ims=[Image.open(O+f'home-{g}.webp') for g in('danka','leastcount','rummy','poker')]; s=Image.new('RGB',(1280,880)); [s.paste(i,((k%2)*640,(k//2)*440)) for k,i in enumerate(ims)]; s.resize((900,619)).save(A+'home.jpg')
