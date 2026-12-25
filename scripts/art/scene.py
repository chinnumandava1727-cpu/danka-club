import bpy, math, sys, random
from mathutils import Vector
game=sys.argv[1]; out=sys.argv[2]; scale=float(sys.argv[3]); samples=int(sys.argv[4])
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
W,H=900,412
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
gold=mat('gold','#D9A441',.22,1); brass=mat('brass','#B98435',.3,1)
poker=game in('poker','danka')
A,B=(3.62,1.92)
base=stadium(A,B) if poker else outline(A+.02,B+.02,3.6)
if poker:
    rail=mat('rail','#120D0C',.36,0,.25,.25,build=leather); wd=mat('wd','#3A1A0E',.22,0,.9,.06,build=wood('#1D0B05','#5B2A12'))
    ft=mat('felt','#8E1426',.95,0,sheen=.25,sheen_c='#FF6A6A',build=felt('#2E0409','#5C0B17'),spec=.1)
    line=mat('line','#E3B55C',.85,build=noise_bump(95,.5,.008),spec=.1); ink=mat('ink','#7A1A28',.95,build=noise_bump(95,.5,.008),spec=.05)
else:
    rail=mat('rail','#5A2A12',.24,0,1,.05,build=wood('#3A1607','#8A4A1E',1.6)); wd=mat('wd','#2A0F07',.25,0,.9,.07,build=wood('#1C0904','#4A2010'))
    ft=mat('felt','#4B1A78',.95,0,sheen=.25,sheen_c='#C79BFF',build=felt('#150628','#2F1150'),spec=.1)
    line=mat('line','#E8BE66',.85,build=noise_bump(95,.5,.008),spec=.1); ink=mat('ink','#33175F',.95,build=noise_bump(95,.5,.008),spec=.05)
if game=='danka':
    rail=mat('rail2','#1A0F0A',.3,0,.6,.15,build=leather); ft=mat('felt2','#1A3C6A',.95,0,sheen=.25,sheen_c='#7FB0FF',build=felt('#06162F','#0E2C57'),spec=.1); ink=mat('ink2','#1C4A86',.95,spec=.05)
if game=='leastcount':
    rail=mat('rail3','#0C0D12',.3,0,.8,.1,build=leather); wd=mat('wd3','#0B0C10',.25,0,.9,.07); ft=mat('felt3','#163C67',.95,0,sheen=.25,sheen_c='#9DB8FF',build=felt('#0A1020','#1C2C4C'),spec=.1); ink=mat('ink3','#2B416C',.95,spec=.05)
Z=0
if poker:
    sweep('skirt',base,[(.0,-.7),(.03,-.12),(.06,-.02),(.02,.02),(-.1,.02)],wd)
    sweep('rail',base,arc(-.13,.02,.2,.2,-.25,math.pi+.25,26),rail)
    st=mat('stitch','#C9A25A',.6)
    # stitched seam on the rail
    p=[(x,y) for x,y in base]
    sweep('trim',base,arc(-.345,.035,.018,.018,0,2*math.pi,10),brass,True)
    sweep('race',base,[(-.36,.03),(-.37,.045),(-.56,.045),(-.57,.03)],wd)
    sweep('trim2',base,arc(-.575,.035,.014,.014,0,2*math.pi,10),gold,True)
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
    inner=.58
    lineoff=(-1.02,-1.045)
else:
    sweep('skirt',base,[(.0,-.7),(.05,-.14),(.09,-.05),(.06,.03),(.0,.05)],wd)
    sweep('rail',base,[(.0,.05)]+arc(-.05,.06,.06,.07,0,math.pi/2,8)+[(-.12,.125),(-.16,.105),(-.2,.105),(-.24,.125),(-.3,.13)]+arc(-.32,.06,.07,.07,math.pi/2,math.pi,8)+[(-.4,-.0)],rail)
    sweep('trim',base,arc(-.18,.108,.02,.02,0,2*math.pi,10),gold,True)
    sweep('trim2',base,arc(-.4,.022,.018,.018,0,2*math.pi,10),gold,True)
    N=len(base); _,nor=sweep('tmp',base,[(0,0),(0,0)],rail); bpy.data.objects.remove(_)
    inner=.4; lineoff=(-.62,-.64)
fill('feltf',[(x,y) for x,y in (stadium(A-inner+.02,B-inner+.02) if poker else outline(A-inner+.06,B-inner+.06,3.4))],.0,ft)
_,nn=sweep('ln',base,[(lineoff[0],.004),(lineoff[1],.004)],line)
if not poker:
    sweep('ln2',base,[(-.69,.004),(-.698,.004)],line)
    # lotus-petal border and centre mandala
    import bmesh
    me=bpy.data.meshes.new('pet'); bm=bmesh.new(); N=len(base)
    lastp=None
    for i in range(0,N,2):
        n=nn[i]; p=base[i]; t=(-n[1],n[0]); pts=[]
        here=(p[0]+n[0]*-.76,p[1]+n[1]*-.76)
        if lastp and math.dist(here,lastp)<.245: continue
        lastp=here
        for k in range(13):
            u=k/12; w=.045*math.sin(math.pi*u)**.8; d=-.71-.1*u; pts.append((p[0]+n[0]*d+t[0]*w,p[1]+n[1]*d+t[1]*w,.004))
        for k in range(11,0,-1):
            u=k/12; w=-.045*math.sin(math.pi*u)**.8; d=-.71-.1*u; pts.append((p[0]+n[0]*d+t[0]*w,p[1]+n[1]*d+t[1]*w,.004))
        bm.faces.new([bm.verts.new(v) for v in pts])
    bm.to_mesh(me); me.materials.append(line); link(bpy.data.objects.new('pet',me))
    me=bpy.data.meshes.new('man'); bm=bmesh.new()
    for ring,(r0,r1,wd_,cnt) in enumerate(((.12,.36,.06,12),(.4,.72,.085,20),(.76,.98,.075,32))):
        for c in range(cnt):
            a=2*math.pi*(c+.5*(ring%2))/cnt; ca,sa=math.cos(a),math.sin(a); L=[];R=[]
            for k in range(13):
                u=k/12; w=wd_*math.sin(math.pi*u)**.75*(1-.3*u); r=r0+(r1-r0)*u
                L.append((r*ca-w*sa,(r*sa+w*ca),.003)); R.append((r*ca+w*sa,(r*sa-w*ca),.003))
            bm.faces.new([bm.verts.new(v) for v in L+R[-2:0:-1]])
    bm.to_mesh(me); me.materials.append(ink); link(bpy.data.objects.new('man',me))
else:
    # damask suits watermark in the middle of the felt
    import bmesh
    me=bpy.data.meshes.new('dm'); bm=bmesh.new(); random.seed(3)
    for gx in range(-11,12):
        for gy in range(-4,5):
            x=gx*.27+(gy%2)*.135; y=gy*.2
            if (abs(x)/2.5)**2.6+(abs(y)/.86)**2.6>1: continue
            r=.028; bm.faces.new([bm.verts.new(v) for v in ((x,y+r*1.5,.003),(x-r,y,.003),(x,y-r*1.5,.003),(x+r,y,.003))])
    bm.to_mesh(me); me.materials.append(ink); link(bpy.data.objects.new('dm',me))
# floor: dark carpet / herringbone
fl=mat('floor','#0C0D13' if poker else '#150B12',.6,0,.35,.25,build=wood('#0A0909','#1E1411',1.1) if poker else wood('#120708','#2A1412',1.1))
bpy.ops.mesh.primitive_plane_add(size=60,location=(0,0,-2.1)); f=bpy.context.object; f.data.materials.append(fl)
# lights
def area(loc,size,power,color,target=(0,0,0),sy=None):
    d=bpy.data.lights.new('a','AREA'); d.energy=power; d.color=color; d.size=size
    if sy: d.shape='RECTANGLE'; d.size_y=sy
    o=link(bpy.data.objects.new('a',d)); o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); return o
area((0,.3,4.6),4.2,330,(1,.86,.68),sy=1.1)
area((-6.5,3.5,3.2),2.5,260,(.55,.66,1) if poker else (.8,.55,1))
area((6.5,3.5,3.2),2.5,260,(1,.62,.42))
area((0,-6,2.6),6,90,(1,.8,.6),sy=1)
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.012,.012,.02,1); w.node_tree.nodes['Background'].inputs[1].default_value=1
# camera
cam=bpy.data.cameras.new('c'); co=link(bpy.data.objects.new('c',cam)); S.camera=co
tilt=math.radians(float(sys.argv[5]) if len(sys.argv)>5 else 33); dist=17; look=Vector((0,-.30,0))
co.location=look+Vector((0,-math.sin(tilt)*dist,math.cos(tilt)*dist)); co.rotation_euler=(look-co.location).to_track_quat('-Z','Y').to_euler()
cam.sensor_width=36; cam.lens=36*dist/9.0
S.render.engine='CYCLES'; S.cycles.samples=samples; S.cycles.use_denoising=True; S.cycles.denoiser='OPENIMAGEDENOISE'; S.cycles.max_bounces=5; S.cycles.device='CPU'
S.render.resolution_x=int(W*scale); S.render.resolution_y=int(H*scale); S.render.resolution_percentage=100
S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.35
S.render.image_settings.file_format='PNG'; S.render.filepath=out
bpy.ops.render.render(write_still=True)
