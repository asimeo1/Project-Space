import React from "react";

export type RetroIconName =
  | "home"
  | "browse"
  | "search"
  | "mail"
  | "chat"
  | "user"
  | "friend-add"
  | "friend-ok"
  | "star"
  | "share"
  | "group"
  | "block"
  | "flag"
  | "crown"
  | "music"
  | "palette"
  | "shield"
  | "edit"
  | "lock"
  | "sparkle";

interface RetroIconProps {
  name: RetroIconName;
  size?: number;
  className?: string;
}

/**
 * Original 16x16 crisp colourful early-2000s retro SVG icon set (no external icon library bloat).
 */
export function RetroIcon({ name, size = 16, className }: RetroIconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 16 16",
    fill: "none",
    xmlns: "http://www.w3.org/2000/svg",
    "aria-hidden": true as const,
    className: className ? `retro-icon ${className}` : "retro-icon",
  };

  switch (name) {
    case "home":
      return (
        <svg {...common}>
          <path
            d="M2 8L8 2.5L14 8V14H10V10H6V14H2V8Z"
            fill="#ffd966"
            stroke="#1e3a6e"
            strokeWidth="1.2"
          />
          <path
            d="M1.5 8.5L8 2L14.5 8.5"
            stroke="#b03a2e"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
        </svg>
      );
    case "browse":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6" fill="#7eb6ff" stroke="#1e3a6e" strokeWidth="1.2" />
          <path
            d="M2.5 8H13.5M8 2V14M4.5 3.8C6 5.2 6 10.8 4.5 12.2M11.5 3.8C10 5.2 10 10.8 11.5 12.2"
            stroke="#1e3a6e"
            strokeWidth="1"
          />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="4.5" fill="#d9ecff" stroke="#1e3a6e" strokeWidth="1.4" />
          <path d="M10.5 10.5L14 14" stroke="#b35900" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "mail":
      return (
        <svg {...common}>
          <rect
            x="1.5"
            y="3.5"
            width="13"
            height="9"
            fill="#fff5cc"
            stroke="#1e3a6e"
            strokeWidth="1.2"
          />
          <path d="M2 4L8 9L14 4" stroke="#2f5aa0" strokeWidth="1.2" />
        </svg>
      );
    case "chat":
      return (
        <svg {...common}>
          <path d="M2 3H14V11H7L3.5 14V11H2V3Z" fill="#b8f0c8" stroke="#16592d" strokeWidth="1.2" />
          <circle cx="5.5" cy="7" r="1" fill="#16592d" />
          <circle cx="8" cy="7" r="1" fill="#16592d" />
          <circle cx="10.5" cy="7" r="1" fill="#16592d" />
        </svg>
      );
    case "user":
      return (
        <svg {...common}>
          <circle cx="8" cy="5.2" r="2.8" fill="#ffd6a5" stroke="#1e3a6e" strokeWidth="1.2" />
          <path
            d="M3 14C3 10.8 5.2 9.2 8 9.2C10.8 9.2 13 10.8 13 14H3Z"
            fill="#6b9ce8"
            stroke="#1e3a6e"
            strokeWidth="1.2"
          />
        </svg>
      );
    case "friend-add":
      return (
        <svg {...common}>
          <circle cx="6.2" cy="5.2" r="2.6" fill="#ffd6a5" stroke="#1e3a6e" strokeWidth="1.1" />
          <path
            d="M1.8 13.8C1.8 11 3.7 9.4 6.2 9.4C8.7 9.4 10.6 11 10.6 13.8H1.8Z"
            fill="#4f8ce8"
            stroke="#1e3a6e"
            strokeWidth="1.1"
          />
          <path d="M12.5 4.5V9.5M10 7H15" stroke="#167a36" strokeWidth="1.8" />
        </svg>
      );
    case "friend-ok":
      return (
        <svg {...common}>
          <circle cx="6.2" cy="5.2" r="2.6" fill="#ffd6a5" stroke="#1e3a6e" strokeWidth="1.1" />
          <path
            d="M1.8 13.8C1.8 11 3.7 9.4 6.2 9.4C8.7 9.4 10.6 11 10.6 13.8H1.8Z"
            fill="#4f8ce8"
            stroke="#1e3a6e"
            strokeWidth="1.1"
          />
          <path d="M10.2 7.2L12 9L15 5.5" stroke="#167a36" strokeWidth="1.8" />
        </svg>
      );
    case "star":
      return (
        <svg {...common}>
          <path
            d="M8 1.5L10 5.6L14.5 6.2L11.2 9.4L12 14L8 11.8L4 14L4.8 9.4L1.5 6.2L6 5.6L8 1.5Z"
            fill="#ffd23f"
            stroke="#9e6b00"
            strokeWidth="1.1"
          />
        </svg>
      );
    case "share":
      return (
        <svg {...common}>
          <path
            d="M9 3L14 7.5L9 12V9.2C5.2 9.2 3.2 10.5 2 13C2.5 8.5 5 6.2 9 6V3Z"
            fill="#7cb8ff"
            stroke="#1e3a6e"
            strokeWidth="1.1"
          />
        </svg>
      );
    case "group":
      return (
        <svg {...common}>
          <circle cx="5.2" cy="5.5" r="2.2" fill="#ffd6a5" stroke="#1e3a6e" strokeWidth="1.1" />
          <circle cx="10.8" cy="5.5" r="2.2" fill="#f7c6d9" stroke="#1e3a6e" strokeWidth="1.1" />
          <path
            d="M1.5 13.5C1.5 11.2 3.1 9.8 5.2 9.8C7.3 9.8 8.9 11.2 8.9 13.5H1.5Z"
            fill="#5e96e8"
            stroke="#1e3a6e"
            strokeWidth="1.1"
          />
          <path
            d="M7.1 13.5C7.1 11.2 8.7 9.8 10.8 9.8C12.9 9.8 14.5 11.2 14.5 13.5H7.1Z"
            fill="#d97aa6"
            stroke="#1e3a6e"
            strokeWidth="1.1"
          />
        </svg>
      );
    case "block":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6" fill="#ffd9d9" stroke="#b00000" strokeWidth="1.4" />
          <path d="M4 4L12 12" stroke="#b00000" strokeWidth="1.6" />
        </svg>
      );
    case "flag":
      return (
        <svg {...common}>
          <path d="M3.5 2V14.5" stroke="#333333" strokeWidth="1.4" />
          <path
            d="M4 2.5H13L11.2 6L13 9.5H4V2.5Z"
            fill="#ff6b6b"
            stroke="#8a1414"
            strokeWidth="1.1"
          />
        </svg>
      );
    case "crown":
      return (
        <svg {...common}>
          <path
            d="M2 12L3 5L6.5 8L8 3.5L9.5 8L13 5L14 12H2Z"
            fill="#f5c542"
            stroke="#8a6500"
            strokeWidth="1.2"
          />
        </svg>
      );
    case "music":
      return (
        <svg {...common}>
          <path d="M6 12V4L13 2.5V10.5" stroke="#1e3a6e" strokeWidth="1.4" />
          <circle cx="4.5" cy="12" r="2" fill="#70b5ff" stroke="#1e3a6e" strokeWidth="1.1" />
          <circle cx="11.5" cy="10.5" r="2" fill="#70b5ff" stroke="#1e3a6e" strokeWidth="1.1" />
        </svg>
      );
    case "palette":
      return (
        <svg {...common}>
          <path
            d="M8 2C4.5 2 2 4.6 2 8C2 11.3 4.5 14 8 14C9.4 14 10.2 13.1 10.2 12.1C10.2 11.3 9.7 10.8 10.6 10.4C11.3 10.1 14 10.2 14 7.7C14 4.3 11.3 2 8 2Z"
            fill="#fff2cc"
            stroke="#1e3a6e"
            strokeWidth="1.2"
          />
          <circle cx="5.5" cy="6.5" r="1" fill="#d93838" />
          <circle cx="8" cy="5" r="1" fill="#2f7de1" />
          <circle cx="10.8" cy="6.5" r="1" fill="#2e9e4f" />
        </svg>
      );
    case "shield":
      return (
        <svg {...common}>
          <path
            d="M8 1.8L13.5 4V8.2C13.5 11.4 11.1 13.5 8 14.5C4.9 13.5 2.5 11.4 2.5 8.2V4L8 1.8Z"
            fill="#cce0ff"
            stroke="#1e3a6e"
            strokeWidth="1.2"
          />
          <path d="M5.5 8.2L7.3 10L10.8 6.2" stroke="#167a36" strokeWidth="1.5" />
        </svg>
      );
    case "edit":
      return (
        <svg {...common}>
          <path
            d="M2.5 13.5L4 9.5L11 2.5L13.5 5L6.5 12L2.5 13.5Z"
            fill="#ffe18c"
            stroke="#1e3a6e"
            strokeWidth="1.2"
          />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <path d="M5 7V5C5 3.3 6.3 2 8 2C9.7 2 11 3.3 11 5V7" stroke="#1e3a6e" strokeWidth="1.3" />
          <rect
            x="3.2"
            y="7"
            width="9.6"
            height="7"
            fill="#ffd966"
            stroke="#1e3a6e"
            strokeWidth="1.2"
          />
        </svg>
      );
    case "sparkle":
      return (
        <svg {...common}>
          <path
            d="M8 1.5L9.5 6.5L14.5 8L9.5 9.5L8 14.5L6.5 9.5L1.5 8L6.5 6.5L8 1.5Z"
            fill="#ffdf6b"
            stroke="#b37400"
            strokeWidth="1"
          />
        </svg>
      );
  }
}
