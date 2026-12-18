"""bpy helpers shared by the cinema build scripts (Blender 5.2 LTS API)."""
from __future__ import annotations

import math
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[4]
ASSETS = ROOT / "artifacts/frontend/cinema/assets"


def collection(name: str, parent: bpy.types.Collection | None = None) -> bpy.types.Collection:
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    par = parent or bpy.context.scene.collection
    if col.name not in par.children:
        par.children.link(col)
    return col


def grid_mesh(name: str, xs: np.ndarray, ys: np.ndarray, z: np.ndarray, keep: np.ndarray | None = None,
              uv_scale: float = 1.0) -> bpy.types.Mesh:
    """Regular grid mesh from 1-D xs (nx), ys (ny), z (ny, nx). keep (ny-1, nx-1) masks quads. UV = world xy * uv_scale."""
    ny, nx = z.shape
    X, Y = np.meshgrid(xs, ys)
    co = np.stack([X, Y, z], -1).reshape(-1, 3).astype(np.float32)
    i = np.arange(ny * nx).reshape(ny, nx)
    quads = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    if keep is not None:
        quads = quads[keep.reshape(-1)]
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(co))
    me.vertices.foreach_set("co", co.ravel())
    me.loops.add(quads.size)
    me.loops.foreach_set("vertex_index", quads.ravel().astype(np.int32))
    me.polygons.add(len(quads))
    me.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4, dtype=np.int32))
    me.polygons.foreach_set("loop_total", np.full(len(quads), 4, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", np.ones(len(quads), dtype=bool))
    uv = me.uv_layers.new(name="UVMap")
    uv.data.foreach_set("uv", (co[quads.ravel(), :2] * uv_scale).ravel())
    me.update(calc_edges=True)
    me.validate(clean_customdata=False)
    return me


def point_attr(me: bpy.types.Mesh, name: str, values: np.ndarray, kind: str = "FLOAT") -> None:
    a = me.attributes.get(name) or me.attributes.new(name, kind, "POINT")
    key = "vector" if kind == "FLOAT_VECTOR" else "value"
    a.data.foreach_set(key, np.ascontiguousarray(values, dtype=np.float32).ravel())


def link_obj(name: str, data, col: bpy.types.Collection) -> bpy.types.Object:
    ob = bpy.data.objects.new(name, data)
    col.objects.link(ob)
    return ob


# ----------------------------------------------------------------- shader node helpers
class NT:
    """Tiny node-tree builder: nt.n('ShaderNodeMath', operation='MULTIPLY', inputs={1: 2.0})."""

    def __init__(self, tree):
        self.t = tree
        self.x = 0

    def n(self, kind: str, inputs: dict | None = None, **props):
        node = self.t.nodes.new(kind)
        node.location = (self.x, 0)
        self.x += 40
        for k, v in props.items():
            setattr(node, k, v)
        for k, v in (inputs or {}).items():
            node.inputs[k].default_value = v
        return node

    def l(self, a, b):  # noqa: E743 - link(output socket, input socket)
        self.t.links.new(a, b)
        return b

    def math(self, op: str, a, b=None, clamp: bool = False):
        m = self.n("ShaderNodeMath", operation=op, use_clamp=clamp)
        for idx, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                m.inputs[idx].default_value = v
            else:
                self.l(v, m.inputs[idx])
        return m.outputs[0]

    def mix(self, fac, a, b, data_type: str = "RGBA", blend: str = "MIX"):
        m = self.n("ShaderNodeMix", data_type=data_type, blend_type=blend)
        idx = {"RGBA": (6, 7, 2), "FLOAT": (2, 3, 1), "VECTOR": (4, 5, 3)}[data_type]
        for sock, v in zip((m.inputs[0], m.inputs[idx[0]], m.inputs[idx[1]]), (fac, a, b)):
            if isinstance(v, (int, float)):
                sock.default_value = v
            elif isinstance(v, tuple):
                sock.default_value = v
            else:
                self.l(v, sock)
        return m.outputs[idx[2]] if data_type != "RGBA" else m.outputs[2]

    def attr(self, name: str, kind: str = "GEOMETRY"):
        return self.n("ShaderNodeAttribute", attribute_name=name, attribute_type=kind)


def new_material(name: str):
    m = bpy.data.materials.get(name)
    if m:
        bpy.data.materials.remove(m)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes.clear()
    return m, NT(m.node_tree)


def ph_maps(asset_id: str) -> dict[str, Path]:
    d = ASSETS / "polyhaven" / asset_id
    out = {}
    for p in d.iterdir():
        for key, tag in (("diff", "_diff_"), ("nor", "_nor_gl_"), ("rough", "_rough_"), ("disp", "_disp_")):
            if tag in p.name:
                out[key] = p
    return out


def image(path: Path, non_color: bool):
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = "Non-Color" if non_color else "sRGB"
    return img


def pbr_sample(nt: NT, asset_id: str, vector, projection: str = "FLAT"):
    """Sample a Poly Haven set at `vector`. Returns dict of sockets: color, rough, normal (map output), disp."""
    maps = ph_maps(asset_id)
    out = {}
    for key, nc in (("diff", False), ("rough", True), ("nor", True), ("disp", True)):
        if key not in maps:
            continue
        tex = nt.n("ShaderNodeTexImage", image=image(maps[key], nc), projection=projection, interpolation="Cubic" if key == "disp" else "Linear")
        if projection == "BOX":
            tex.projection_blend = 0.25
        nt.l(vector, tex.inputs["Vector"])
        out[key] = tex.outputs["Color"]
    return out


def tex_coord_scaled(nt: NT, scale: float, source: str = "UV", rot_deg: float = 0.0):
    tc = nt.n("ShaderNodeTexCoord")
    mp = nt.n("ShaderNodeMapping", inputs={"Scale": (scale, scale, scale), "Rotation": (0, 0, math.radians(rot_deg))})
    nt.l(tc.outputs[source], mp.inputs["Vector"])
    return mp.outputs["Vector"]


# ----------------------------------------------------------------- geometry-nodes instancing
def instancer(name: str, points_obj: bpy.types.Object, proto_col: bpy.types.Collection) -> None:
    """Points carrying attributes proto(int), rot(vector, euler rad), scale(vector) instance children of proto_col."""
    ng = bpy.data.node_groups.new(name, "GeometryNodeTree")
    ng.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    nodes, links = ng.nodes, ng.links
    gi, go = nodes.new("NodeGroupInput"), nodes.new("NodeGroupOutput")
    ci = nodes.new("GeometryNodeCollectionInfo")
    ci.inputs["Collection"].default_value = proto_col
    ci.inputs["Separate Children"].default_value = True
    ci.inputs["Reset Children"].default_value = True
    ci.transform_space = "ORIGINAL"
    iop = nodes.new("GeometryNodeInstanceOnPoints")
    iop.inputs["Pick Instance"].default_value = True
    na_p = nodes.new("GeometryNodeInputNamedAttribute"); na_p.data_type = "INT"; na_p.inputs["Name"].default_value = "proto"
    na_r = nodes.new("GeometryNodeInputNamedAttribute"); na_r.data_type = "FLOAT_VECTOR"; na_r.inputs["Name"].default_value = "rot"
    na_s = nodes.new("GeometryNodeInputNamedAttribute"); na_s.data_type = "FLOAT_VECTOR"; na_s.inputs["Name"].default_value = "scale"
    e2r = nodes.new("FunctionNodeEulerToRotation")
    links.new(gi.outputs["Geometry"], iop.inputs["Points"])
    links.new(ci.outputs["Instances"], iop.inputs["Instance"])
    links.new(na_p.outputs["Attribute"], iop.inputs["Instance Index"])
    links.new(na_r.outputs["Attribute"], e2r.inputs["Euler"])
    links.new(e2r.outputs["Rotation"], iop.inputs["Rotation"])
    links.new(na_s.outputs["Attribute"], iop.inputs["Scale"])
    links.new(iop.outputs["Instances"], go.inputs["Geometry"])
    mod = points_obj.modifiers.new(name, "NODES")
    mod.node_group = ng


def points_object(name: str, pos: np.ndarray, proto: np.ndarray, rot: np.ndarray, scale: np.ndarray,
                  col: bpy.types.Collection) -> bpy.types.Object:
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(pos))
    me.vertices.foreach_set("co", pos.astype(np.float32).ravel())
    pa = me.attributes.new("proto", "INT", "POINT")
    pa.data.foreach_set("value", proto.astype(np.int32))
    point_attr(me, "rot", rot, "FLOAT_VECTOR")
    point_attr(me, "scale", scale, "FLOAT_VECTOR")
    return link_obj(name, me, col)


def camera_rotation(heading_deg: float, pitch_deg: float, roll_deg: float = 0.0) -> tuple[float, float, float]:
    """Compass heading (0=N, 90=E) + pitch (negative = down) -> Blender camera euler XYZ."""
    return (math.radians(90 + pitch_deg), math.radians(roll_deg), math.radians(-heading_deg))
