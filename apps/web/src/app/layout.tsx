import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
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
import { getDisplayTitle, getMetadataDescription } from "@retro-social/branding";
import {
  APPEARANCE_COOKIE_NAME,
  parseAppearanceCookie,
  THEME_FONTS_BY_KEY,
} from "@retro-social/themes";
import { ThemeProvider } from "../components/themes/ThemeProvider";
import {
  buildSuspendedProfilePreferences,
  isPersonalProfilePathname,
} from "../lib/profile-theme-suspension";

export async function generateMetadata(): Promise<Metadata> {
  const metadata: Metadata = {
    title: getDisplayTitle(),
    description: getMetadataDescription(),
  };
  if ((process.env.APP_ENV ?? "local") === "staging") {
    metadata.robots = { index: false, follow: false, nocache: true };
  }
  return metadata;
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const rawCookie = cookieStore.get(APPEARANCE_COOKIE_NAME)?.value;
  const { effective: ssrPrefs } = parseAppearanceCookie(rawCookie);
  const requestPathname = headerStore.get("x-ps-pathname");
  const isProfileRoute = isPersonalProfilePathname(requestPathname);
  const renderPrefs = isProfileRoute ? buildSuspendedProfilePreferences(ssrPrefs) : ssrPrefs;

  const fontVars = {
    "--ps-font-body":
      THEME_FONTS_BY_KEY[renderPrefs.bodyFontKey]?.cssFamily ??
      '"Courier New", Courier, "Liberation Mono", monospace',
    "--ps-font-heading":
      THEME_FONTS_BY_KEY[renderPrefs.headingFontKey]?.cssFamily ??
      '"Courier New", Courier, "Liberation Mono", monospace',
  } as CSSProperties;

  return (
    <html
      lang="en"
      data-theme={renderPrefs.themeKey}
      data-env={renderPrefs.environmentKey}
      data-bg={renderPrefs.backgroundKey}
      data-pattern={renderPrefs.patternKey}
      data-texture={renderPrefs.textureKey}
      data-overlay={renderPrefs.overlayKey}
      data-ornament={renderPrefs.ornamentPackKey}
      data-text-scale={renderPrefs.textScale}
      data-deco={renderPrefs.decorationIntensity}
      data-motion={renderPrefs.reducedMotionMode}
      data-ambient-motion={renderPrefs.ambientAnimationsEnabled ? "on" : "off"}
      data-interaction-motion={renderPrefs.interactionAnimationsEnabled ? "on" : "off"}
      data-cursor={renderPrefs.customCursorEnabled ? "custom" : "system"}
      data-contrast={renderPrefs.highContrastMode}
      data-profile-route={isProfileRoute ? "true" : undefined}
      style={fontVars}
    >
      <body>
        <ThemeProvider initialPreferences={ssrPrefs}>{children}</ThemeProvider>
      </body>
    </html>
  );
}
