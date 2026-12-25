import bpy,math,sys
from mathutils import Vector
exec(open('/home/claude/art/scene.py').read().split("# ---- outlines")[0].split("game=sys.argv[1]")[0])
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene
def srgb(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in c)+(1,)
def mat(n,c,r=.45,m=0,coat=.3):
    M=bpy.data.materials.new(n); M.use_nodes=True; b=M.node_tree.nodes.get('Principled BSDF'); b.inputs['Base Color'].default_value=srgb(c); b.inputs['Roughness'].default_value=r; b.inputs['Metallic'].default_value=m; b.inputs['Coat Weight'].default_value=coat; return M
def lathe(name,prof,mats,seg=144,pick=None,at=(0,0)):
    vs=[];fs=[];mi=[];K=len(prof)
    for i in range(seg):
        a=2*math.pi*i/seg
        for r,z in prof: vs.append((at[0]+r*math.cos(a),at[1]+r*math.sin(a),z))
    for i in range(seg):
        j=(i+1)%seg
        for k in range(K-1): fs.append((i*K+k,j*K+k,j*K+k+1,i*K+k+1)); mi.append(pick(i/seg,k) if pick else 0)
    me=bpy.data.meshes.new(name); me.from_pydata(vs,[],fs); 
    for m in mats: me.materials.append(m)
    for p,x in zip(me.polygons,mi): p.material_index=x; p.use_smooth=k<0
    o=bpy.data.objects.new(name,me); S.collection.objects.link(o)
    return o
cols=['#D8D4CA','#B3202C','#1F4FA8','#1C1C22','#6A2BA0','#D08A1E']
iv=mat('iv','#F3ECDD'); gold=mat('g','#D9A441',.25,1)
prof=[(0,.10),(.50,.10),(.52,.115),(.60,.115),(.62,.10),(.66,.10),(.93,.10),(.985,.085),(1,.05),(1,-.05),(.985,-.085)]
for c,h in enumerate(cols):
    m=mat('c%d'%c,h); m2=iv if c else mat('dk','#2B3A66')
    def pick(u,k,m=m):
        if k in (2,): return 2
        spot=(u*8)%1<.36
        if k>=5: return 1 if spot else 0
        return 0
    lathe('chip%d'%c,prof,[m,m2,gold],pick=pick,at=(c*2.4,0))
# dealer button
lathe('d',[(0,.1),(.9,.1),(.97,.08),(1,.04),(1,-.06)],[mat('w','#F6F1E6',.3)],at=(6*2.4,0))
lathe('dr',[(.80,.102),(.86,.102)],[gold],at=(6*2.4,0))
f=bpy.data.curves.new('t','FONT'); f.body='D'; f.size=1.25; f.align_x='CENTER'; f.align_y='CENTER'; f.offset=.02; t=bpy.data.objects.new('t',f); S.collection.objects.link(t); t.location=(6*2.4,0,.105); f.materials.append(mat('k','#1A1206'))
def area(loc,size,p,c,tg=(7.2,0,0),sy=1):
    d=bpy.data.lights.new('a','AREA'); d.energy=p; d.color=c; d.size=size; d.shape='RECTANGLE'; d.size_y=sy; o=bpy.data.objects.new('a',d); S.collection.objects.link(o); o.location=loc; o.rotation_euler=(Vector(tg)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
area((7.2,5,7),18,1500,(1,.93,.82),sy=2.5); area((7.2,-7,5),18,500,(.8,.88,1),sy=2)
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.25,.25,.28,1)
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=2.4*7; co=bpy.data.objects.new('c',cam); S.collection.objects.link(co); S.camera=co
tilt=math.radians(38); look=Vector((7.2,0,0)); co.location=look+Vector((0,-math.sin(tilt)*20,math.cos(tilt)*20)); co.rotation_euler=(look-co.location).to_track_quat('-Z','Y').to_euler()
S.render.engine='CYCLES'; S.cycles.samples=96; S.cycles.use_denoising=True; S.render.film_transparent=True
S.render.resolution_x=7*128; S.render.resolution_y=112; S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.2
S.render.image_settings.file_format='PNG'; S.render.image_settings.color_mode='RGBA'; S.render.filepath='/home/claude/art/chips.png'
bpy.ops.render.render(write_still=True)
