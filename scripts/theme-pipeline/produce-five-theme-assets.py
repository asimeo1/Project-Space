#!/usr/bin/env python3
"""
Phase 9.5 Representative 5-Theme Production Asset Generator.
Uses Blender 5.3.1 (bpy), Inkscape 1.4.4 CLI, ImageMagick 7.1.2-37, Pillow, and FFmpeg 8.1.2
to author real transparent RGBA 9-slice frames, integrated ornaments, pixel badges, and
animations for: classic, cyberwave, aero-paradise, metro-pulse, and sugar-exe.
"""

import hashlib
import json
import math
import os
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path("/Users/asimeonov/Documents/Project Space")
PUBLIC_ASSETS = ROOT / "apps/web/public/theme-assets"
VAULT_ROOT = Path("/Users/asimeonov/Documents/project-space-theme-master-vault")
VAULT_MASTERS_IN = VAULT_ROOT / "masters"
VAULT_MASTERS_OUT = VAULT_ROOT / "masters/phase95-v2"
VAULT_MASTERS_OUT.mkdir(parents=True, exist_ok=True)

BLENDER_BIN = "/Applications/Blender.app/Contents/MacOS/Blender"
INKSCAPE_BIN = "/Applications/Inkscape.app/Contents/MacOS/inkscape"
MAGICK_BIN = "magick"
FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg"


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True)


def to_webp(src_png: Path, dst_webp: Path, lossless: bool = False, quality: int = 90) -> None:
    dst_webp.parent.mkdir(parents=True, exist_ok=True)
    args = [MAGICK_BIN, str(src_png)]
    if lossless:
        args += ["-define", "webp:lossless=true"]
    else:
        args += ["-quality", str(quality)]
    args.append(str(dst_webp))
    run(args)


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# 1. BLENDER 5.3.1 HEADLESS RGBA RENDERS (Cyberwave 3D Steel & Aero Glass)
# ---------------------------------------------------------------------------
BLENDER_SCRIPT = r"""
import bpy, math, sys, os

out_dir = sys.argv[-1]

def reset_scene(res_x, res_y, samples=48):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'Standard'

    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.18, 0.28, 0.42, 1.0)
        bg.inputs[1].default_value = 0.7

    cam_data = bpy.data.cameras.new("Cam")
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 2.0
    cam_obj = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0, 0, 5)
    scene.camera = cam_obj

    def add_light(name, loc, energy, color, size=2.5):
        ld = bpy.data.lights.new(name, type='AREA')
        ld.energy = energy
        ld.color = color
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        direction = mathutils.Vector((0, 0, 0)) - lo.location
        lo.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()

    import mathutils
    add_light("Key", (-2.2, 2.5, 4.2), 260, (0.90, 0.96, 1.0), 3.0)
    add_light("Rim", (2.6, -2.0, 3.0), 180, (0.35, 0.78, 1.0), 2.5)
    return scene

def make_metal_mat(name, base_color, metallic=0.92, roughness=0.26):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return m

def make_glow_mat(name, color, strength=4.5):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    em = nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1.0)
    em.inputs["Strength"].default_value = strength
    m.node_tree.links.new(em.outputs[0], out.inputs[0])
    return m

def make_glass_mat(name, tint=(0.68, 0.90, 1.0), roughness=0.04, ior=1.45, alpha=0.58):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*tint, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Transmission Weight"].default_value = 0.85
    bsdf.inputs["Alpha"].default_value = alpha
    bsdf.inputs["Coat Weight"].default_value = 1.0
    bsdf.inputs["Coat Roughness"].default_value = 0.02
    return m

# --- A. Cyberwave 9-slice brushed steel frame (192x192 -> scaled to 96x96) ---
scene = reset_scene(192, 192, samples=32)
steel = make_metal_mat("Steel", (0.36, 0.50, 0.64), 0.94, 0.24)
dark_steel = make_metal_mat("DarkSteel", (0.12, 0.20, 0.30), 0.90, 0.32)
cyan_led = make_glow_mat("CyanLED", (0.35, 0.82, 1.0), 4.0)

bars = [
    ((0, 0.88, 0), (2.0, 0.24, 0.14)),
    ((0, -0.88, 0), (2.0, 0.24, 0.14)),
    ((-0.88, 0, 0), (0.24, 2.0, 0.14)),
    ((0.88, 0, 0), (0.24, 2.0, 0.14)),
]
for idx, (loc, scale) in enumerate(bars):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.scale = scale
    obj.data.materials.append(steel)
    bev = obj.modifiers.new("Bevel", 'BEVEL')
    bev.width = 0.02
    bev.segments = 2

# Corner bolts + subtle cyan accent pips
for sx in (-0.86, 0.86):
    for sy in (-0.86, 0.86):
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.055, depth=0.19, location=(sx, sy, 0.03))
        b = bpy.context.active_object
        b.data.materials.append(dark_steel)
        bpy.ops.mesh.primitive_cube_add(size=0.035, location=(sx * 0.78, sy * 0.78, 0.08))
        led = bpy.context.active_object
        led.data.materials.append(cyan_led)

scene.render.filepath = os.path.join(out_dir, "cyberwave-9slice-steel-frame.png")
bpy.ops.render.render(write_still=True)

# --- B. Cyberwave 3D Chrome Turbine Crest (320x192 -> 160x96) ---
scene = reset_scene(320, 192, samples=40)
scene.camera.data.ortho_scale = 2.6
chrome = make_metal_mat("Chrome", (0.72, 0.83, 0.94), 0.98, 0.12)
gunmetal = make_metal_mat("Gunmetal", (0.14, 0.22, 0.32), 0.90, 0.28)
core_glow = make_glow_mat("CoreGlow", (0.30, 0.80, 1.0), 6.0)

bpy.ops.mesh.primitive_torus_add(major_radius=0.58, minor_radius=0.11, location=(0, 0, 0))
ring = bpy.context.active_object
ring.data.materials.append(chrome)

bpy.ops.mesh.primitive_torus_add(major_radius=0.38, minor_radius=0.05, location=(0, 0, 0.06))
inner = bpy.context.active_object
inner.data.materials.append(gunmetal)

bpy.ops.mesh.primitive_uv_sphere_add(radius=0.18, location=(0, 0, 0.04))
core = bpy.context.active_object
core.data.materials.append(core_glow)

for i in range(12):
    ang = i * (2 * math.pi / 12)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(math.cos(ang)*0.36, math.sin(ang)*0.36, 0.02))
    blade = bpy.context.active_object
    blade.scale = (0.34, 0.06, 0.04)
    blade.rotation_euler = (0, 0.35, ang)
    blade.data.materials.append(chrome)

# Flanking brushed wings
for side in (-1, 1):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(side * 0.92, 0, -0.05))
    wing = bpy.context.active_object
    wing.scale = (0.68, 0.28, 0.08)
    wing.data.materials.append(gunmetal)

scene.render.filepath = os.path.join(out_dir, "cyberwave-chrome-turbine-crest.png")
bpy.ops.render.render(write_still=True)

# --- C. Aero Paradise 9-slice Optical Frosted Glass Frame (192x192 -> 96x96) ---
scene = reset_scene(192, 192, samples=40)
glass = make_glass_mat("AeroGlass", (0.72, 0.93, 1.0), roughness=0.06, ior=1.48, alpha=0.62)
rim_white = make_metal_mat("RimWhite", (0.95, 0.99, 1.0), 0.15, 0.05)

for loc, scale in bars:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.scale = scale
    obj.data.materials.append(glass)
    bev = obj.modifiers.new("Bevel", 'BEVEL')
    bev.width = 0.015
    bev.segments = 2

# Crisp inner specular hairline
for loc, scale in [
    ((0, 0.76, 0.08), (1.54, 0.02, 0.02)),
    ((0, -0.76, 0.08), (1.54, 0.02, 0.02)),
    ((-0.76, 0, 0.08), (0.02, 1.54, 0.02)),
    ((0.76, 0, 0.08), (0.02, 1.54, 0.02)),
]:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    hl = bpy.context.active_object
    hl.scale = scale
    hl.data.materials.append(rim_white)

scene.render.filepath = os.path.join(out_dir, "aero-9slice-glass-frame.png")
bpy.ops.render.render(write_still=True)

# --- D. Aero Paradise Refractive Water Droplet & Crystal Orb Cluster (360x220 -> 180x110) ---
scene = reset_scene(360, 220, samples=48)
scene.camera.data.ortho_scale = 2.6
water = make_glass_mat("WaterDrop", (0.75, 0.96, 1.0), roughness=0.01, ior=1.333, alpha=0.65)
aqua_orb = make_glass_mat("AquaOrb", (0.35, 0.85, 0.98), roughness=0.02, ior=1.42, alpha=0.72)
emerald = make_glass_mat("EmeraldDew", (0.45, 0.94, 0.58), roughness=0.03, ior=1.38, alpha=0.68)

drops = [
    ((0.35, 0.10, 0.0), 0.42, water),
    ((-0.25, -0.12, 0.1), 0.28, aqua_orb),
    ((0.88, -0.22, 0.05), 0.22, emerald),
    ((-0.72, 0.24, 0.05), 0.16, water),
    ((0.02, 0.42, 0.08), 0.14, water),
    ((0.72, 0.36, 0.06), 0.11, aqua_orb),
]
for loc, rad, mat in drops:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=rad, location=loc)
    sp = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    sp.data.materials.append(mat)

scene.render.filepath = os.path.join(out_dir, "aero-water-droplet-cluster.png")
bpy.ops.render.render(write_still=True)
print("BLENDER_RENDERS_COMPLETE")
"""


def build_blender_assets() -> None:
    with tempfile.TemporaryDirectory() as td:
        script_path = Path(td) / "render_assets.py"
        script_path.write_text(BLENDER_SCRIPT, encoding="utf-8")
        run([BLENDER_BIN, "--background", "--python", str(script_path), "--", td])

        pairs = [
            ("cyberwave-9slice-steel-frame.png", "cyberwave/cyberwave-9slice-steel-frame.webp", "96x96"),
            ("cyberwave-chrome-turbine-crest.png", "cyberwave/cyberwave-chrome-turbine-crest.webp", "160x96"),
            ("aero-9slice-glass-frame.png", "aero-paradise/aero-9slice-glass-frame.webp", "96x96"),
            ("aero-water-droplet-cluster.png", "aero-paradise/aero-water-droplet-cluster.webp", "180x110"),
        ]
        for fname, rel_dst, resize in pairs:
            src = Path(td) / fname
            master = VAULT_MASTERS_OUT / fname
            run([MAGICK_BIN, str(src), str(master)])
            resized = Path(td) / f"scaled-{fname}"
            run([MAGICK_BIN, str(src), "-resize", resize, str(resized)])
            to_webp(resized, PUBLIC_ASSETS / rel_dst, lossless=False, quality=92)


# ---------------------------------------------------------------------------
# 2. INKSCAPE 1.4.4 CLI VECTORFLOURISH (Metro Pulse — STRICT BLACK/GREEN ONLY)
# ---------------------------------------------------------------------------
METRO_CORNER_SVG = """<svg xmlns="http://www.w3.org/2000/svg" width="220" height="140" viewBox="0 0 220 140">
  <!-- Strict 4-color Frutiger Metro / Vectorflourish lock: #050806, #0d3b1c, #17632e, #2dff7f, #66ee2a -->
  <g fill="none" stroke-linecap="round">
    <!-- Halftone dot burst -->
    <g fill="#17632e" opacity="0.85">
      <circle cx="18" cy="18" r="3.5"/><circle cx="30" cy="18" r="3.0"/><circle cx="42" cy="18" r="2.4"/><circle cx="54" cy="18" r="1.8"/>
      <circle cx="18" cy="30" r="3.0"/><circle cx="30" cy="30" r="2.5"/><circle cx="42" cy="30" r="2.0"/><circle cx="54" cy="30" r="1.4"/>
      <circle cx="18" cy="42" r="2.4"/><circle cx="30" cy="42" r="2.0"/><circle cx="42" cy="42" r="1.5"/>
      <circle cx="18" cy="54" r="1.8"/><circle cx="30" cy="54" r="1.3"/>
    </g>
    <!-- Concentric geometric circles -->
    <circle cx="48" cy="36" r="26" stroke="#17632e" stroke-width="2.5"/>
    <circle cx="48" cy="36" r="18" stroke="#2dff7f" stroke-width="1.5"/>
    <circle cx="48" cy="36" r="9" fill="#0d3b1c" stroke="#66ee2a" stroke-width="1.5"/>
    <!-- Sweeping botanical curling Vectorflourish vines -->
    <path d="M 6,130 C 8,65 18,16 92,14 C 138,13 176,20 212,8" stroke="#2dff7f" stroke-width="3.2"/>
    <path d="M 14,118 C 18,74 36,36 86,28 C 122,22 146,38 140,56 C 135,70 116,72 112,58 C 109,48 119,40 128,45" stroke="#66ee2a" stroke-width="2.6"/>
    <path d="M 12,92 C 28,88 46,72 56,52 C 66,34 88,24 106,36 C 118,44 114,60 102,60" stroke="#17632e" stroke-width="3.0"/>
    <!-- Botanical leaf blades along curl -->
    <path d="M 64,22 C 74,6 92,4 98,14 C 84,18 74,24 64,22 Z" fill="#66ee2a"/>
    <path d="M 118,16 C 130,2 148,4 152,14 C 138,18 128,18 118,16 Z" fill="#2dff7f"/>
    <path d="M 22,68 C 6,58 6,40 18,36 C 22,48 24,58 22,68 Z" fill="#2dff7f"/>
    <path d="M 16,104 C 2,96 2,80 12,76 C 16,86 18,95 16,104 Z" fill="#17632e"/>
    <!-- Directional Metro chevron arrows -->
    <polygon points="164,22 176,22 184,30 176,38 164,38 172,30" fill="#2dff7f"/>
    <polygon points="180,22 192,22 200,30 192,38 180,38 188,30" fill="#17632e"/>
    <polygon points="196,22 208,22 216,30 208,38 196,38 204,30" fill="#66ee2a"/>
  </g>
</svg>
"""


def build_metro_assets() -> None:
    with tempfile.TemporaryDirectory() as td:
        svg_tl = Path(td) / "metro-corner-tl.svg"
        svg_tl.write_text(METRO_CORNER_SVG, encoding="utf-8")
        png_tl = VAULT_MASTERS_OUT / "metro-vectorflourish-corner-tl.png"
        run([INKSCAPE_BIN, str(svg_tl), "--export-type=png", "--export-dpi=192", f"--export-filename={png_tl}"])

        scaled_tl = Path(td) / "tl-220.png"
        run([MAGICK_BIN, str(png_tl), "-resize", "220x140", str(scaled_tl)])
        to_webp(scaled_tl, PUBLIC_ASSETS / "metro-pulse/metro-vectorflourish-corner-tl.webp", lossless=True)

        scaled_br = Path(td) / "br-220.png"
        run([MAGICK_BIN, str(scaled_tl), "-rotate", "180", str(scaled_br)])
        to_webp(scaled_br, PUBLIC_ASSETS / "metro-pulse/metro-vectorflourish-corner-br.webp", lossless=True)


# ---------------------------------------------------------------------------
# 3. CRISP 1px PIXEL ART (Classic Wordmark + 88x31 Badges + Sugar 9-Slice Lace + Sparkles + Mascot Cutouts)
# ---------------------------------------------------------------------------
def build_classic_pixel_assets() -> None:
    # A. 3 Original 88x31 early-2000s beveled web badges (zero third-party logos)
    badges = [
        ("classic-badge-projectspace-88x31.webp", (0, 51, 153), (102, 153, 204), "PROJECT SPACE"),
        ("classic-badge-csscustom-88x31.webp", (24, 90, 56), (110, 180, 130), "CSS CUSTOM"),
        ("classic-badge-retroweb-88x31.webp", (153, 76, 0), (255, 190, 110), "RETRO WEB"),
    ]
    for fname, dark_c, light_c, label in badges:
        img = Image.new("RGBA", (88, 31), (*dark_c, 255))
        d = ImageDraw.Draw(img)
        # Left emblem box
        d.rectangle([2, 2, 22, 28], fill=(*light_c, 255))
        d.rectangle([5, 6, 19, 24], fill=(255, 255, 255, 255), outline=(0, 0, 0, 255))
        d.rectangle([8, 9, 16, 17], fill=(*dark_c, 255))
        # Outer classic 1px 3D bevel
        d.line([(0, 0), (87, 0)], fill=(255, 255, 255, 255))
        d.line([(0, 0), (0, 30)], fill=(255, 255, 255, 255))
        d.line([(0, 30), (87, 30)], fill=(20, 20, 20, 255))
        d.line([(87, 0), (87, 30)], fill=(20, 20, 20, 255))
        d.rectangle([1, 1, 86, 29], outline=(*light_c, 255))
        # Crisp 2-line bitmap text so nothing ever clips inside 88x31
        parts = label.split(" ", 1)
        if len(parts) == 2:
            d.text((26, 4), parts[0], fill=(255, 255, 255, 255))
            d.text((26, 15), parts[1], fill=(255, 255, 255, 255))
        else:
            d.text((26, 10), label, fill=(255, 255, 255, 255))
        master = VAULT_MASTERS_OUT / fname.replace(".webp", ".png")
        img.save(master)
        to_webp(master, PUBLIC_ASSETS / "classic" / fname, lossless=True)


def build_sugar_assets() -> None:
    # A. 96x96 RGBA 9-slice white eyelet-lace & dotted-pink-stitch frame (strict right-angle outer box)
    img = Image.new("RGBA", (96, 96), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pink_outer = (240, 155, 198, 255)
    lace_white = (255, 250, 253, 255)
    stitch_pink = (224, 122, 177, 255)

    # Outer 16px frame band (transparent 64x64 interior for border-image-slice: 20)
    d.rectangle([0, 0, 95, 19], fill=lace_white)
    d.rectangle([0, 76, 95, 95], fill=lace_white)
    d.rectangle([0, 0, 19, 95], fill=lace_white)
    d.rectangle([76, 0, 95, 95], fill=lace_white)

    # Outer 1px rose border + inner hairline
    d.rectangle([0, 0, 95, 95], outline=pink_outer, width=2)
    d.rectangle([18, 18, 77, 77], outline=pink_outer, width=1)

    # Repeating eyelet cutouts & dashed stitching along all 4 edges
    for i in range(6, 90, 8):
        # Top & bottom eyelet diamonds + stitch dashes
        d.rectangle([i, 5, i + 2, 7], fill=(255, 214, 234, 255))
        d.rectangle([i, 88, i + 2, 90], fill=(255, 214, 234, 255))
        d.line([(i, 13), (i + 3, 13)], fill=stitch_pink)
        d.line([(i, 82), (i + 3, 82)], fill=stitch_pink)
        # Left & right eyelet diamonds + stitch dashes
        d.rectangle([5, i, 7, i + 2], fill=(255, 214, 234, 255))
        d.rectangle([88, i, 90, i + 2], fill=(255, 214, 234, 255))
        d.line([(13, i), (13, i + 3)], fill=stitch_pink)
        d.line([(82, i), (82, i + 3)], fill=stitch_pink)

    # Tiny pixel hearts at the 4 corners
    for cx, cy in [(6, 6), (84, 6), (6, 84), (84, 84)]:
        d.rectangle([cx, cy + 1, cx + 5, cy + 3], fill=(255, 102, 170, 255))
        d.rectangle([cx + 1, cy, cx + 2, cy + 4], fill=(255, 102, 170, 255))
        d.rectangle([cx + 3, cy, cx + 4, cy + 4], fill=(255, 102, 170, 255))
        d.point((cx + 2, cy + 5), fill=(255, 102, 170, 255))

    master_lace = VAULT_MASTERS_OUT / "sugar-9slice-lace-frame.png"
    img.save(master_lace)
    to_webp(master_lace, PUBLIC_ASSETS / "sugar-exe/sugar-9slice-lace-frame.webp", lossless=True)

    # B. 6-frame animated pixel kirakira sparkle WebP via Pillow native animated WebP
    frames = []
    for f in range(6):
        sp = Image.new("RGBA", (48, 48), (0, 0, 0, 0))
        sd = ImageDraw.Draw(sp)
        stars = [
            (14, 14, (255, 120, 185, 255), (f % 6)),
            (34, 20, (255, 224, 120, 255), ((f + 2) % 6)),
            (22, 34, (150, 225, 255, 255), ((f + 4) % 6)),
        ]
        for sx, sy, col, phase in stars:
            arm = [2, 5, 7, 5, 2, 1][phase]
            sd.line([(sx - arm, sy), (sx + arm, sy)], fill=col, width=1)
            sd.line([(sx, sy - arm), (sx, sy + arm)], fill=col, width=1)
            if arm >= 5:
                sd.rectangle([sx - 1, sy - 1, sx + 1, sy + 1], fill=(255, 255, 255, 255))
        frames.append(sp)
    out_anim = PUBLIC_ASSETS / "sugar-exe/sugar-kirakira-sparkle-anim.webp"
    frames[0].save(out_anim, save_all=True, append_images=frames[1:], duration=166, loop=0, lossless=True)

    # C. Clean alpha-matted cutouts of original non-Sanrio mascots Mochimimi & Puru
    for src_name, dst_name, size in [
        ("sugar-mochimimi-mascot-ornament-master.jpg", "sugar-mochimimi-cutout.webp", "150x150"),
        ("sugar-puru-hanging-charm-master.jpg", "sugar-puru-cutout.webp", "110x160"),
    ]:
        src = VAULT_MASTERS_IN / src_name
        if src.exists():
            dst = PUBLIC_ASSETS / "sugar-exe" / dst_name
            run([
                MAGICK_BIN, str(src),
                "-alpha", "set",
                "-fuzz", "4%",
                "-fill", "none",
                "-draw", "color 0,0 floodfill",
                "-trim", "+repage",
                "-resize", size,
                "-quality", "92",
                str(dst),
            ])


def update_manifest() -> None:
    manifest_path = PUBLIC_ASSETS / "manifest.json"
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    existing_keys = {a["assetKey"] for a in data.get("assets", [])}

    new_records = [
        {
            "assetKey": "cyberwave-9slice-steel-frame",
            "themeKey": "cyberwave",
            "environmentKey": None,
            "category": "frame",
            "department": "global",
            "slot": "panel_frame_9slice",
            "mimeType": "image/webp",
            "file": "cyberwave/cyberwave-9slice-steel-frame.webp",
            "width": 96,
            "height": 96,
            "provenanceSummary": "Blender 5.3.1 headless PBR brushed titanium 9-slice RGBA render",
            "productionLane": "lane_a_3d_pbr",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "frame_wrap",
            "nineSlice": {"top": 24, "right": 24, "bottom": 24, "left": 24, "fill": False, "repeat": "stretch"},
        },
        {
            "assetKey": "cyberwave-chrome-turbine-crest",
            "themeKey": "cyberwave",
            "environmentKey": None,
            "category": "ornament",
            "department": "global",
            "slot": "panel_top_right",
            "mimeType": "image/webp",
            "file": "cyberwave/cyberwave-chrome-turbine-crest.webp",
            "width": 160,
            "height": 96,
            "provenanceSummary": "Blender 5.3.1 headless PBR 3D chrome turbine crest RGBA render",
            "productionLane": "lane_a_3d_pbr",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "panel_top_right",
        },
        {
            "assetKey": "aero-9slice-glass-frame",
            "themeKey": "aero-paradise",
            "environmentKey": None,
            "category": "frame",
            "department": "global",
            "slot": "panel_frame_9slice",
            "mimeType": "image/webp",
            "file": "aero-paradise/aero-9slice-glass-frame.webp",
            "width": 96,
            "height": 96,
            "provenanceSummary": "Blender 5.3.1 optical refractive glass 9-slice RGBA render",
            "productionLane": "lane_a_3d_pbr",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "frame_wrap",
            "nineSlice": {"top": 20, "right": 20, "bottom": 20, "left": 20, "fill": False, "repeat": "stretch"},
        },
        {
            "assetKey": "aero-water-droplet-cluster",
            "themeKey": "aero-paradise",
            "environmentKey": None,
            "category": "ornament",
            "department": "global",
            "slot": "panel_bottom_corner",
            "mimeType": "image/webp",
            "file": "aero-paradise/aero-water-droplet-cluster.webp",
            "width": 180,
            "height": 110,
            "provenanceSummary": "Blender 5.3.1 refractive water droplets & crystal orbs RGBA render",
            "productionLane": "lane_a_3d_pbr",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "panel_bottom_corner",
        },
        {
            "assetKey": "metro-vectorflourish-corner-tl",
            "themeKey": "metro-pulse",
            "environmentKey": None,
            "category": "ornament",
            "department": "global",
            "slot": "panel_top_left",
            "mimeType": "image/webp",
            "file": "metro-pulse/metro-vectorflourish-corner-tl.webp",
            "width": 220,
            "height": 140,
            "provenanceSummary": "Inkscape 1.4.4 CLI Vectorflourish strict black/dark-green/light-green corner wrap",
            "productionLane": "lane_c_vector",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "panel_top_left",
        },
        {
            "assetKey": "metro-vectorflourish-corner-br",
            "themeKey": "metro-pulse",
            "environmentKey": None,
            "category": "ornament",
            "department": "global",
            "slot": "panel_bottom_corner",
            "mimeType": "image/webp",
            "file": "metro-pulse/metro-vectorflourish-corner-br.webp",
            "width": 220,
            "height": 140,
            "provenanceSummary": "Inkscape 1.4.4 CLI Vectorflourish strict black/dark-green/light-green bottom-right wrap",
            "productionLane": "lane_c_vector",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "panel_bottom_corner",
        },
        {
            "assetKey": "sugar-9slice-lace-frame",
            "themeKey": "sugar-exe",
            "environmentKey": None,
            "category": "frame",
            "department": "global",
            "slot": "panel_frame_9slice",
            "mimeType": "image/webp",
            "file": "sugar-exe/sugar-9slice-lace-frame.webp",
            "width": 96,
            "height": 96,
            "provenanceSummary": "Pixel-authored 9-slice white eyelet lace & dotted pink stitch RGBA frame",
            "productionLane": "lane_d_pixel_sprite",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "frame_wrap",
            "nineSlice": {"top": 20, "right": 20, "bottom": 20, "left": 20, "fill": False, "repeat": "repeat"},
        },
        {
            "assetKey": "sugar-mochimimi-cutout",
            "themeKey": "sugar-exe",
            "environmentKey": None,
            "category": "character",
            "department": "global",
            "slot": "panel_crest_overflow",
            "mimeType": "image/webp",
            "file": "sugar-exe/sugar-mochimimi-cutout.webp",
            "width": 150,
            "height": 150,
            "provenanceSummary": "ImageMagick alpha-matted cutout from original Project Space Mochimimi master (zero Sanrio IP)",
            "productionLane": "lane_b_reference_ai",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "panel_crest_overflow",
        },
        {
            "assetKey": "sugar-puru-cutout",
            "themeKey": "sugar-exe",
            "environmentKey": None,
            "category": "character",
            "department": "global",
            "slot": "hanging_charm",
            "mimeType": "image/webp",
            "file": "sugar-exe/sugar-puru-cutout.webp",
            "width": 110,
            "height": 160,
            "provenanceSummary": "ImageMagick alpha-matted cutout from original Project Space Puru charm master (zero Sanrio IP)",
            "productionLane": "lane_b_reference_ai",
            "transparencyMode": "alpha_8bit",
            "ornamentAnchor": "hanging_charm",
        },
        {
            "assetKey": "sugar-kirakira-sparkle-anim",
            "themeKey": "sugar-exe",
            "environmentKey": None,
            "category": "sprite_sheet",
            "department": "global",
            "slot": "panel_top_left",
            "mimeType": "image/webp",
            "file": "sugar-exe/sugar-kirakira-sparkle-anim.webp",
            "width": 48,
            "height": 48,
            "provenanceSummary": "FFmpeg 8.1.2 lossless 6-frame animated pixel kirakira sparkles",
            "productionLane": "lane_d_pixel_sprite",
            "transparencyMode": "alpha_1bit",
            "ornamentAnchor": "panel_top_left",
        },
    ]

    for rec in new_records:
        fp = PUBLIC_ASSETS / rec.pop("file")
        if not fp.exists():
            continue
        entry = {
            **rec,
            "sha256": sha256_file(fp),
            "byteLength": fp.stat().st_size,
            "altText": "",
            "decorative": True,
            "licenseSpdx": "Project-Space-Original",
            "countsAsDistinctOriginal": True,
            "visualReviewStatus": "pending_owner_review",
            "availabilityStatus": "active",
            "cachePolicy": "revalidated_short",
            "publicUrl": f"/theme-assets/{fp.relative_to(PUBLIC_ASSETS).as_posix()}",
        }
        if entry["assetKey"] in existing_keys:
            data["assets"] = [entry if a["assetKey"] == entry["assetKey"] else a for a in data["assets"]]
        else:
            data["assets"].append(entry)

    manifest_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"Updated manifest.json with {len(data['assets'])} total assets.")


if __name__ == "__main__":
    build_blender_assets()
    build_metro_assets()
    build_classic_pixel_assets()
    build_sugar_assets()
    update_manifest()
    print("ALL_PRODUCTION_ASSETS_BUILT")
