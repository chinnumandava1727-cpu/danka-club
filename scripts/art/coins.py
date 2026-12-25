# Smooth premium coins: six denominations and the dealer coin, one row of 7. python coins.py
import bpy, math, sys
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; PX=192
def srgb(h): h=h.lstrip('#'); return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in (int(h[i:i+2],16)/255 for i in(0,2,4)))+(1,)
def mat(n,c,r,m=0,coat=0):
    M=bpy.data.materials.new(n); M.use_nodes=True; b=M.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=srgb(c); b.inputs['Roughness'].default_value=r; b.inputs['Metallic'].default_value=m; b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.06; return M
def lathe(prof,m,at,seg=256):
    K=len(prof); vs=[(at+r*math.cos(2*math.pi*i/seg),r*math.sin(2*math.pi*i/seg),z) for i in range(seg) for r,z in prof]
    fs=[(i*K+k,((i+1)%seg)*K+k,((i+1)%seg)*K+k+1,i*K+k+1) for i in range(seg) for k in range(K-1)]
    me=bpy.data.meshes.new('l'); me.from_pydata(vs,[],fs); me.materials.append(m)
    for p in me.polygons: p.use_smooth=True
    S.collection.objects.link(bpy.data.objects.new('l',me))
def arc(cx,cz,rx,rz,a0,a1,n=14): return [(cx+rx*math.cos(math.radians(a0+(a1-a0)*i/n)),cz+rz*math.sin(math.radians(a0+(a1-a0)*i/n))) for i in range(n+1)]
# body: soft round rim (like a polished pebble), a shallow dish filled with enamel, a raised centre star
def coin(k,metal,enamel,star):
    x=k*2.3
    lathe(arc(.86,.0,.14,.15,-90,90)+arc(.86,.11,.05,.04,90,180,8)+[(.78,.085)],metal,x)
    lathe([(0,.098),(.3,.096),(.6,.09),(.74,.084),(.80,.082)],enamel,x)
    lathe(arc(.655,.088,.016,.016,0,180,10),metal,x)
    n=8; R=(.46,.15); pts=[(R[i%2]*math.sin(math.pi*i/4),R[i%2]*math.cos(math.pi*i/4)) for i in range(n)]
    me=bpy.data.meshes.new('s'); me.from_pydata([(x+a,b,.097) for a,b in pts]+[(x+a*.9,b*.9,.125) for a,b in pts]+[(x,0,.17)],[],[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]+[(i+n,(i+1)%n+n,2*n) for i in range(n)]); me.materials.append(star)
    o=bpy.data.objects.new('s',me); S.collection.objects.link(o); b=o.modifiers.new('b','BEVEL'); b.width=.02; b.segments=3
gold=mat('gold','#F2B23E',.2,1); silver=mat('silver','#DDE3EE',.2,1); rose=mat('rose','#E9A07C',.2,1)
for k,(m,e) in enumerate([(silver,'#EEF2FA'),(gold,'#C8102E'),(silver,'#1550D8'),(gold,'#0E0F14'),(gold,'#6A22CC'),(gold,'#FFC93A')]): coin(k,m,mat(f'e{k}',e,.3,.0 if k<5 else .25,1),m)
x=6*2.3; lathe(arc(.86,.0,.14,.15,-90,90)+arc(.86,.11,.05,.04,90,180,8)+[(.78,.085)],gold,x); lathe([(0,.098),(.8,.084)],mat('iv','#FFFDF6',.3,0,1),x)
f=bpy.data.curves.new('t','FONT'); f.body='D'; f.size=1.15; f.align_x='CENTER'; f.align_y='CENTER'; f.offset=.03; t=bpy.data.objects.new('t',f); S.collection.objects.link(t); t.location=(x,0,.102); f.materials.append(mat('ink','#1A1206',.4))
def area(loc,sx,sy,p,c=(1,1,1)):
    d=bpy.data.lights.new('a','AREA'); d.energy=p; d.color=c; d.shape='RECTANGLE'; d.size=sx; d.size_y=sy; o=bpy.data.objects.new('a',d); S.collection.objects.link(o); o.location=loc; o.rotation_euler=(Vector((6.9,0,0))-Vector(loc)).to_track_quat('-Z','Y').to_euler()
area((6.9,7,5),26,2.2,900,(1,.97,.92)); area((6.9,-6,7),26,3,420,(.9,.95,1)); area((6.9,1,9),26,.8,260)
w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.22,.23,.27,1)
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=2.3*7; co=bpy.data.objects.new('c',cam); S.collection.objects.link(co); S.camera=co
a=math.radians(34); L=Vector((6.9,0,0)); co.location=L+Vector((0,-math.sin(a)*20,math.cos(a)*20)); co.rotation_euler=(L-co.location).to_track_quat('-Z','Y').to_euler()
S.render.engine='CYCLES'; S.cycles.samples=64; S.cycles.use_denoising=True; S.render.film_transparent=True; S.render.resolution_x=7*PX; S.render.resolution_y=int(PX*.875); S.view_settings.view_transform='Standard'; S.view_settings.exposure=-.12
S.render.image_settings.file_format='PNG'; S.render.image_settings.color_mode='RGBA'; S.render.filepath='/home/claude/art/coins.png'; bpy.ops.render.render(write_still=True)
