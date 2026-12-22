"""Blender background utility. Pass original Poly Haven glTF and output .bin after --."""
import bpy, sys, struct, pathlib
src, dest = sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(pathlib.Path(src).resolve()),merge_vertices=True)
obj=next(o for o in bpy.context.scene.objects if o.type=='MESH')
mod=obj.modifiers.new('reduce','DECIMATE')
mod.use_collapse_triangulate=True
with open(dest,'wb') as f:
    for target in [9500,1650,190]:
        mod.ratio=target/len(obj.data.polygons)
        bpy.context.view_layer.update()
        geom=obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        verts={}
        indices=[]
        for loop in geom.loops:
            v=geom.vertices[loop.vertex_index]
            x,y,z=v.co
            nx,ny,nz=v.normal
            u,t=geom.uv_layers.active.data[loop.index].uv
            key=(x,z,-y,nx,nz,-ny,u,t)
            indices.append(verts.setdefault(key,len(verts)))
        print('LOD:',len(verts),len(indices)//3)
        f.write(struct.pack('<II',len(verts),len(indices)))
        for v in verts:f.write(struct.pack('<8f',*v))
        f.write(struct.pack('<%dH'%len(indices),*indices))
