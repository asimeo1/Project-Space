# Phase 9.5 — Creative Tooling Availability, Compatibility & Programmatic Operation Investigation

**Audited Host Machine (Verified via Local Probe):**
- **Hardware:** MacBook Pro — **Apple M4** (10-core: 4 Performance, 6 Efficiency), **16 GB unified memory**, **Metal supported**
- **OS & Package Manager:** macOS Darwin `25.5.0`, **Homebrew `7.0.15`** (`/opt/homebrew/bin/brew`), **Python 3** (`/opt/anaconda3/bin/python3`)
- **Internal Storage:** `926 GiB` APFS volume — **`33 GiB` available** (`97%` full on `/System/Volumes/Data`)
- **Currently Installed:** `ffmpeg 8.1.2` (`/opt/homebrew/bin/ffmpeg`), Python `Pillow 11.1.0`, Node.js `v22.14.0` + `sharp` (via workspace), Cursor native `GenerateImage`
- **Currently NOT Installed:** `blender`, `inkscape`, `gimp`, `krita`, `libresprite`, `aseprite`, `imagemagick` (`magick`/`convert`), `ComfyUI` / local diffusion checkpoints
- **Compliance:** Zero software installed, zero large models downloaded, and zero paid services purchased during this audit.

---

## 1. Tool-by-Tool Compatibility & Programmatic Operation Matrix

| Tool | Necessary? | Programmatic / CLI Control? | License (Commercial-Safe?) | Exact Install Command (Do Not Run Without Owner Auth) | Disk Footprint | M4 16 GB Fit | Primary Role in Project Space |
|---|---|---|---|---|---|---|---|
| **Blender + Python (`bpy`)** | **YES (Essential for Aero & Cyberwave)** | **Full headless CLI** (`blender --background --python render.py`) — builds scenes, materials, lighting, Cycles/EEVEE GPU Metal renders, and outputs true 16-bit/8-bit RGBA PNGs cleanly | **GPL-3.0+** (output artwork is 100% owner's property, commercial-safe) | `brew install --cask blender` | `~950 MB` | **Excellent** (native Apple Silicon Metal GPU acceleration) | Photorealistic refractive Aero glass 9-slice frames, crystal water droplets, dewy specular lighting, Cyberwave 3D brushed titanium & ice-blue refractive turbine/bevel chassis |
| **Inkscape CLI** | **YES (Essential for Metro Pulse)** | **Full headless CLI** (`inkscape input.svg --export-type=png --export-dpi=192 --export-filename=out.png`, path boolean/simplification actions) | **GPL-2.0+** (output SVGs/PNGs 100% commercial-safe) | `brew install --cask inkscape` | `~550 MB` | **Excellent** (native Apple Silicon) | Razor-sharp editable Vectorflourish botanical vines, concentric circles, halftone bursts, directional arrows, and Metro Pulse black/dark-green/light-green silhouette icons |
| **ImageMagick (`magick`)** | **YES (Essential for 9-slice & sprite packing)** | **Full headless CLI** (`magick` — 9-slice cropping, crisp alpha defringing, dithering, sprite-sheet montages, nearest-neighbor pixel scaling, WebP/APNG/PNG optimization) | **ImageMagick License** (Apache-2.0 compatible, commercial-safe) | `brew install imagemagick` | `~120 MB` | **Excellent** (instant CLI execution) | Automated 9-slice extraction, sprite-sheet assembly, alpha matting/defringing, pixel-perfect `16×16` & `88×31` post-processing |
| **LibreSprite** *(Free Aseprite Alternative)* | **Recommended (Optional if Python/Pillow + ImageMagick suffices for programmatic pixel sprites; essential for manual pixel editing)** | **Partial CLI + Lua scripting** (`libresprite -b --sheet out.png --data out.json sprite.ase`) — free open-source fork of pre-proprietary Aseprite | **GPL-2.0** (free, zero license fee; replaces paid Aseprite) | `brew install --cask libresprite` (or universal macOS release from `LibreSprite/LibreSprite` GitHub) | `~65 MB` | **Excellent** (minimal RAM/CPU) | Indexed-palette `16×16` pixel icon sheets (Classic & Sugar.exe), original `88×31` web badges, multi-frame kirakira pixel sparkle animations |
| **FFmpeg** | **YES (Already Installed — v8.1.2)** | **Full headless CLI** (`ffmpeg` — animated WebP, APNG, GIF palettegen/paletteuse, sprite-strip to video/loop conversion) | **LGPL-2.1+ / GPL-2.0+** (output media commercial-safe) | *Already installed at `/opt/homebrew/bin/ffmpeg`* | `0 MB` additional | **Excellent** | Lossless/optimized animated WebP & APNG micro-animations (twinkling kirakira sparkles, subtle Aero shimmer, Cyberwave LED pulses) with reduced-motion static frame 0 |
| **GIMP (Batch / Script-Fu)** | **Optional (Redundant if Blender + Inkscape + ImageMagick are used)** | **Headless batch mode** (`gimp -i -b '(script-fu ...)' -b '(gimp-quit 0)'`) — steeper Scheme/Python-Fu syntax than ImageMagick | **GPL-3.0+** (commercial-safe) | `brew install --cask gimp` | `~650 MB` | **Good** | Manual layer compositing / touch-up of scalloped eyelet lace or painted textures if needed |
| **Krita** | **Optional (GUI-first digital painting; not needed for CLI automation)** | **Limited headless automation** (Python plugin API exists inside GUI, not designed as a headless render pipeline) | **GPL-3.0+** (commercial-safe) | `brew install --cask krita` | `~450 MB` | **Good** | Optional manual illustration / hand-painted mascot expressions (Mochimimi / Puru) if an artist draws by hand |
| **ComfyUI + Local Image Models** *(SDXL / Flux / LoRAs)* | **NOT Recommended on Internal Disk Today** | **Full programmatic REST API** (`POST /prompt` with JSON workflow graphs + transparent-layer nodes like LayerDiffuse) | ComfyUI: **GPL-3.0**; Model weights vary: **SDXL 1.0 (CreativeML Open RAIL++-M)**, **Flux.1 Schnell (Apache-2.0)**, **Flux.1 Dev (Non-Commercial — DO NOT USE)** | `git clone https://github.com/comfyanonymous/ComfyUI.git && pip install -r requirements.txt` + model downloads (**External SSD strongly required**) | `12–28 GiB` (venv + PyTorch MPS + SDXL/Flux checkpoints + ControlNet) | **Constrained** (16 GB unified RAM can run FP8/quantized SDXL/Flux Schnell via MPS slowly; **`33 GiB` free internal disk is too tight** — would risk macOS swap starvation) | Only worthwhile if mounted on an external SSD (`>= 100 GiB` free) for batch concept/texture generation |
| **Cursor Native `GenerateImage`** | **Already Available (Concept / Opaque Backdrop Only)** | **Interactive tool call only** (no batch REST API, outputs opaque JPEG only, no alpha channel, no editable vectors, no integer pixel grid) | Subject to Cursor workspace terms | *Already built-in* | `0 MB` | **Cloud-hosted** | Full-page art direction ideation, opaque scenic backdrops (Aero sky/water horizon, Cyberwave atmosphere), character pose references — **NOT** final transparent UI chrome, vectors, or pixel sprites |

---

## 2. Recommended Minimal Free Production Stack (Zero Paid Software)

To unblock 100% of authentic production artwork for Classic, Cyberwave, Aero Paradise, Metro Pulse, and Sugar.exe **without purchasing Aseprite or filling the 33 GiB internal disk with AI checkpoints**, the optimal stack is:

1. **Keep already-installed:** `FFmpeg 8.1.2`, Python `Pillow 11.1.0`, Node `sharp`, and Cursor `GenerateImage` (for opaque scenic backdrops only).
2. **Owner-authorized lightweight installs (`~1.68 GiB` total disk — completely safe on 33 GiB free space):**
   ```bash
   brew install imagemagick
   brew install --cask blender inkscape libresprite
   ```
   - **Total footprint:** `~1.68 GiB` (`ImageMagick ~120 MB` + `Blender ~950 MB` + `Inkscape ~550 MB` + `LibreSprite ~65 MB`).
   - **Total cost:** `$0` (100% free, open-source, commercial-safe outputs).
   - **Programmatic coverage:** 100% scriptable end-to-end via Python (`bpy` for Blender 3D RGBA glass/metal + `PIL` + `subprocess` for Inkscape CLI, ImageMagick `magick`, LibreSprite CLI, and FFmpeg) directly into `$THEME_MASTER_VAULT_DIR` and `scripts/theme-pipeline/`.
3. **Defer ComfyUI / Local Diffusion** unless/until an external SSD (`>= 100 GiB` free) is attached — and if ever adopted, restrict strictly to Apache-2.0 / commercial-verified weights (never Flux.1 Dev non-commercial).
