import type { Metadata } from "next";
import "@retro-social/design-tokens/tokens.css";
import "./globals.css";
import { getDisplayTitle, brandingConfig } from "@retro-social/branding";

export const metadata: Metadata = {
  title: getDisplayTitle(),
  description:
    brandingConfig.slogan ||
    "Project Space — internal development shell (public branding undecided).",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
