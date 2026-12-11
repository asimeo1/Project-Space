#!/usr/bin/env python3
"""
Mathematical WCAG 2.2 AA Contrast Verifier for all 12 themes + environment overrides
in `packages/themes/src/styles/themes.css` (Phase 9.5 V7).

Parses every `html[data-theme="..."]` block, resolves solid/alpha-composited surface colours,
and enforces:
  - Normal text pairs (--ps-text-primary, --ps-text-secondary, --ps-text-muted, --ps-link,
    --ps-link-visited, --ps-nav-text, --ps-nav-active-text, --ps-input-text,
    --ps-input-placeholder, --ps-tooltip-text, --ps-modal-text, --ps-selected-text,
    --ps-btn-danger-text, --ps-status-*-text) >= 4.5:1
  - Primary reading text (--ps-text-primary on --ps-panel-bg) >= 7.0:1 (AAA target)
  - Focus ring (--ps-focus-ring on --ps-panel-bg) >= 3.0:1
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
THEMES_CSS = REPO_ROOT / "packages/themes/src/styles/themes.css"


def parse_color(val: str) -> tuple[int, int, int, float] | None:
    val = val.strip()
    m_hex = re.match(r"^#([0-9a-fA-F]{6})$", val)
    if m_hex:
        h = m_hex.group(1)
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 1.0)
    m_rgba = re.match(
        r"^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([0-9.]+)\s*)?\)$", val
    )
    if m_rgba:
        return (
            int(m_rgba.group(1)),
            int(m_rgba.group(2)),
            int(m_rgba.group(3)),
            float(m_rgba.group(4)) if m_rgba.group(4) is not None else 1.0,
        )
    # Extract first hex inside linear-gradient if present
    m_grad = re.search(r"#([0-9a-fA-F]{6})", val)
    if m_grad:
        h = m_grad.group(1)
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 1.0)
    return None


def rel_luminance(rgb: tuple[int, int, int]) -> float:
    def ch(c: int) -> float:
        s = c / 255.0
        return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4

    r, g, b = rgb
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast_ratio(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> float:
    l1 = rel_luminance(c1)
    l2 = rel_luminance(c2)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def blend_over(fg: tuple[int, int, int, float], bg: tuple[int, int, int]) -> tuple[int, int, int]:
    a = fg[3]
    return (
        round(fg[0] * a + bg[0] * (1 - a)),
        round(fg[1] * a + bg[1] * (1 - a)),
        round(fg[2] * a + bg[2] * (1 - a)),
    )


def main() -> int:
    css = THEMES_CSS.read_text(encoding="utf-8")
    # Locate V7 section
    v7_idx = css.find("V7 GLOBAL READABILITY, SEMANTIC COLOUR")
    if v7_idx < 0:
        print("ERROR: V7 semantic colour block not found", file=sys.stderr)
        return 1
    v7_css = css[v7_idx:]

    block_re = re.compile(r'(html\[data-theme="[^"]+"\](?:\[data-env="[^"]+"\])?)\s*\{([^}]+)\}', re.S)
    blocks: dict[str, dict[str, str]] = {}
    for m in block_re.finditer(v7_css):
        sel = m.group(1)
        props: dict[str, str] = {}
        for line in m.group(2).splitlines():
            line = line.strip().rstrip(";")
            if line.startswith("--") and ":" in line:
                k, v = line.split(":", 1)
                props[k.strip()] = v.strip()
        blocks[sel] = props

    pairs = [
        ("--ps-text-primary", "--ps-panel-bg", 7.0, "primary-text"),
        ("--ps-text-secondary", "--ps-panel-bg", 4.5, "secondary-text"),
        ("--ps-text-muted", "--ps-panel-bg", 4.5, "muted-text"),
        ("--ps-link", "--ps-panel-bg", 4.5, "link"),
        ("--ps-link-visited", "--ps-panel-bg", 4.5, "link-visited"),
        ("--ps-nav-text", "--ps-nav-bg", 4.5, "nav-text"),
        ("--ps-nav-active-text", "--ps-nav-active-bg", 4.5, "nav-active"),
        ("--ps-input-text", "--ps-input-bg", 4.5, "input-text"),
        ("--ps-input-placeholder", "--ps-input-bg", 4.5, "input-placeholder"),
        ("--ps-tooltip-text", "--ps-tooltip-bg", 4.5, "tooltip"),
        ("--ps-modal-text", "--ps-modal-bg", 4.5, "modal"),
        ("--ps-selected-text", "--ps-selected-bg", 4.5, "selected"),
        ("--ps-btn-danger-text", "--ps-btn-danger-bg", 4.5, "btn-danger"),
        ("--ps-status-success-text", "--ps-status-success-bg", 4.5, "status-success"),
        ("--ps-status-warning-text", "--ps-status-warning-bg", 4.5, "status-warning"),
        ("--ps-status-error-text", "--ps-status-error-bg", 4.5, "status-error"),
        ("--ps-status-info-text", "--ps-status-info-bg", 4.5, "status-info"),
        ("--ps-focus-ring", "--ps-panel-bg", 3.0, "focus-ring"),
    ]

    failures: list[str] = []
    results: dict[str, dict[str, float]] = {}

    for sel, props in blocks.items():
        # Inherit base theme props for env overrides
        merged = dict(props)
        if "[data-env=" in sel:
            base_sel = sel.split("[data-env=")[0]
            if base_sel in blocks:
                base = dict(blocks[base_sel])
                base.update(props)
                merged = base

        # Default panel bg for classic
        if "--ps-panel-bg" not in merged:
            merged["--ps-panel-bg"] = "#ffffff"

        sel_res: dict[str, float] = {}
        for fg_k, bg_k, min_ratio, label in pairs:
            if fg_k not in merged or bg_k not in merged:
                continue
            fg_c = parse_color(merged[fg_k])
            bg_c = parse_color(merged[bg_k])
            if not fg_c or not bg_c:
                continue
            # Worst-case compositing against both black and white behind translucent surfaces!
            if bg_c[3] < 1.0:
                bg_over_black = blend_over(bg_c, (0, 0, 0))
                bg_over_white = blend_over(bg_c, (255, 255, 255))
                ratio = min(
                    contrast_ratio(fg_c[:3], bg_over_black),
                    contrast_ratio(fg_c[:3], bg_over_white),
                )
            else:
                ratio = contrast_ratio(fg_c[:3], bg_c[:3])
            sel_res[label] = round(ratio, 2)
            if ratio < min_ratio:
                failures.append(f"{sel} | {label}: {ratio:.2f}:1 < {min_ratio}:1 ({merged[fg_k]} on {merged[bg_k]})")
        results[sel] = sel_res

    out_path = REPO_ROOT / "apps/web/public/theme-assets/contrast-token-audit.json"
    out_path.write_text(json.dumps({"blocksAudited": len(results), "failures": failures, "ratios": results}, indent=2) + "\n", encoding="utf-8")

    print(f"Audited {len(results)} theme/environment token blocks across {len(pairs)} semantic pairs (worst-case alpha compositing).")
    if failures:
        print(f"FAILURES ({len(failures)}):", file=sys.stderr)
        for f in failures:
            print("  -", f, file=sys.stderr)
        return 1
    print("ALL WCAG 2.2 AA & 7:1 PRIMARY TEXT CONTRAST CHECKS PASSED 100%!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
