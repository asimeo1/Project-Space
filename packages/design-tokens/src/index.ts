export const colors = {
  bg: "#ffffff",
  bgMuted: "#f0f0f0",
  nav: "#2f5aa0",
  header: "#1e3a6e",
  link: "#0000ee",
  linkVisited: "#551a8b",
  border: "#999999",
  text: "#111111",
  panel: "#ffffff",
  gold: "#c9a227",
  silver: "#9aa0a6",
  bronze: "#a97142",
  danger: "#b00000",
} as const;

export const fonts = {
  ui: '"Courier New", Courier, "Liberation Mono", monospace',
  code: '"Courier New", Courier, "Liberation Mono", monospace',
  adminUi: "Verdana, Tahoma, Arial, sans-serif",
} as const;

export const typography = {
  pageTitle: { size: "18px", lineHeight: "1.3", weight: 700 },
  sectionHeading: { size: "13px", lineHeight: "1.35", weight: 700 },
  profileName: { size: "17px", lineHeight: "1.25", weight: 700 },
  navLink: { size: "11.5px", lineHeight: "1.25", weight: 700 },
  body: { size: "13px", lineHeight: "1.48", weight: 400 },
  label: { size: "12px", lineHeight: "1.35", weight: 700 },
  button: { size: "12px", lineHeight: "1.25", weight: 700 },
  meta: { size: "11.5px", lineHeight: "1.35", weight: 400 },
  caption: { size: "11px", lineHeight: "1.35", weight: 400 },
  status: { size: "11.5px", lineHeight: "1.25", weight: 700 },
} as const;
