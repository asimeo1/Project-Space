import type { Metadata } from "next";
import { cookies } from "next/headers";
import type { CSSProperties } from "react";
import "@fontsource/archivo-black/400.css";
import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "@fontsource/chakra-petch/400.css";
import "@fontsource/chakra-petch/700.css";
import "@fontsource/dotgothic16/400.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/700.css";
import "@fontsource/inter/400.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import "@fontsource/lexend/400.css";
import "@fontsource/lexend/700.css";
import "@fontsource/m-plus-rounded-1c/400.css";
import "@fontsource/m-plus-rounded-1c/700.css";
import "@fontsource/nunito/400.css";
import "@fontsource/nunito/700.css";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/silkscreen/400.css";
import "@fontsource/silkscreen/700.css";
import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/syne/700.css";
import "@fontsource/vt323/400.css";
import "@fontsource/work-sans/400.css";
import "@fontsource/work-sans/700.css";
import "@retro-social/design-tokens/tokens.css";
import "@retro-social/themes/themes.css";
import "./globals.css";
import { getDisplayTitle, brandingConfig } from "@retro-social/branding";
import {
  APPEARANCE_COOKIE_NAME,
  parseAppearanceCookie,
  THEME_FONTS_BY_KEY,
} from "@retro-social/themes";
import { ThemeProvider } from "../components/themes/ThemeProvider";

export const metadata: Metadata = {
  title: getDisplayTitle(),
  description:
    brandingConfig.slogan ||
    "Project Space — internal development shell (public branding undecided).",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(APPEARANCE_COOKIE_NAME)?.value;
  const { effective: ssrPrefs } = parseAppearanceCookie(rawCookie);

  const fontVars = {
    "--ps-font-body":
      THEME_FONTS_BY_KEY[ssrPrefs.bodyFontKey]?.cssFamily ??
      '"Courier New", Courier, "Liberation Mono", monospace',
    "--ps-font-heading":
      THEME_FONTS_BY_KEY[ssrPrefs.headingFontKey]?.cssFamily ??
      '"Courier New", Courier, "Liberation Mono", monospace',
  } as CSSProperties;

  return (
    <html
      lang="en"
      data-theme={ssrPrefs.themeKey}
      data-env={ssrPrefs.environmentKey}
      data-bg={ssrPrefs.backgroundKey}
      data-pattern={ssrPrefs.patternKey}
      data-texture={ssrPrefs.textureKey}
      data-overlay={ssrPrefs.overlayKey}
      data-ornament={ssrPrefs.ornamentPackKey}
      data-text-scale={ssrPrefs.textScale}
      data-deco={ssrPrefs.decorationIntensity}
      data-motion={ssrPrefs.reducedMotionMode}
      data-ambient-motion={ssrPrefs.ambientAnimationsEnabled ? "on" : "off"}
      data-interaction-motion={ssrPrefs.interactionAnimationsEnabled ? "on" : "off"}
      data-cursor={ssrPrefs.customCursorEnabled ? "custom" : "system"}
      data-contrast={ssrPrefs.highContrastMode}
      style={fontVars}
    >
      <body>
        <ThemeProvider initialPreferences={ssrPrefs}>{children}</ThemeProvider>
      </body>
    </html>
  );
}
