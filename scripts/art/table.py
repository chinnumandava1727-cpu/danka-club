import bpy, math, sys, random
from mathutils import Vector
# One table for every design: the cloth pictures come from OpenArt (/home/claude/oa/cloth-<look>.png).
#   python table.py rummy|poker|danka <look> out.png 2.0889 samples [tilt]
LOOKS={ # rail, wood race, floor stone, trim colour, light strip, side lights
 'midnight':dict(br=.62,hue=.527,stone=('#05070D','#1A2236'),chair='#121C34',glow='#FFC46B',gp=5,rail=('#0A101C','#121B30'),wd=('#07080C','#14161F'),trim='#D9A441',line='#E3B55C',l1=(.5,.68,1),l2=(1,.7,.48),leather=1),
 'maroon':dict(br=.8,stone=('#080507','#2A1418'),chair='#4A0E18',glow='#FF6A5A',gp=6,rail=('#0B0809','#1A1214'),wd=('#2A0508','#5A0F18'),trim='#E0AE4C',line='#E8BE66',l1=(1,.5,.5),l2=(1,.62,.42),leather=0),
 'lotus':dict(br=.6,stone=('#07050E','#221838'),chair='#2C1650',glow='#A66BFF',gp=9,rail=('#120A26','#24163F'),wd=('#150A28','#33185C'),trim='#D8B8E8',line='#E2C6F4',l1=(.62,.45,1),l2=(1,.5,.85),leather=1),
 'sunset':dict(br=.7,stone=('#0D0906','#30231A'),chair='#5A3018',glow='#FFB868',gp=5.5,rail=('#4A260E','#A3642E'),wd=('#1A0C05','#4A2610'),trim='#F0C878',line='#F6DDA6',l1=(.95,.72,.6),l2=(1,.66,.38),leather=0),
 'onyx':dict(stone=('#060709','#262A32'),chair='#17191E',glow='#8FC4FF',gp=8,rail=('#08090B','#15171B'),wd=('#0A0B0D','#26282E'),trim='#C9CED8',line='#C4CAD6',l1=(.55,.72,1),l2=(.85,.88,1),leather=1)}
look=sys.argv.pop(2); K=LOOKS[look]
game=sys.argv[1]; out=sys.argv[2]; scale=float(sys.argv[3]); samples=int(sys.argv[4])
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
UP=game=='danka'  # upright table: 430 x 1100, seen almost from above
W,H=(430,1100) if UP else (900,412)
def link(o): S.collection.objects.link(o); return o
def srgb(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in c)+(1,)
def mat(name,color,rough=.5,metal=0,coat=0,coat_r=.1,sheen=0,sheen_c=None,build=None,spec=None):
    m=bpy.data.materials.new(name); m.use_nodes=True
    nt=m.node_tree; b=nt.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value=srgb(color); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=coat_r; b.inputs['Sheen Weight'].default_value=sheen
    if sheen_c: b.inputs['Sheen Tint'].default_value=srgb(sheen_c)
    if spec is not None: b.inputs['Specular IOR Level'].default_value=spec
    if build: build(nt,b)
    return m
def noise_bump(scale,strength,dist=.01,detail=6,stretch=None):
    def f(nt,b):
        tc=nt.nodes.new('ShaderNodeTexCoord'); mp=nt.nodes.new('ShaderNodeMapping'); n=nt.nodes.new('ShaderNodeTexNoise'); bp=nt.nodes.new('ShaderNodeBump')
        if stretch: mp.inputs['Scale'].default_value=stretch
        n.inputs['Scale'].default_value=scale; n.inputs['Detail'].default_value=detail
        bp.inputs['Strength'].default_value=strength; bp.inputs['Distance'].default_value=dist
        nt.links.new(tc.outputs['Object'],mp.inputs[0]); nt.links.new(mp.outputs[0],n.inputs['Vector']); nt.links.new(n.outputs[0],bp.inputs['Height']); nt.links.new(bp.outputs[0],b.inputs['Normal'])
    return f
def leather(nt,b):
    tc=nt.nodes.new('ShaderNodeTexCoord'); v=nt.nodes.new('ShaderNodeTexVoronoi'); bp=nt.nodes.new('ShaderNodeBump')
    v.inputs['Scale'].default_value=42; bp.inputs['Strength'].default_value=.28; bp.inputs['Distance'].default_value=.012
    nt.links.new(tc.outputs['Object'],v.inputs['Vector']); nt.links.new(v.outputs['Distance'],bp.inputs['Height']); nt.links.new(bp.outputs[0],b.inputs['Normal'])
def wood(c1,c2,sc=2.2):
    def f(nt,b):
        tc=nt.nodes.new('ShaderNodeTexCoord'); mp=nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(1,9,9)
        n=nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=sc; n.inputs['Detail'].default_value=10; n.inputs['Distortion'].default_value=1.4
        r=nt.nodes.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position=.32; r.color_ramp.elements[1].position=.72
        r.color_ramp.elements[0].color=srgb(c1); r.color_ramp.elements[1].color=srgb(c2)
        nt.links.new(tc.outputs['Object'],mp.inputs[0]); nt.links.new(mp.outputs[0],n.inputs['Vector']); nt.links.new(n.outputs[0],r.inputs[0]); nt.links.new(r.outputs[0],b.inputs['Base Color'])
    return f
def felt(c1,c2):
    def f(nt,b):
        tc=nt.nodes.new('ShaderNodeTexCoord'); n=nt.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=95; n.inputs['Detail'].default_value=5
        n2=nt.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value=1.6; n2.inputs['Detail'].default_value=3
        mx=nt.nodes.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.inputs[6].default_value=srgb(c1); mx.inputs[7].default_value=srgb(c2)
        ad=nt.nodes.new('ShaderNodeMath'); ad.operation='MULTIPLY_ADD'; ad.inputs[1].default_value=.55; 
        ml=nt.nodes.new('ShaderNodeMath'); ml.operation='MULTIPLY'; ml.inputs[1].default_value=.45
        bp=nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value=.55; bp.inputs['Distance'].default_value=.008
        L=nt.links.new
        L(tc.outputs['Object'],n.inputs['Vector']); L(tc.outputs['Object'],n2.inputs['Vector']); L(n2.outputs[0],ml.inputs[0]); L(n.outputs[0],ad.inputs[0]); L(ml.outputs[0],ad.inputs[2])
        L(ad.outputs[0],mx.inputs[0]); L(mx.outputs[2],b.inputs['Base Color']); L(n.outputs[0],bp.inputs['Height']); L(bp.outputs[0],b.inputs['Normal'])
    return f
# ---- outlines: superellipse-ish stadium
def outline(a,b,n,N=360):
    pts=[]
    for i in range(N):
        t=2*math.pi*i/N; c,s=math.cos(t),math.sin(t)
        pts.append((a*math.copysign(abs(c)**(2/n),c), b*math.copysign(abs(s)**(2/n),s)))
    # resample evenly
    P=pts+[pts[0]]; L=[0]
    for i in range(N): L.append(L[-1]+math.dist(P[i],P[i+1]))
    T=L[-1]; M=N*2; res=[]; j=0
    for k in range(M):
        d=T*k/M
        while L[j+1]<d: j+=1
        f=(d-L[j])/max(1e-9,L[j+1]-L[j]); res.append((P[j][0]+(P[j+1][0]-P[j][0])*f,P[j][1]+(P[j+1][1]-P[j][1])*f))
    return res
def stadium(a,b,N=480):
    r=b; s=a-b; per=4*s+2*math.pi*r; pts=[]
    for k in range(N):
        d=per*k/N
        if d<math.pi*r: t=-math.pi/2+d/r; pts.append((s+r*math.cos(t),r*math.sin(t)))
        elif d<math.pi*r+2*s: pts.append((s-(d-math.pi*r),r))
        elif d<2*math.pi*r+2*s: t=math.pi/2+(d-math.pi*r-2*s)/r; pts.append((-s+r*math.cos(t),r*math.sin(t)))
        else: pts.append((-s+(d-2*math.pi*r-2*s),-r))
    return pts
def sweep(name,path,prof,m,closed=False):
    N=len(path); K=len(prof); vs=[]; fs=[]
    nor=[]
    for i in range(N):
        p,q=path[i-1],path[(i+1)%N]; tx,ty=q[0]-p[0],q[1]-p[1]; l=math.hypot(tx,ty); nor.append((ty/l,-tx/l))
    for i in range(N):
        for (o,z) in prof: vs.append((path[i][0]+nor[i][0]*o,path[i][1]+nor[i][1]*o,z))
    for i in range(N):
        j=(i+1)%N
        for k in range(K if closed else K-1): fs.append((i*K+k,j*K+k,j*K+(k+1)%K,i*K+(k+1)%K))
    me=bpy.data.meshes.new(name); me.from_pydata(vs,[],fs); me.update()
    for p in me.polygons: p.use_smooth=True
    o=link(bpy.data.objects.new(name,me)); me.materials.append(m); return o,nor
def fill(name,path,z,m):
    me=bpy.data.meshes.new(name); me.from_pydata([(x,y,z) for x,y in path],[],[tuple(range(len(path)))]); me.materials.append(m); return link(bpy.data.objects.new(name,me))
def arc(cx,cz,rx,rz,a0,a1,n): return [(cx+rx*math.cos(a0+(a1-a0)*i/n),cz+rz*math.sin(a0+(a1-a0)*i/n)) for i in range(n+1)]
gold=mat('gold',K['trim'],.22,1); brass=mat('brass',K['trim'],.32,1)
def cloth(nt,b):
    L=nt.links.new; N=nt.nodes.new
    tc=N('ShaderNodeTexCoord'); mp=N('ShaderNodeMapping'); im=N('ShaderNodeTexImage'); im.image=bpy.data.images.load(f'/home/claude/art/cloth/{look}{"-up" if UP else ""}.png'); im.extension='EXTEND'; im.interpolation='Cubic'
    w=CW; h=w*(2 if UP else 1800/3400)
    mp.inputs['Location'].default_value=(.5,.5+CY/h,0); mp.inputs['Scale'].default_value=(1/w,1/h,1)
    hs=N('ShaderNodeHueSaturation'); hs.inputs['Value'].default_value=K.get('br',.9); hs.inputs['Saturation'].default_value=K.get('sat',1.08); hs.inputs['Hue'].default_value=K.get('hue',.5)
    n=N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=95; n.inputs['Detail'].default_value=5; bp=N('ShaderNodeBump'); bp.inputs['Strength'].default_value=.45; bp.inputs['Distance'].default_value=.008
    L(tc.outputs['Object'],mp.inputs[0]); L(mp.outputs[0],im.inputs[0]); L(im.outputs[0],hs.inputs['Color']); L(hs.outputs[0],b.inputs['Base Color']); L(tc.outputs['Object'],n.inputs['Vector']); L(n.outputs[0],bp.inputs['Height']); L(bp.outputs[0],b.inputs['Normal'])
CW,CY=(5.0,0) if UP else (8.4,-.02)
poker=game in('poker','danka')
A,B=(4.72,2.50) if UP else (4.20,1.98)
turn=(lambda P:[(-y,x) for x,y in P]) if UP else (lambda P:P)
base=turn(stadium(A,B)) if poker else outline(A+.02,B+.02,3.1)
rail=mat('rail',K['rail'][1],.34 if K['leather'] else .24,0,.3 if K['leather'] else 1,.22 if K['leather'] else .05,build=leather if K['leather'] else wood(*K['rail'],1.6)); wd=mat('wd',K['wd'][1],.22,0,.9,.06,build=wood(*K['wd']))
ft=mat('felt','#888888',.95,0,sheen=.12,build=cloth,spec=.1); line=mat('line',K['line'],.85,build=noise_bump(95,.5,.008),spec=.1); ink=line
Z=0
if poker:
    sweep('skirt',base,[(.0,-.7),(.03,-.12),(.06,-.02),(.02,.02),(-.1,.02)],wd)
    sweep('rail',base,arc(-.13,.02,.2,.2,-.25,math.pi+.25,26),rail)
    st=mat('stitch','#C9A25A',.6)
    # stitched seam on the rail
    p=[(x,y) for x,y in base]
    sweep('trim',base,arc(-.345,.035,.018,.018,0,2*math.pi,10),brass,True)
    sweep('race',base,[(-.36,.03),(-.37,.045),(-.44,.045),(-.45,.03)],wd)
    sweep('trim2',base,arc(-.455,.035,.014,.014,0,2*math.pi,10),gold,True)
    N=len(base)
    for off,zz in ((.03,.112),(-.29,.112)):
        o,nor=sweep('x',base,[(0,0),(0,0)],rail); bpy.data.objects.remove(o)
        import bmesh
        me=bpy.data.meshes.new('st'); bm=bmesh.new()
        for i in range(0,N,3):
            a=base[i]; b2=base[(i+2)%N]; n=nor[i]; h=.012
            A0=(a[0]+n[0]*(off-h),a[1]+n[1]*(off-h),zz+.004); A1=(a[0]+n[0]*(off+h),a[1]+n[1]*(off+h),zz+.004)
            B0=(b2[0]+n[0]*(off-h),b2[1]+n[1]*(off-h),zz+.004); B1=(b2[0]+n[0]*(off+h),b2[1]+n[1]*(off+h),zz+.004)
            bm.faces.new([bm.verts.new(v) for v in (A0,A1,B1,B0)])
        bm.to_mesh(me); me.materials.append(st); link(bpy.data.objects.new('st',me))
    inner=.46
    lineoff=(-.98,-1.0) if not UP else (-1.02,-1.042)
else:
    sweep('skirt',base,[(.0,-.7),(.05,-.14),(.09,-.05),(.06,.03),(.0,.05)],wd)
    sweep('rail',base,[(.0,.05)]+arc(-.05,.06,.06,.07,0,math.pi/2,8)+[(-.12,.125),(-.16,.105),(-.2,.105),(-.24,.125),(-.3,.13)]+arc(-.32,.06,.07,.07,math.pi/2,math.pi,8)+[(-.4,-.0)],rail)
    sweep('trim',base,arc(-.18,.108,.02,.02,0,2*math.pi,10),gold,True)
    sweep('trim2',base,arc(-.4,.022,.018,.018,0,2*math.pi,10),gold,True)
    N=len(base); _,nor=sweep('tmp',base,[(0,0),(0,0)],rail); bpy.data.objects.remove(_)
    inner=.4; lineoff=(-.66,-.678)
fill('feltf',[(x,y) for x,y in (turn(stadium(A-inner+.02,B-inner+.02)) if poker else outline(A-inner+.06,B-inner+.06,3.4))],.0,ft)
_,nn=sweep('ln',base,[(lineoff[0],.004),(lineoff[1],.004)],line)
if not poker:
    sweep('ln2',base,[(-.72,.004),(-.728,.004)],line)
# the casino hall: patterned carpet, leather chairs, brass cup holders, a light strip under the rail
def emit(name,c,p):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree; nt.nodes.clear(); e=nt.nodes.new('ShaderNodeEmission'); o=nt.nodes.new('ShaderNodeOutputMaterial'); e.inputs[0].default_value=srgb(c); e.inputs[1].default_value=p; nt.links.new(e.outputs[0],o.inputs[0]); return m
def stone(nt,b):  # dark polished marble in large tiles with thin brass lines
    L=nt.links.new; N=nt.nodes.new
    tc=N('ShaderNodeTexCoord'); n=N('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=.55; n.inputs['Detail'].default_value=9; n.inputs['Distortion'].default_value=2.6
    r=N('ShaderNodeValToRGB'); e=r.color_ramp.elements; e[0].position=.36; e[1].position=.6; e[0].color=srgb(K['stone'][0]); e[1].color=srgb(K['stone'][0])
    for p,c in((.475,K['stone'][1]),(.49,K['stone'][1])): q=e.new(p); q.color=srgb(c)
    L(tc.outputs['Object'],n.inputs['Vector']); L(n.outputs[0],r.inputs[0])
    mp=N('ShaderNodeMapping'); mp.inputs['Rotation'].default_value=(0,0,math.pi/4); mp.inputs['Location'].default_value=(.9,.9,0); br=N('ShaderNodeTexBrick'); br.offset=0; br.inputs['Scale'].default_value=1; br.inputs['Brick Width'].default_value=1.8; br.inputs['Row Height'].default_value=1.8; br.inputs['Mortar Size'].default_value=.014; br.inputs['Mortar Smooth'].default_value=0
    L(tc.outputs['Object'],mp.inputs[0]); L(mp.outputs[0],br.inputs['Vector']); fac=br.outputs['Fac']
    mx=N('ShaderNodeMix'); mx.data_type='RGBA'; mx.inputs[7].default_value=srgb(K['trim']); L(fac,mx.inputs[0]); L(r.outputs[0],mx.inputs[6]); L(mx.outputs[2],b.inputs['Base Color']); L(fac,b.inputs['Metallic'])
fl=mat('floor','#222222',.27,0,build=stone)
bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,-1.75)); f=bpy.context.object; f.data.materials.append(fl)
sweep('led',base,[(.075,-.17),(.1,-.2),(.075,-.23)],emit('led',K['glow'],K['gp']))
lea=mat('chair',K['chair'],.38,0,.35,.25,build=leather)
def chair(x,y,a):
    P=[(math.cos(math.pi*(-.08+1.16*k/26))*.56,math.sin(math.pi*(-.08+1.16*k/26))*.5) for k in range(27)]
    ca,sa=math.cos(a-math.pi/2),math.sin(a-math.pi/2); tr=lambda q:(x+q[0]*ca-q[1]*sa,y+q[0]*sa+q[1]*ca)
    vs=[];fs=[]; prof=[(.0,-1.2)]+arc(.0,-.02,.13,.12,-.6,math.pi+.6,12)+[(-.02,-1.2)]; k=len(prof)
    for i,(px,py) in enumerate(P):
        l=math.hypot(px/.56**2,py/.5**2); n=(px/.56**2/l,py/.5**2/l); rise=.34*math.sin(math.pi*min(1,max(0,i/26)))**.7
        for (o,z) in prof: q=tr((px+n[0]*o,py+n[1]*o)); vs.append((q[0],q[1],z+(rise if z>-1 else 0)))
    for i in range(26):
        for c in range(k-1): fs.append((i*k+c,(i+1)*k+c,(i+1)*k+c+1,i*k+c+1))
    fs+= [tuple(range(k)),tuple(range(26*k,27*k))]
    me=bpy.data.meshes.new('ch'); me.from_pydata(vs,[],fs); me.update(); [setattr(p,'use_smooth',True) for p in me.polygons]; me.materials.append(lea); link(bpy.data.objects.new('ch',me))
    pts=[tr((math.cos(t)*.47,math.sin(t)*.42)) for t in [2*math.pi*i/40 for i in range(40)]]
    sweep('cushion',pts,[(.0,-1.0),(.03,-.86),(-.02,-.78),(-.14,-.74),(-.3,-.725)],lea); fill('seat',[tr((math.cos(t)*.2,math.sin(t)*.15)) for t in [2*math.pi*i/40 for i in range(40)]],-.725,lea)
    sweep('piping',pts,arc(.02,-.86,.016,.016,0,2*math.pi,8),gold,True)
N=len(base); per=[0]
for i in range(N): per.append(per[-1]+math.dist(base[i],base[(i+1)%N]))
_,nn2=sweep('tmp2',base,[(0,0),(0,0)],rail); bpy.data.objects.remove(_)
start=min(range(N),key=lambda i:(base[i][1],abs(base[i][0])))  # nearest point to you
def along(f):
    d=(per[start]+per[-1]*f)%per[-1]; i=max(0,next(k for k in range(N) if per[k+1]>=d)); return base[i],nn2[i]
nch=9 if UP else 10
for c in range(0):
    (x,y),n=along(c/nch); chair(x+n[0]*.52,y+n[1]*.52,math.atan2(n[1],n[0]))
# lights
def area(loc,size,power,color,target=(0,0,0),sy=None):
    d=bpy.data.lights.new('a','AREA'); d.energy=power; d.color=color; d.size=size
    if sy: d.shape='RECTANGLE'; d.size_y=sy
    o=link(bpy.data.objects.new('a',d)); o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); return o
area((0,.3,5.4),(2.6 if UP else 6.0),(560 if UP else 470),(1,.9,.78),sy=(7 if UP else 1.8))
# chandeliers: rows of small bright lamps that glitter in the polished rail and warm the carpet
import mathutils
for lx in ((-2.4,-.8,.8,2.4) if UP else (-5.4,-3.2,-1.1,1.1,3.2,5.4)):
    for ly in (2.6,3.4):
        p=(ly*(1 if ly>3 else -1),lx*1.6,5.2) if UP else (lx,ly,5.2)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=.16,location=p,segments=16,ring_count=8); bpy.context.object.data.materials.append(emit('lamp','#FFD9A0',95)); bpy.context.object.visible_camera=False
for sx,sy in (((-2.9,2.6),(2.9,2.6),(-2.9,-3),(2.9,-3)) if UP else ((-4.6,2.4),(4.6,2.4),(-4.6,-2.2),(4.6,-2.2),(0,3.1))):
    d=bpy.data.lights.new('sp','SPOT'); d.energy=300; d.color=tuple((a+b)/2 for a,b in zip(K['l2'],(1,.78,.5))); d.spot_size=1.0; d.spot_blend=1; o=link(bpy.data.objects.new('sp',d)); o.location=(sx,sy,3.4)
area((-6.5,3.5,3.2),2.5,200,K['l1']).visible_glossy=False
area((6.5,3.5,3.2),2.5,200,K['l2']).visible_glossy=False
area((0,-6,2.6),6,90,(1,.8,.6),sy=1)
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.012,.012,.02,1); w.node_tree.nodes['Background'].inputs[1].default_value=1
# camera
cam=bpy.data.cameras.new('c'); co=link(bpy.data.objects.new('c',cam)); S.camera=co
tilt=math.radians(float(sys.argv[5]) if len(sys.argv)>5 else 21); dist=17; look=Vector((0,-.06,0))
co.location=look+Vector((0,-math.sin(tilt)*dist,math.cos(tilt)*dist)); co.rotation_euler=(look-co.location).to_track_quat('-Z','Y').to_euler()
cam.sensor_width=36; cam.lens=36*dist/9.0
if UP:
    cam.type='ORTHO'; cam.ortho_scale=1100/79.7; tilt=math.radians(7); look=Vector((0,-(1100/2-475)/79.7,0)); co.location=look+Vector((0,-math.sin(tilt)*dist,math.cos(tilt)*dist)); co.rotation_euler=(look-co.location).to_track_quat('-Z','Y').to_euler()
else: cam.dof.use_dof=True; cam.dof.focus_distance=dist-.1; cam.dof.aperture_fstop=.42
S.render.engine='CYCLES'; S.cycles.samples=samples; S.cycles.use_denoising=True; S.cycles.denoiser='OPENIMAGEDENOISE'; S.cycles.max_bounces=5; S.cycles.device='CPU'
S.render.resolution_x=int(W*scale); S.render.resolution_y=int(H*scale); S.render.resolution_percentage=100
S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.35
S.render.image_settings.file_format='PNG'; S.render.filepath=out
bpy.ops.render.render(write_still=True)
