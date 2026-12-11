# Project Space — Workstation Assessment, Creative Tooling Setup & Commercial License Register

## 1. Re-Verified Local Workstation Assessment (Observed `2026-12-11`)

> **Important:** Do not assume this laptop is the sole intended production workstation; the owner may run heavier 3D/AI generation workloads on a more powerful MacBook Pro or external storage volume. No personal files were deleted or moved, no system-wide applications were installed, no commercial licenses were activated, and no large model weights were downloaded.

| Capability | Verified Measurement | Notes / Constraints |
| --- | --- | --- |
| **Hardware Model** | MacBook Pro (`Mac16,1`, `MXCM3B/A`) | Apple Silicon arm64 (`Darwin 25.5.0`) |
| **Processor** | Apple M4 — 10-core CPU (4 Performance, 6 Efficiency) | Strong single-thread & media throughput |
| **GPU / Metal** | Apple M4 — 10-core Built-In GPU (`Metal: Supported`) | Hardware Metal supported; note sandboxed agent shells block IOKit (`torch.backends.mps.is_available() == False` inside sandbox, `True` on unsandboxed host) |
| **Unified Memory** | `16 GB` (`17,179,869,184` bytes) | Suitable for Blender EEVEE/Cycles & 4-bit/8-bit quantized SDXL/Flux; tight for unquantized 24 GB+ models |
| **Internal Storage** | `926 GiB` total / `839 GiB` used / **`33 GiB` free (`97%` capacity)** | **Hard safety constraint:** Do NOT download multi-GB AI checkpoints or store full 45–95 GB master vault on internal SSD |
| **Mounted External Volumes** | None mounted (`/Volumes` contains only `Macintosh HD -> /`) | Vault CLI enforces configurable `THEME_MASTER_VAULT_DIR` and refuses large writes if free space < `MIN_FREE_GB` |
| **Installed Dev & Media CLIs ($0)** | `node v22.14.0`, `pnpm 9.15.0`, `sharp@0.35.6`, `@playwright/test@1.65.2`, `ffmpeg 8.1.2`, `python3 3.13.5` (`torch 2.13.0`, `PIL 11.1.0`, `skimage 0.25.0`, `numpy 2.1.3`) | Actively usable right now for optimization, compositing, sprite packing, animation encoding, seam & perceptual-hash checks |
| **Missing Free OSS CLIs (Not Installed Yet)** | `blender`, `inkscape`, `imagemagick` (`magick`), `vtracer`, `potrace`, `svgo`, `git-lfs`, `gimp`, `krita`; Python `cv2`, `rembg`, `diffusers`, `imagehash`, `cairosvg` | Reproducible setup commands documented below — do not install system-wide without owner authorization |
| **Commercial Apps Present in `/Applications`** | `Maxon Cinema 4D 2026`, `Adobe Illustrator 2025/2026`, `Adobe After Effects 2025/2026`, `Adobe Media Encoder 2026`, `Topaz Photo`, `Topaz Video` | **License & CLI status UNVERIFIED** — untouched; pipeline defaults strictly to $0 OSS tools |
| **Cursor Image Generation** | Native `GenerateImage` tool (`description`, `aspect_ratio`, `reference_image_paths`) | Interactive single-image generation tool only — **NOT** a programmatic bulk API; supports reference-guided hero studies & character sheets |
| **External Consumer AI UIs** | ChatGPT.app / Midjourney / Firefly etc. | **No bulk programmatic API assumed.** Supported cleanly via manual drop into `$THEME_MASTER_VAULT_DIR/inbox/<theme>/` + automated ingestion CLI |

---

## 2. Reproducible Setup Instructions for Missing Open-Source Tools (Run Only When Authorized & Storage Ready)

> Run on the target production workstation once `>= 120 GB` free space (or an external USB-C SSD mounted at `THEME_MASTER_VAULT_DIR`) is available.

### macOS Homebrew OSS Tools ($0)
```bash
# 3D PBR headless rendering, vector tooling, raster effects, SVG optimization
brew install --cask blender inkscape
brew install imagemagick vtracer potrace svgo git-lfs
```

### Dedicated Python Virtual Environment for Local AI / Alpha Matting / QC ($0)
```bash
python3 -m venv "$THEME_MASTER_VAULT_DIR/.venv"
source "$THEME_MASTER_VAULT_DIR/.venv/bin/activate"
pip install --upgrade pip
# Alpha matting, perceptual hashing, OpenCV & SVG rasterization
pip install rembg onnxruntime opencv-python-headless imagehash cairosvg pillow scikit-image
# Optional local diffusion on Apple Silicon MPS (requires >= 25 GB free disk for checkpoints!)
pip install torch diffusers transformers accelerate safetensors controlnet-aux
```

### Vault Environment Configuration
```bash
export THEME_MASTER_VAULT_DIR="/Volumes/ProjectSpaceVault/theme-master-vault"
export THEME_VAULT_MIN_FREE_GB="15"
pnpm --filter @retro-social/themes exec node ../../scripts/theme-pipeline/cli.mjs init-vault
```

---

## 3. Commercial Usage Rights & License Verification Register

**Policy:** Unknown-license models, checkpoints, LoRAs, fonts, HDRIs, or reference photographs are **STRICTLY FORBIDDEN** in production artwork. Every resource below has been reviewed for commercial distribution compatibility; any item marked `restricted` or `verify_before_use` is blocked from automated production until explicitly cleared.

| Category | Resource | Verified License | Commercial Use Allowed? | Usage Restrictions / Notes |
| --- | --- | --- | --- | --- |
| **AI Base Model (Local)** | **FLUX.1 [schnell]** (Black Forest Labs) | `Apache-2.0` | **Yes** | Permissive commercial use of weights & generated outputs; keep `NOTICE` attribution. |
| **AI Base Model (Local)** | **FLUX.1 [dev]** (Black Forest Labs) | Non-Commercial License | **NO — BLOCKED** | Non-commercial weights; prohibited for Project Space production assets. |
| **AI Base Model (Local)** | **SDXL 1.0 Base** (Stability AI) | `CreativeML Open RAIL++-M` | **Yes (with RAIL-M restrictions)** | Commercial output allowed; must include license & obey use-based restrictions. |
| **AI Base Model (Local)** | **SD 3.5 Medium/Large** | Stability AI Community License | **Conditional (< $1M rev)** | Requires enterprise license above threshold; prefer `Apache-2.0` models (FLUX.1-schnell) to avoid threshold risk. |
| **ControlNet / IP-Adapter** | **ControlNet 1.1 / SDXL ControlNet (lllyasviel)** | `Apache-2.0` / `OpenRAIL` (per checkpoint) | **Verify per checkpoint** | Check exact HuggingFace model card before downloading; `tencent/IP-Adapter` base code is `Apache-2.0`, but specific InsightFace/FaceID weights are **non-commercial (BLOCKED)** — use non-FaceID CLIP image-encoder adapters only! |
| **Alpha Matting** | **rembg / IS-Net / U2-Net** (`danielgatis/rembg`) | `MIT` / `Apache-2.0` | **Yes** | Safe for commercial alpha extraction. **Note:** `BRIA-RMBG-1.4` / `2.0` weights are **non-commercial (`CC BY-NC 4.0`) — BLOCKED** for commercial use! Use `IS-Net` (`Apache-2.0`) or `BiRefNet` (`MIT`) instead. |
| **LoRA Adapters** | Community Civitai/HF LoRAs | Varies widely (many `CC BY-NC` or unverified training sets) | **BLOCKED by default** | Zero third-party LoRAs allowed unless license is explicitly `Apache-2.0` / `MIT` / `CC0` and recorded in `LICENSES.manifest.json`. |
| **3D PBR Materials & HDRIs** | **Poly Haven** (`polyhaven.com`) | `CC0-1.0` | **Yes** | Public domain dedication; zero attribution required (still logged in provenance). |
| **3D PBR Materials** | **ambientCG** (`ambientcg.com`) | `CC0-1.0` | **Yes** | Public domain dedication; safe for commercial Blender PBR pipelines. |
| **3D Software** | **Blender 4.x** | `GPL-3.0` (tool); outputs owned by creator | **Yes** | Rendered PNG/WebP outputs & `.blend` scene data are NOT GPL-encumbered. |
| **Vector Software** | **Inkscape / vtracer / SVGO** | `GPL-2.0+` / `MIT` | **Yes** | Exported SVG/WebP artwork is owned by creator. |
| **Typography (Self-Hosted WOFF2)** | **Fontsource / Google Fonts open packages** (`Atkinson Hyperlegible`, `Lexend`, `Space Grotesk`, `Orbitron`, `IBM Plex Mono`, `VT323`, `DotGothic16`, `Silkscreen`, `Inter`, `Nunito`, `M PLUS Rounded 1c`, `Syne`, `Chakra Petch`, `JetBrains Mono`, `Share Tech Mono`, `Archivo Black`, `Bricolage Grotesque`, `Plus Jakarta Sans`, `DM Sans`, `Work Sans`) | `SIL OFL 1.1` / `Apache-2.0` | **Yes** | Self-hosted first-party WOFF2 only; zero third-party font CDNs; include upstream `OFL.txt` / `LICENSE` in `LICENSES.manifest.json`. |
| **Typography (System Stacks)** | `Courier New`, `Verdana`, `Tahoma`, `Arial`, `Georgia` | OS-provided system fonts | **Yes (via CSS stack only)** | **NEVER** extract or web-host Microsoft/Apple proprietary `.ttf`/`.woff2` binaries. Reference by CSS `font-family` stack only. |
| **Typography (Retro Bitmap)** | **INT 10h Oldschool PC Font Pack** | `CC BY-SA 4.0` | **Yes (with ShareAlike attribution)** | Requires attribution & ShareAlike on modified font files; note ShareAlike scope before embedding. **Shinonome 12×12** is verified Public Domain. |
| **Historical Museum Art** | **The Met Open Access** (Apollo busts `03.12.10b`, `59.77`) | `CC0-1.0` | **Yes** | Explicitly dedicated to public domain by The Metropolitan Museum of Art. |
| **Historical Reference Websites/Ads/UI** | MySpace, 2Advanced, Windows Vista, Sanrio, DoCoMo Kurita Emoji, iMac G3, etc. | Copyright / Trademark protected by respective owners | **REFERENCE STUDY ONLY — NEVER COPY** | Used exclusively for historical research, layout grammar, lighting, and material principles. Zero protected logos, characters, sprites, or screenshots may be copied or redistributed. |
| **Photography** | Curated CC0 stock / museum public domain | `CC0-1.0` | **Yes** | Must store exact source URL, download date, SHA-256, and CC0 verification record in `$THEME_MASTER_VAULT_DIR/licenses/`. |
| **Cursor `GenerateImage` Output** | Generated original assets for Project Space | Subject to Cursor / model provider Terms of Service | **Verify owner Cursor plan commercial terms before production release** | Tagged `provenanceType: "ai_cursor_generate_image"`, `visualReviewStatus: "pending_owner_review"`, `approvedForProduction: false`. |
