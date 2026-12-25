# Twelve original 3D player characters (busts) built from sculpted primitives.
import bpy, math, sys, random
from mathutils import Vector, noise
def srgb(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in c)+(1,)
def M(c,r=.5,m=0,sss=0,coat=0,sheen=0):
    k=(c,r,m,sss,coat,sheen)
    if k in M.c: return M.c[k]
    x=bpy.data.materials.new(c); x.use_nodes=True; b=x.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value=srgb(c); b.inputs['Roughness'].default_value=r; b.inputs['Metallic'].default_value=m
    b.inputs['Subsurface Weight'].default_value=sss; b.inputs['Subsurface Radius'].default_value=(.12,.05,.03); b.inputs['Coat Weight'].default_value=coat; b.inputs['Sheen Weight'].default_value=sheen
    M.c[k]=x; return x
M.c={}
def add(o,m):
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth=True
    return o
def ball(loc,s,m,rot=(0,0,0),f=None,seg=64):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=seg//2,radius=1,location=(0,0,0)); o=bpy.context.object
    if f:
        for v in o.data.vertices: v.co=Vector(f(*v.co))
    o.scale=s if isinstance(s,tuple) else (s,s,s); o.rotation_euler=rot; o.location=loc
    return add(o,m)
def tube(pts,rad,m,taper=None):
    c=bpy.data.curves.new('t','CURVE'); c.dimensions='3D'; c.bevel_depth=rad; c.bevel_resolution=8; c.use_fill_caps=True; c.resolution_u=16
    s=c.splines.new('NURBS'); s.points.add(len(pts)-1); s.use_endpoint_u=True; s.order_u=min(4,len(pts))
    for i,p in enumerate(pts): s.points[i].co=(*p,1); s.points[i].radius=taper[i] if taper else 1
    c.materials.append(m); o=bpy.data.objects.new('t',c); bpy.context.scene.collection.objects.link(o); return o
def remesh(objs,vox,m,smooth=6):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]
    bpy.ops.object.convert(target='MESH'); 
    if len(objs)>1: bpy.ops.object.join()
    o=bpy.context.object; bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    r=o.modifiers.new('r','REMESH'); r.mode='VOXEL'; r.voxel_size=vox; r.use_smooth_shade=True
    s=o.modifiers.new('s','SMOOTH'); s.factor=.5; s.iterations=smooth
    add(o,m); return o
def strands(o,amp,freq,stretch=(6,6,1.2)):
    # comb-like grooves so hair reads as hair
    bpy.context.view_layer.objects.active=o
    for md in list(o.modifiers):
        try: bpy.ops.object.modifier_apply(modifier=md.name)
        except Exception: pass
    for v in o.data.vertices:
        n=v.normal.copy(); a=math.atan2(v.co.x,-v.co.y+.1)
        d=math.sin(a*freq+v.co.z*2.2+noise.noise(v.co*2.5)*2.4)*amp; v.co+=n*d
    return o
def head(P):
    skin=M(P['skin'],.48,0,.25); lip=M(P['lip'],.42,0,.2); H=[]
    f=P['fem']
    jaw=.80 if f else .88
    def hf(x,y,z):
        k=1
        if z<0: k=1-(1-jaw)*min(1,-z*1.25)-(.10 if f else .05)*max(0,-z-.55)
        y2=y*(1.02 if y<0 else 1.0)
        return (x*k,y2*k*(1 if y>0 else .97),z*(1.0 if z>0 else 1.03))
    H.append(ball((0,0,0),(.80,.84,1.0),skin,f=hf))
    H.append(ball((0,-.60,-.64),(.24 if f else .30,.20,.16),skin))            # chin
    H.append(ball((-.34,-.545,-.20),(.26,.17,.22),skin)); H.append(ball((.34,-.545,-.20),(.26,.17,.22),skin)) # cheeks
    H.append(ball((0,-.84,-.16),(.115 if f else .14,.13,.10),skin)); H.append(ball((-.09,-.80,-.18),(.075,.08,.06),skin)); H.append(ball((.09,-.80,-.18),(.075,.08,.06),skin))
    H.append(tube([(0,-.70,.22),(0,-.78,.04),(0,-.86,-.12)],.075 if f else .09,skin,[.6,.8,1]))
    H.append(ball((-.30,-.66,.30),(.24,.10,.07),skin,(0,.12,0))); H.append(ball((.30,-.66,.30),(.24,.10,.07),skin,(0,-.12,0)))
    for s in (-1,1): H.append(ball((s*.80,.02,.0),(.09,.17,.22),skin,(0,s*.15,0)))
    H.append(tube([(0,.05,-.6),(0,.1,-1.5)],.34 if f else .43,skin))
    remesh(H,.032,skin,14)
    for s in (-1,1):                                                       # eyes
        ex,ey,ez=s*.285,-.665,.12
        ball((ex,ey,ez),(.150,.115,.112 if f else .100),M('#F7F3EC',.15,0,0,1))
        ball((ex-s*.006,ey-.082,ez+.002),(.076,.040,.076),M(P.get('iris','#3A2114'),.15,0,0,1))
        ball((ex-s*.006,ey-.112,ez+.002),(.040,.016,.040),M('#050304',.1,0,0,1))
        ball((ex+.028,ey-.124,ez+.034),(.015,.008,.015),M('#FFFFFF',.1))
        lid=M(P['lid'],.5,0,.2)
        tube([(ex-.165,ey-.04,ez+.015),(ex-.08,ey-.118,ez+.098),(ex+.06,ey-.120,ez+.100),(ex+.165,ey-.04,ez+.02)],.030,lid,[.5,1,1,.5])
        if f: tube([(ex-s*.15,ey-.07,ez+.05),(ex-s*.05,ey-.135,ez+.100),(ex+s*.09,ey-.115,ez+.085),(ex+s*.205,ey-.03,ez+.07)],.016,M('#0B0707',.4),[.3,1,1,.3])
        br=M(P['brow'],.7); w=1 if f else 1.6
        tube([(s*.12,-.775,.315),(s*.25,-.775,.375),(s*.40,-.70,.365),(s*.50,-.60,.30)],.024*w,br,[.9,1.1,.9,.35])
    sm=P.get('smile',.05)
    tube([(-.20,-.71,-.40+sm),(-.09,-.795,-.425),(0,-.81,-.42),(.09,-.795,-.425),(.20,-.71,-.40+sm)],.034,lip,[.35,1,.9,1,.35])
    tube([(-.17,-.71,-.415+sm*.8),(-.07,-.785,-.475),(.07,-.785,-.475),(.17,-.71,-.415+sm*.8)],.045 if f else .040,lip,[.3,1,1,.3])
def cap(m,front=.42,back=-.5,side=-.05,thick=1.07,amp=.012,freq=26,top=0):
    """a hair cap hugging the skull: hairline at z=front over the forehead, down to `back` behind"""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=160,ring_count=100,radius=1); o=bpy.context.object
    import bmesh
    bm=bmesh.new(); bm.from_mesh(o.data)
    def line(x,y):
        sx=abs(x)
        if y<-.25: return front+.05*math.cos(x*5)-(1.05*max(0,sx-.60))
        a=front+.05*math.cos(x*5)-(1.05*max(0,sx-.60))
        return a+(side-a)*min(1,(y+.25)/.22) if y<-.03 else side+(back-side)*min(1,(y+.03)/.45)
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if v.co.z<line(v.co.x,v.co.y)],context='VERTS'); bm.to_mesh(o.data)
    for v in o.data.vertices:
        c=v.co; e=min(1,max(0,(c.z-line(c.x,c.y))/.22)); k=1.012+(thick+.035-1.012)*(1-(1-e)**2)+top*max(0,c.z)**2; v.co=Vector((c.x*.80*k,c.y*.84*k,c.z*1.0*k))
    sd=o.modifiers.new('so','SOLIDIFY'); sd.thickness=.05; sd.offset=-1
    bpy.ops.object.modifier_apply(modifier='so')
    for v in o.data.vertices:
        n=v.normal.copy(); a=math.atan2(v.co.x,v.co.z+.4); v.co+=n*math.sin(a*freq+noise.noise(v.co*3)*2)*amp
    return add(o,m)
def lock(pts,r,m,t=None): return tube(pts,r,m,t)
def beard(m,full=True,amp=.01):
    B=[]
    for s in (-1,1):
        B.append(tube([(s*.76,-.10,-.02),(s*.74,-.30,-.38),(s*.52,-.58,-.66),(s*.22,-.74,-.80),(0,-.78,-.82)],.12,m,[.5,.9,1.2,1.3,1.3]))
        if full: B.append(tube([(s*.70,-.32,-.30),(s*.50,-.62,-.48),(s*.30,-.74,-.60),(0,-.80,-.66)],.10,m,[.6,1,1.1,1.0]))
        B.append(tube([(s*.02,-.86,-.315),(s*.14,-.82,-.325),(s*.25,-.735,-.40),(s*.30,-.69,-.55)],.050,m,[1,1,.9,.9]))
    o=remesh(B,.026,m,3); return strands(o,amp,34)
def stache(m,r=.06,curl=0):
    B=[tube([(s*.01,-.875,-.30),(s*.13,-.84,-.31),(s*.26,-.745,-.355+curl),(s*.34,-.66,-.33+curl*2)],r,m,[1,1.1,.7,.2]) for s in (-1,1)]; return strands(remesh(B,.02,m,2),.008,40)
def body(P):
    c=M(P['cloth'],P.get('crough',.7),0,0,0,P.get('sheen',.4)); f=P['fem']; w=.95 if f else 1.18
    remesh([ball((0,.12,-2.05),(w,.55,.72),c),ball((-w*.72,.12,-1.92),(.42,.44,.52),c),ball((w*.72,.12,-1.92),(.42,.44,.52),c),tube([(0,.1,-1.2),(0,.1,-1.6)],.45 if f else .54,c)],.045,c,8)
    st=P.get('style')
    if st=='blazer':
        sh=M(P['shirt'],.8)
        ball((0,-.30,-1.72),(.30,.20,.45),sh)
        for s in (-1,1): tube([(s*.42,-.05,-1.12),(s*.34,-.40,-1.42),(s*.16,-.56,-1.85),(s*.06,-.60,-2.2)],.13,M(P['lapel'],.6,0,0,0,.4),[.7,1.1,1.1,.6])
    if st in('kurta','shirt'):
        for s in (-1,1): tube([(s*.06,-.44,-1.42),(s*.26,-.36,-1.22),(s*.44,-.02,-1.10),(s*.36,.36,-1.05)],.075,M(P['lapel'],.7,0,0,0,.3),[.8,1.1,1.1,1])
        for k in range(3): ball((0,-.52-.015*k,-1.62-.19*k),.028,M(P.get('btn','#D9A441'),.3,1))
    if st=='saree':
        g=M('#E0AE4A',.35,.8); d=M(P['lapel'],.55,0,0,0,.6)
        for k in range(5): tube([(-.95+.07*k,.05,-1.52-.03*k),(-.45+.07*k,-.45,-1.62-.06*k),(.15+.05*k,-.62,-1.98-.05*k),(.7,-.50,-2.5)],.075,d)
        tube([(-.62,-.02,-1.42),(-.12,-.52,-1.60),(.42,-.62,-1.95),(.95,-.42,-2.4)],.030,g)
    if st=='hoodie':
        h=M(P['lapel'],.85,0,0,0,.5)
        tube([(0,-.52,-1.50),(.40,-.34,-1.28),(.56,.15,-1.05),(.32,.55,-.92),(0,.66,-.90),(-.32,.55,-.92),(-.56,.15,-1.05),(-.40,-.34,-1.28),(0,-.52,-1.50)],.15,h)
        for s in (-1,1): tube([(s*.14,-.62,-1.52),(s*.15,-.68,-1.8),(s*.17,-.66,-2.1)],.022,M('#EDE6D8',.8))
    if P.get('neck'):
        g=M('#E6B450',.22,1)
        n=17
        for i in range(n):
            a=math.pi*(.08+.84*i/(n-1)); ball((.44*math.cos(a),-.08-.42*math.sin(a),-1.18-.26*math.sin(a)),.036,g,seg=16)
        ball((0,-.54,-1.53),(.07,.04,.09),M('#B3122B',.1,0,0,1))
def glasses(m,round_=True):
    for s in (-1,1):
        bpy.ops.mesh.primitive_torus_add(major_radius=.215,minor_radius=.020,major_segments=64,minor_segments=12,location=(s*.285,-.835,.10),rotation=(math.pi/2,0,s*.12)); o=bpy.context.object; o.scale=(1.05,.95 if round_ else .8,1); add(o,m)
        tube([(s*.50,-.80,.14),(s*.72,-.5,.14),(s*.84,-.05,.10)],.018,m)
    tube([(-.075,-.865,.13),(0,-.885,.15),(.075,-.865,.13)],.018,m)
def ears(m):
    for s in (-1,1): ball((s*.86,-.02,-.27),(.045,.045,.06),m,seg=24); ball((s*.86,-.02,-.38),(.075,.05,.085),m,seg=24)
BK='#0E0A09'; BR='#2A1710'; GY='#8E8B88'
def hair(k,m):
    if k=='short': cap(m,.52,-.45,-.02,1.075,top=.05); 
    if k=='quiff':
        cap(m,.55,-.45,0,1.06); B=[tube([(-.42+.14*i,-.66,.62),(-.44+.15*i,-.86,.90),(-.36+.13*i,-.62,1.16),(-.26+.09*i,.0,1.14)],.155,m,[.6,1.1,1.1,.6]) for i in range(7)]; strands(remesh(B,.04,m,3),.016,22)
    if k=='wavy':
        cap(m,.5,-.6,-.15,1.10,amp=.03,freq=14,top=.06); random.seed(4)
        B=[tube([(-.6+.15*i,-.52-.1*random.random(),.72),(-.55+.14*i,-.80,.80-.1*random.random()),(-.62+.17*i,-.80,.55)],.12,m,[1,1,.35]) for i in range(8)]; strands(remesh(B,.035,m,2),.02,18)
    if k=='long':
        cap(m,.60,-.6,-.2,1.09,top=.03); B=[]
        for s in (-1,1):
            for j in range(5): B.append(tube([(s*.05,-.55+.18*j,1.0-.02*j),(s*.62,-.55+.2*j,.70),(s*(.88+.02*j),-.22+.2*j,.0),(s*(.92-.03*j),-.10+.17*j,-.9),(s*(.86-.05*j),-.24+.15*j,-1.75)],.15,m,[.6,.9,1.05,1.15,.7]))
        strands(remesh(B,.04,m,4),.016,30)
    if k=='curly':
        cap(m,.5,-.5,-.1,1.08); random.seed(9)
        for i in range(210):
            u=random.random()*2*math.pi; z=random.uniform(-.55,1); r=math.sqrt(max(0,1-z*z)); x,y=r*math.cos(u),r*math.sin(u)
            if y<-.30 and z<.60: continue
            ball((x*.94,y*.96+.04,z*1.08+.04),random.uniform(.13,.19),m,seg=16)
    if k=='bun':
        cap(m,.56,-.5,-.05,1.055,amp=.010,freq=40); strands(ball((0,.55,.92),(.42,.40,.36),m),.014,26); 
    if k=='braid':
        cap(m,.58,-.55,-.1,1.07,freq=34)
        for i in range(9): ball((.62+.10*math.sin(i*1.0)+.05*(i%2)-.02*i,-.16-.05*min(i,4),-.50-.17*i),(.165-.006*i,.135,.13),m,(0,.6*(1 if i%2 else -1),0),seg=32)
        tube([(.70,.35,-.1),(.78,.15,-.35),(.66,-.12,-.55)],.17,m)
    if k=='turban':
        C=Vector((0,.06,.50)); R=Vector((.90,.93,.74))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=64,ring_count=40,radius=1); o=bpy.context.object
        for v in o.data.vertices: v.co=Vector((C.x+R.x*v.co.x,C.y+R.y*v.co.y,max(.30+.10*v.co.y*-1, C.z+R.z*v.co.z)))
        add(o,m)
        def on(p,off=.015):
            d=Vector(((p[0]-C.x)/R.x,(p[1]-C.y)/R.y,(p[2]-C.z)/R.z)); d.normalize(); return (C.x+(R.x+off)*d.x,C.y+(R.y+off)*d.y,C.z+(R.z+off)*d.z)
        # folds sweep from one side, low, across the forehead and up over the other side: they cross in a V
        for i in range(7):
            for s in ((-1,1) if i%2 else (1,-1)):
                z=.40+.115*i; P=[]
                for q in range(13):
                    u=q/12; ang=-math.pi/2+s*(1-2*u)*1.75
                    P.append(on((math.cos(ang)*1.0,.06+math.sin(ang)*1.0,z-.05*(1-u)*1.6+.30*u**1.6-.02*i*u)))
                tube(P,.062,m,[.7]+[1]*11+[.7])
        inner=M('#B3122B',.8); tube([on((-.34,-.9,.40),.02),on((0,-.98,.62),.03),on((.34,-.9,.40),.02)],.045,inner)
CH=[
 dict(fem=0,skin='#A9714B',lid='#8F5B3A',lip='#8E4A3C',brow=BK,hair='short',hc=BK,beard=1,style='blazer',cloth='#1B2A4E',shirt='#F2EEE6',lapel='#16223F',bg='#1F3A6E'),
 dict(fem=1,skin='#B9825A',lid='#9C6544',lip='#B02C3C',brow=BK,hair='long',hc='#160C0A',style='saree',cloth='#6E1026',lapel='#8E1733',neck=1,bg='#6B1D3A',bindi=1),
 dict(fem=0,skin='#9C6642',lid='#824F31',lip='#7F4235',brow=BK,hair='short',hc=BK,stache=1,glasses=1,style='kurta',cloth='#EFE8DA',lapel='#E2D7C0',bg='#7A4A14'),
 dict(fem=1,skin='#8E5B3B',lid='#74462B',lip='#A5434A',brow=BK,hair='curly',hc='#1B0F0B',style='hoodie',cloth='#15161B',lapel='#1E2027',bg='#0F5A66',earr=1),
 dict(fem=0,skin='#AF7A54',lid='#94603F',lip='#8E5145',brow=GY,hair='short',hc='#A5A19C',beard=1,style='blazer',cloth='#34363D',shirt='#E9E4DA',lapel='#292B31',bg='#3B3F52'),
 dict(fem=1,skin='#C08A62',lid='#A46D4B',lip='#C0384A',brow=BK,hair='bun',hc=BK,style='kurta',cloth='#0E6A72',lapel='#0B565D',earr=1,neck=1,bg='#5A2A7A',bindi=1),
 dict(fem=0,skin='#B27C55',lid='#966140',lip='#93513F',brow=BK,hair='quiff',hc='#140D0B',style='hoodie',cloth='#A11D2B',lapel='#8A1622',bg='#23244A'),
 dict(fem=1,skin='#A66F49',lid='#8B5839',lip='#A83E48',brow=BK,hair='long',hc=BR,glasses=2,style='blazer',cloth='#E8DCC6',shirt='#7A2436',lapel='#DCCDB2',bg='#1D4E7A'),
 dict(fem=0,skin='#A56E48',lid='#8B5838',lip='#86483A',brow=BK,hair='turban',hc='#E07A12',beard=1,style='blazer',cloth='#20242F',shirt='#F0ECE4',lapel='#181B24',bg='#7A2B12'),
 dict(fem=1,skin='#99633F',lid='#7F4C2E',lip='#B23A4C',brow=BK,hair='braid',hc='#120A09',style='kurta',cloth='#5B2A8C',lapel='#D9A441',earr=1,bg='#8A1E5A',bindi=1),
]
def render(i,out,px,sm):
    bpy.ops.wm.read_factory_settings(use_empty=True); M.c.clear(); S=bpy.context.scene; P=CH[i]
    head(P); body(P); hm=M(P['hc'],.42 if P['hair']!='turban' else .75,0,0,0,.3); hair(P['hair'],hm)
    bm=M('#A5A19C' if P['brow']==GY else BK,.6)
    if P.get('beard'): beard(bm)
    if P.get('stache'): stache(bm,.065,.01)
    if P.get('glasses')==1: glasses(M('#C99A3E',.2,1))
    if P.get('glasses')==2: glasses(M('#241512',.25,0,0,1),False)
    if P.get('earr'): ears(M('#E6B450',.2,1))
    if P.get('bindi'): ball((0,-.835,.36),(.032,.016,.032),M('#B3122B',.3),seg=24)
    # backdrop
    b=bpy.data.materials.new('bg'); b.use_nodes=True; nt=b.node_tree; nt.nodes.clear(); o=nt.nodes.new('ShaderNodeOutputMaterial'); e=nt.nodes.new('ShaderNodeEmission'); g=nt.nodes.new('ShaderNodeTexGradient'); g.gradient_type='SPHERICAL'; r=nt.nodes.new('ShaderNodeValToRGB'); t=nt.nodes.new('ShaderNodeTexCoord'); mp=nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(.27,.27,.27)
    r.color_ramp.elements[0].color=tuple(x*.10 for x in srgb(P['bg'])[:3])+(1,); r.color_ramp.elements[1].color=tuple(min(1,x*1.5) for x in srgb(P['bg'])[:3])+(1,)
    L=nt.links.new; L(t.outputs['Object'],mp.inputs[0]); L(mp.outputs[0],g.inputs[0]); L(g.outputs[0],r.inputs[0]); L(r.outputs[0],e.inputs[0]); L(e.outputs[0],o.inputs[0])
    bpy.ops.mesh.primitive_plane_add(size=16,location=(0,4,0),rotation=(math.pi/2,0,0)); bpy.context.object.data.materials.append(b)
    def area(loc,size,p,c,tg=(0,-.3,-.1)):
        d=bpy.data.lights.new('a','AREA'); d.energy=p; d.color=c; d.size=size; o=bpy.data.objects.new('a',d); S.collection.objects.link(o); o.location=loc; o.rotation_euler=(Vector(tg)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
    area((-2.6,-4.2,2.6),2.4,250,(1,.93,.84)); area((3.4,-3.2,.8),3,80,(.85,.9,1)); area((3.0,2.2,2.6),1.6,260,(1,.78,.5)); area((-3.2,2.0,2.0),1.6,200,(.6,.72,1))
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.10,.10,.13,1)
    cam=bpy.data.cameras.new('c'); cam.lens=85; co=bpy.data.objects.new('c',cam); S.collection.objects.link(co); S.camera=co
    look=Vector((0,0,-.16)); co.location=(.0,-7.6,.12); co.rotation_euler=(look-co.location).to_track_quat('-Z','Y').to_euler()
    S.render.engine='CYCLES'; S.cycles.samples=sm; S.cycles.use_denoising=True; S.cycles.max_bounces=5
    S.render.resolution_x=S.render.resolution_y=px; S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.45
    S.render.filepath=out; bpy.ops.render.render(write_still=True)
