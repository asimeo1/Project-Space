import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";

export interface ProgressionArtworkSpec {
  slug: string;
  kind: "achievement" | "rank";
  name: string;
  altText: string;
  rarityOrTier:
    "common" | "uncommon" | "rare" | "epic" | "legendary" | "special_historical" | "rank";
  motif: string;
  accentHex: string;
  secondaryHex: string;
  seedVariant: number;
}

export interface RenderedArtworkBinary {
  slug: string;
  png: Buffer;
  sha256: string;
  width: number;
  height: number;
  mimeType: "image/png";
}

// Deterministic CRC32 table for RFC 2083 PNG chunk checksums
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// 10x10 inner pixel-art motif templates ('.' bg, '#' primary, '+' secondary, '*' highlight)
const MOTIF_TEMPLATES: Readonly<Record<string, readonly string[]>> = {
  guestbook: [
    ".########.",
    "##******##",
    "##.####.##",
    "##.++++.##",
    "##.####.##",
    "##.++++.##",
    "##......##",
    "##.####.##",
    "##******##",
    ".########.",
  ],
  browser: [
    "##########",
    "#**++++++#",
    "##########",
    "#........#",
    "#.######.#",
    "#.#++++#.#",
    "#.#++++#.#",
    "#.######.#",
    "#........#",
    "##########",
  ],
  modem: [
    "..........",
    "..######..",
    ".##++++##.",
    "##########",
    "#**..++..#",
    "##########",
    "#.#.#.#.##",
    "##########",
    "..##..##..",
    "..........",
  ],
  webring: [
    "..####....",
    ".##..##...",
    "##.##.##..",
    "##.#####..",
    ".##..####.",
    "..#####.##",
    "...##.##.#",
    "....##..##",
    ".....####.",
    "..........",
  ],
  bulletin: [
    "....**....",
    "##########",
    "#++++++++#",
    "#+######+#",
    "#+#....#+#",
    "#+#.##.#+#",
    "#+#....#+#",
    "#+######+#",
    "#++++++++#",
    "##########",
  ],
  paintbrush: [
    ".......##.",
    "......###.",
    ".....###..",
    "....###...",
    "...+##....",
    "..++#.....",
    ".+++......",
    ".**+......",
    "**........",
    "..........",
  ],
  crt_globe: [
    ".########.",
    "##......##",
    "##.####.##",
    "##+#++#+##",
    "##+####+##",
    "##+#++#+##",
    "##.####.##",
    "##......##",
    ".########.",
    "...####...",
  ],
  cd_stack: [
    "..######..",
    ".##****##.",
    "##*+##+*##",
    "##+####+##",
    "##*+##+*##",
    ".##****##.",
    "..######..",
    ".########.",
    "##########",
    ".########.",
  ],
  compass: [
    "....##....",
    "....##....",
    "..#.**.#..",
    ".###**###.",
    "##**++**##",
    ".###++###.",
    "..#.++.#..",
    "....##....",
    "....##....",
    "..........",
  ],
  cartridge: [
    ".########.",
    "##########",
    "##*++++*##",
    "##+####+##",
    "##+#**#+#.",
    "##+####+##",
    "##########",
    "#.######.#",
    "#.#.#.#.#.",
    "##########",
  ],
  envelope: [
    "..........",
    "##########",
    "##......##",
    "#.#....#.#",
    "#..#..#..#",
    "#...##...#",
    "#..+..+..#",
    "#.+....+.#",
    "##########",
    "..........",
  ],
  quill: [
    "......###.",
    ".....####.",
    "....###+#.",
    "...###++..",
    "..###++...",
    ".###++....",
    ".##++.....",
    ".##.......",
    "#*........",
    "..........",
  ],
  book: [
    ".###..###.",
    "##+##+##+#",
    "##+##+##+#",
    "##*##+##*#",
    "##+##+##+#",
    "##+##+##+#",
    "##+##+##+#",
    ".########.",
    "..######..",
    "..........",
  ],
  camera: [
    "...####...",
    "##########",
    "#*......+#",
    "#..####..#",
    "#.#++++#.#",
    "#.#+**+#.#",
    "#.#++++#.#",
    "#..####..#",
    "##########",
    "..........",
  ],
  floppy: [
    "#########.",
    "#..####.##",
    "#..#**#..#",
    "#..####..#",
    "#........#",
    "#.######.#",
    "#.#++++#.#",
    "#.#++++#.#",
    "##########",
    "..........",
  ],
  star_medal: [
    "....##....",
    "...####...",
    "###****###",
    ".##+**+##.",
    "..##++##..",
    ".###++###.",
    "###.##.###",
    "##......##",
    "..........",
    "..........",
  ],
  trophy: [
    "##########",
    "#*#++++#*#",
    "#*#++++#*#",
    ".##++++##.",
    "..######..",
    "....##....",
    "....##....",
    "..######..",
    ".########.",
    "..........",
  ],
  chat_forum: [
    ".########.",
    "##++++++##",
    "##+#**#+##",
    "##++++++##",
    "##+####+##",
    "##++++++##",
    ".########.",
    "...###....",
    "..##......",
    "..........",
  ],
  clubhouse: [
    "....##....",
    "...####...",
    "..##**##..",
    ".########.",
    "##++++++##",
    "##+#++#+##",
    "##+#++#+##",
    "##+####+##",
    "##########",
    "..........",
  ],
  crown_laurel: [
    "..........",
    "#...##...#",
    "##.####.##",
    "###****###",
    "##++++++##",
    "##########",
    ".########.",
    "..#....#..",
    "...####...",
    "..........",
  ],
  hourglass: [
    "##########",
    ".##****##.",
    "..##++##..",
    "...####...",
    "....##....",
    "...####...",
    "..##++##..",
    ".##****##.",
    "##########",
    "..........",
  ],
  lantern: [
    "...####...",
    "....##....",
    "..######..",
    ".##****##.",
    ".##*++*##.",
    ".##*++*##.",
    ".##****##.",
    "..######..",
    "...####...",
    "..........",
  ],
  snowflake: [
    "....##....",
    ".#..##..#.",
    "..#.++.#..",
    "...####...",
    "####**####",
    "...####...",
    "..#.++.#..",
    ".#..##..#.",
    "....##....",
    "..........",
  ],
  leaf: [
    "......###.",
    "....#####.",
    "...###**#.",
    "..###*++#.",
    ".###++##..",
    ".##++##...",
    ".#++##....",
    ".#.##.....",
    "#.........",
    "..........",
  ],
  sunburst: [
    "....##....",
    ".#..##..#.",
    "..######..",
    ".##****##.",
    "###*++*###",
    ".##****##.",
    "..######..",
    ".#..##..#.",
    "....##....",
    "..........",
  ],
  bug_shield: [
    "..######..",
    ".########.",
    "##**++**##",
    "##+#++#+##",
    "##+####+##",
    ".##++++##.",
    "..##++##..",
    "...####...",
    "....##....",
    "..........",
  ],
  heart_pixel: [
    "..........",
    ".###..###.",
    "#####*####",
    "####**####",
    "###++++###",
    ".##++++##.",
    "..##++##..",
    "...####...",
    "....##....",
    "..........",
  ],
  megaphone: [
    ".......##.",
    ".....####.",
    "...######.",
    ".####**##.",
    "#####++##.",
    ".####**##.",
    "...##..##.",
    "..##......",
    "..##......",
    "..........",
  ],
  poll_bars: [
    "..........",
    ".......##.",
    "....##.##.",
    "....##.##.",
    ".##.##.##.",
    ".##.##.##.",
    ".##.##.##.",
    ".##.##.##.",
    "##########",
    "..........",
  ],
  key_scroll: [
    "..####....",
    ".##**##...",
    "##+##.##..",
    ".##**##...",
    "..####....",
    "....##....",
    "....####..",
    "....##....",
    "....###...",
    "..........",
  ],
  ribbon_pin: [
    "..######..",
    ".##****##.",
    "##*++++*##",
    "##*++++*##",
    ".##****##.",
    "..######..",
    "..##..##..",
    ".###..###.",
    ".##....##.",
    "..........",
  ],
  hashtag: [
    "..##..##..",
    "..##..##..",
    "##########",
    "..##..##..",
    "..##..##..",
    "##########",
    "..##..##..",
    "..##..##..",
    "..........",
    "..........",
  ],
};

const RARITY_FRAME_COLORS: Readonly<
  Record<
    ProgressionArtworkSpec["rarityOrTier"],
    { border: string; bevelLight: string; bevelDark: string; bg: string }
  >
> = {
  common: { border: "#52606D", bevelLight: "#D9E2EC", bevelDark: "#3E4C59", bg: "#F8FAFC" },
  uncommon: { border: "#2F855A", bevelLight: "#C6F6D5", bevelDark: "#22543D", bg: "#F0FFF4" },
  rare: { border: "#2B6CB0", bevelLight: "#BEE3F8", bevelDark: "#1A365D", bg: "#EBF8FF" },
  epic: { border: "#6B46C1", bevelLight: "#E9D8FD", bevelDark: "#44337A", bg: "#FAF5FF" },
  legendary: { border: "#B7791F", bevelLight: "#FEFCBF", bevelDark: "#744210", bg: "#FFFFF0" },
  special_historical: {
    border: "#9B2C2C",
    bevelLight: "#FED7D7",
    bevelDark: "#63171B",
    bg: "#FFF5F5",
  },
  rank: { border: "#1F4E78", bevelLight: "#D6E4F0", bevelDark: "#102A43", bg: "#F4F7FA" },
};

/**
 * Renders a deterministic, original 64x64 lossless PNG pixel-art medal (16x16 logical grid scaled 4x)
 * with zero external assets and zero executable SVG.
 */
export function renderPixelArtworkPng(spec: ProgressionArtworkSpec): RenderedArtworkBinary {
  const grid = 16;
  const scale = 4;
  const width = grid * scale;
  const height = grid * scale;
  const rgba = new Uint8Array(width * height * 4);

  const frame = RARITY_FRAME_COLORS[spec.rarityOrTier];
  const borderRgb = parseHexRgb(frame.border);
  const lightRgb = parseHexRgb(frame.bevelLight);
  const darkRgb = parseHexRgb(frame.bevelDark);
  const bgRgb = parseHexRgb(frame.bg);
  const accentRgb = parseHexRgb(spec.accentHex);
  const secondaryRgb = parseHexRgb(spec.secondaryHex);
  const highlightRgb: [number, number, number] = [255, 255, 255];

  const motifRows = MOTIF_TEMPLATES[spec.motif] ?? MOTIF_TEMPLATES.star_medal!;

  // Deterministic corner accent pips based on seedVariant so each achievement is uniquely recognizable
  const variantCorner = spec.seedVariant % 4;

  function setLogicalPixel(lx: number, ly: number, rgb: [number, number, number]) {
    for (let dy = 0; dy < scale; dy += 1) {
      for (let dx = 0; dx < scale; dx += 1) {
        const px = lx * scale + dx;
        const py = ly * scale + dy;
        const off = (py * width + px) * 4;
        rgba[off] = rgb[0];
        rgba[off + 1] = rgb[1];
        rgba[off + 2] = rgb[2];
        rgba[off + 3] = 255;
      }
    }
  }

  for (let y = 0; y < grid; y += 1) {
    for (let x = 0; x < grid; x += 1) {
      if (x === 0 || y === 0 || x === grid - 1 || y === grid - 1) {
        setLogicalPixel(x, y, borderRgb);
      } else if (x === 1 || y === 1) {
        setLogicalPixel(x, y, lightRgb);
      } else if (x === grid - 2 || y === grid - 2) {
        setLogicalPixel(x, y, darkRgb);
      } else if (x === 2 || y === 2 || x === grid - 3 || y === grid - 3) {
        // Subtle inner frame with unique variant corner markers
        const isCorner =
          (x === 2 && y === 2) ||
          (x === grid - 3 && y === 2) ||
          (x === 2 && y === grid - 3) ||
          (x === grid - 3 && y === grid - 3);
        if (isCorner && (variantCorner === 1 || variantCorner === 3)) {
          setLogicalPixel(x, y, secondaryRgb);
        } else if (isCorner && variantCorner === 2) {
          setLogicalPixel(x, y, accentRgb);
        } else {
          setLogicalPixel(x, y, bgRgb);
        }
      } else {
        const mx = x - 3;
        const my = y - 3;
        const ch = motifRows[my]?.[mx] ?? ".";
        if (ch === "#") {
          setLogicalPixel(x, y, accentRgb);
        } else if (ch === "+") {
          setLogicalPixel(x, y, secondaryRgb);
        } else if (ch === "*") {
          setLogicalPixel(x, y, highlightRgb);
        } else {
          setLogicalPixel(x, y, bgRgb);
        }
      }
    }
  }

  const png = encodeRgbaPng(width, height, rgba);
  const sha256 = createHash("sha256").update(png).digest("hex");
  return {
    slug: spec.slug,
    png,
    sha256,
    width,
    height,
    mimeType: "image/png",
  };
}
