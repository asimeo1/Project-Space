"use client";

import { PublicShell, type PublicNavKey } from "./PublicShell";

export type RetroNavSection = PublicNavKey;

interface RetroChromeProps {
  activeSection: RetroNavSection;
  children: React.ReactNode;
}

/**
 * Compatibility wrapper preserving existing auth & security pages while rendering
 * the unified Phase 3 14-item classic retro navigation shell.
 */
export function RetroChrome({ activeSection, children }: RetroChromeProps) {
  return <PublicShell activeNav={activeSection}>{children}</PublicShell>;
}
