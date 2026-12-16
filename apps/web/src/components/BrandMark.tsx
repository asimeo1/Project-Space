"use client";

import { getDisplayTitle, resolveBrandAsset } from "@retro-social/branding";
import type { ThemeKey } from "@retro-social/themes";

export function BrandMark({
  themeKey,
  role = "wordmark",
  contrast = "auto",
  viewport = "desktop",
}: {
  themeKey: ThemeKey | string;
  role?:
    "wordmark" | "compactMark" | "headerDesktop" | "headerCompact" | "decorative" | "badge88x31";
  contrast?: "light" | "dark" | "auto";
  viewport?: "desktop" | "compact";
}) {
  const brandName = getDisplayTitle();
  const resolved = resolveBrandAsset({
    themeKey,
    role,
    contrast,
    viewport,
    brandName,
  });

  if (resolved.kind === "asset") {
    return (
      <img src={resolved.src} alt={resolved.alt} width={resolved.width} height={resolved.height} />
    );
  }

  return (
    <span className="ps-brand-text-fallback" data-brand-fallback={resolved.reason}>
      {resolved.text}
    </span>
  );
}
