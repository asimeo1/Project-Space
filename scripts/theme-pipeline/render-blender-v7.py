#!/usr/bin/env python3
"""
Lane A — Blender 3D PBR Headless Artwork & Animation Renderer (Phase 9.5 V7).

Renders authentic 3D raytraced / PBR-shaded transparent RGBA assets and 8-frame 3D turntable
animations using Blender 5.x headless Python for the 5 3D-native Project Space aesthetics:
  - aero-paradise (translucent aqua glass orbs, water rings, crystal prisms)
  - liquid-chrome (molten mirror-chrome sculpted torus, metallic droplets, silver crests)
  - cyberwave (machined titanium HUD rings, glowing cyan wireframe polyhedra)
  - jelly-hardware (translucent atomic-teal candy plastic geometric buttons & housings)
  - virtual-sunset (pastel vaporwave marble columns, chrome sun-rings, geometric pyramids)
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import bpy  # type: ignore

OUT_ROOT = Path(
    os.environ.get(
        "V7_BLENDER_OUT",
        "/Users/asimeonov/Documents/project-space-theme-master-vault/v7-masters/blender",
    )
)
OUT_ROOT.mkdir(parents=True, exist_ok=True)


def reset_scene(res_x: int = 320, res_y: int = 320) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    # Use EEVEE for fast, crisp metallic/glass PBR renders with alpha transparency
    for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE", "CYCLES"):
        try:
            scene.render.engine = engine
            break
        except Exception:
            continue
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # Studio bright reflection environment so metallic=1.0 chrome gleams cleanly
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg_node = world.node_tree.nodes.get("Background")
    if bg_node:
        bg_node.inputs["Color"].default_value = (0.72, 0.80, 0.92, 1.0)
        bg_node.inputs["Strength"].default_value = 1.6

    # Studio 3-point lighting
    cam_data = bpy.data.cameras.new("Camera")
    cam_obj = bpy.data.objects.new("Camera", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, -4.2, 1.35)
    cam_obj.rotation_euler = (math.radians(73), 0.0, 0.0)
    scene.camera = cam_obj

    lights = [
        ("KeyLight", (3.2, -3.5, 4.0), 420.0, (1.0, 0.98, 0.96)),
        ("FillLight", (-3.4, -2.2, 2.2), 210.0, (0.78, 0.92, 1.0)),
        ("RimLight", (0.0, 3.8, 3.0), 340.0, (0.85, 0.95, 1.0)),
    ]
    for name, loc, energy, color in lights:
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = 2.6
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.location = loc
        scene.collection.objects.link(lobj)


def make_material(
    name: str,
    base_color: tuple[float, float, float, float],
    metallic: float = 0.0,
    roughness: float = 0.15,
    emission: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Alpha" in bsdf.inputs:
            bsdf.inputs["Alpha"].default_value = alpha
        if emission and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_smooth(obj) -> None:
    if obj.type == "MESH":
        for poly in obj.data.polygons:
            poly.use_smooth = True


def render_object_set(
    theme: str,
    primary_mat_cfg: dict,
    accent_mat_cfg: dict,
) -> None:
    theme_dir = OUT_ROOT / theme
    theme_dir.mkdir(parents=True, exist_ok=True)

    # 1. Sculpted 3D Emblem Orb + Orbiting Ring (ornament)
    reset_scene(320, 320)
    m1 = make_material(f"{theme}_m1", **primary_mat_cfg)
    m2 = make_material(f"{theme}_m2", **accent_mat_cfg)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=0.82, location=(0, 0, 0.25))
    sph = bpy.context.active_object
    sph.data.materials.append(m1)
    add_smooth(sph)

    bpy.ops.mesh.primitive_torus_add(
        major_segments=64, minor_segments=24, major_radius=1.18, minor_radius=0.14, location=(0, 0, 0.25)
    )
    tor = bpy.context.active_object
    tor.rotation_euler = (math.radians(62), math.radians(24), 0)
    tor.data.materials.append(m2)
    add_smooth(tor)

    bpy.context.scene.render.filepath = str(theme_dir / f"{theme}-3d-orb-ring-v7.png")
    bpy.ops.render.render(write_still=True)

    # 2. Faceted 3D Crystal Star / Polyhedron Medallion (corner ornament)
    reset_scene(256, 256)
    m1 = make_material(f"{theme}_m1", **primary_mat_cfg)
    m2 = make_material(f"{theme}_m2", **accent_mat_cfg)

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.95, location=(0, 0, 0.25))
    ico = bpy.context.active_object
    ico.rotation_euler = (math.radians(20), math.radians(35), math.radians(15))
    ico.data.materials.append(m1)

    bpy.ops.mesh.primitive_torus_add(
        major_segments=48, minor_segments=16, major_radius=1.15, minor_radius=0.07, location=(0, 0, 0.25)
    )
    ring = bpy.context.active_object
    ring.rotation_euler = (math.radians(-48), math.radians(22), 0)
    ring.data.materials.append(m2)
    add_smooth(ring)

    bpy.context.scene.render.filepath = str(theme_dir / f"{theme}-3d-poly-crest-v7.png")
    bpy.ops.render.render(write_still=True)

    # 3. 3D Supporter Trophy / Diamond Prism (trusted supporter graphic)
    reset_scene(256, 256)
    m1 = make_material(f"{theme}_m1", **primary_mat_cfg)
    m2 = make_material(f"{theme}_m2", **accent_mat_cfg)

    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.82, radius2=0.0, depth=1.1, location=(0, 0, 0.8))
    top_c = bpy.context.active_object
    top_c.data.materials.append(m1)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.0, radius2=0.82, depth=1.1, location=(0, 0, -0.3))
    bot_c = bpy.context.active_object
    bot_c.data.materials.append(m2)

    bpy.context.scene.render.filepath = str(theme_dir / f"{theme}-3d-supporter-prism-v7.png")
    bpy.ops.render.render(write_still=True)

    # 4. 3D Hanging Capsule / Charm (hanging ornament)
    reset_scene(220, 280)
    m1 = make_material(f"{theme}_m1", **primary_mat_cfg)
    m2 = make_material(f"{theme}_m2", **accent_mat_cfg)

    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.48, depth=1.1, location=(0, 0, 0.1))
    cyl = bpy.context.active_object
    cyl.data.materials.append(m1)
    add_smooth(cyl)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.48, location=(0, 0, 0.65))
    cap1 = bpy.context.active_object
    cap1.data.materials.append(m2)
    add_smooth(cap1)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.48, location=(0, 0, -0.45))
    cap2 = bpy.context.active_object
    cap2.data.materials.append(m2)
    add_smooth(cap2)

    bpy.context.scene.render.filepath = str(theme_dir / f"{theme}-3d-hanging-charm-v7.png")
    bpy.ops.render.render(write_still=True)

    # 5. 8-Frame 3D Turntable Animation Sequence (for animated WebP + GIF)
    reset_scene(160, 160)
    m1 = make_material(f"{theme}_m1", **primary_mat_cfg)
    m2 = make_material(f"{theme}_m2", **accent_mat_cfg)

    bpy.ops.mesh.primitive_torus_add(
        major_segments=48, minor_segments=20, major_radius=0.88, minor_radius=0.22, location=(0, 0, 0.25)
    )
    t_obj = bpy.context.active_object
    t_obj.data.materials.append(m1)
    add_smooth(t_obj)

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.45, location=(0, 0, 0.25))
    core = bpy.context.active_object
    core.data.materials.append(m2)

    frames_dir = theme_dir / "turntable_frames"
    frames_dir.mkdir(exist_ok=True)
    for frame in range(8):
        ang = (frame / 8.0) * math.tau
        t_obj.rotation_euler = (math.radians(55), ang, ang * 0.5)
        core.rotation_euler = (-ang, math.radians(30), ang)
        bpy.context.scene.render.filepath = str(frames_dir / f"frame_{frame:02d}.png")
        bpy.ops.render.render(write_still=True)


THEMES_3D = [
    (
        "aero-paradise",
        {"base_color": (0.12, 0.72, 0.96, 1.0), "metallic": 0.15, "roughness": 0.06, "alpha": 0.88},
        {"base_color": (0.35, 0.95, 0.72, 1.0), "metallic": 0.25, "roughness": 0.08, "emission": (0.2, 0.85, 0.95), "emission_strength": 0.45},
    ),
    (
        "liquid-chrome",
        {"base_color": (0.86, 0.90, 0.96, 1.0), "metallic": 1.0, "roughness": 0.05},
        {"base_color": (0.62, 0.74, 0.92, 1.0), "metallic": 0.98, "roughness": 0.12},
    ),
    (
        "cyberwave",
        {"base_color": (0.24, 0.34, 0.48, 1.0), "metallic": 0.92, "roughness": 0.18},
        {"base_color": (0.20, 0.78, 1.0, 1.0), "metallic": 0.4, "roughness": 0.12, "emission": (0.25, 0.80, 1.0), "emission_strength": 1.4},
    ),
    (
        "jelly-hardware",
        {"base_color": (0.08, 0.78, 0.74, 1.0), "metallic": 0.05, "roughness": 0.10, "alpha": 0.82},
        {"base_color": (0.58, 0.32, 0.92, 1.0), "metallic": 0.10, "roughness": 0.12, "emission": (0.95, 0.65, 0.18), "emission_strength": 0.35},
    ),
    (
        "virtual-sunset",
        {"base_color": (0.94, 0.62, 0.86, 1.0), "metallic": 0.35, "roughness": 0.15},
        {"base_color": (0.98, 0.78, 0.56, 1.0), "metallic": 0.85, "roughness": 0.10, "emission": (0.88, 0.45, 0.82), "emission_strength": 0.4},
    ),
]


def main() -> int:
    for theme, m1, m2 in THEMES_3D:
        print(f"[Blender V7] Rendering 3D PBR assets + 8-frame turntable for {theme}...")
        render_object_set(theme, m1, m2)
    print("[Blender V7] Completed all 5 3D PBR theme sets successfully!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
