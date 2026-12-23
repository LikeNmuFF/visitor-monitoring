// Generate a self-contained animated GIF that GitHub can display in README.md.
import { mkdirSync, writeFileSync } from "node:fs";

const W = 400;
const H = 180;
const colors = [
  [10, 15, 29], [16, 24, 43], [25, 35, 57], [38, 51, 76],
  [91, 108, 137], [196, 210, 231], [238, 245, 255], [48, 210, 178],
  [39, 141, 240], [114, 97, 246], [244, 177, 91], [60, 78, 108],
  [33, 54, 73], [23, 86, 86], [60, 130, 191], [18, 43, 60],
];
const glyphs = {
  " ": [0, 0, 0, 0, 0, 0, 0],
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 14], H: [17, 17, 17, 31, 17, 17, 17],
  I: [31, 4, 4, 4, 4, 4, 31], J: [7, 2, 2, 2, 18, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  "0": [14, 17, 19, 21, 25, 17, 14], "1": [4, 12, 4, 4, 4, 4, 14],
  "2": [14, 17, 1, 2, 4, 8, 31], "3": [30, 1, 1, 14, 1, 1, 30],
  "4": [2, 6, 10, 18, 31, 2, 2], "5": [31, 16, 30, 1, 1, 17, 14],
  "6": [6, 8, 16, 30, 17, 17, 14], "7": [31, 1, 2, 4, 8, 8, 8],
  "8": [14, 17, 17, 14, 17, 17, 14], "9": [14, 17, 17, 15, 1, 2, 12],
  "/": [1, 2, 2, 4, 8, 8, 16], ".": [0, 0, 0, 0, 0, 12, 12],
};

function frame(t) {
  const pixels = new Uint8Array(W * H).fill(0);
  const rect = (x, y, w, h, color) => {
    for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy++)
      pixels.fill(color, yy * W + Math.max(0, x), yy * W + Math.min(W, x + w));
  };
  const label = (value, x, y, color = 5, scale = 1) => {
    for (const ch of value.toUpperCase()) {
      const rows = glyphs[ch] ?? glyphs[" "];
      for (let yy = 0; yy < 7; yy++)
        for (let xx = 0; xx < 5; xx++)
          if (rows[yy] & (1 << (4 - xx))) rect(x + xx * scale, y + yy * scale, scale, scale, color);
      x += 6 * scale;
    }
  };
  const line = (x0, y0, x1, y1, color) => {
    let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    let sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, error = dx + dy;
    for (;;) {
      rect(x0, y0, 2, 2, color);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * error;
      if (e2 >= dy) { error += dy; x0 += sx; }
      if (e2 <= dx) { error += dx; y0 += sy; }
    }
  };

  // Quiet outer frame, dashboard window, and navigation rail.
  rect(8, 10, 384, 160, 2); rect(10, 12, 380, 156, 1);
  rect(10, 12, 380, 22, 2); rect(10, 34, 82, 134, 0);
  rect(21, 22, 6, 6, 7); rect(34, 22, 6, 6, 8); rect(47, 22, 6, 6, 9);
  label("VISITOR TRACKER", 111, 21, 6);
  rect(21, 47, 57, 3, 3); rect(21, 58, 48, 3, 3);
  rect(16, 75, 70, 20, 12); rect(21, 82, 8, 6, 7); rect(36, 82, 40, 3, 5);
  rect(21, 108, 53, 3, 3); rect(21, 121, 42, 3, 3); rect(21, 147, 56, 3, 3);

  label("LIVE OVERVIEW", 108, 45, 5);
  rect(315, 43, 60, 17, 12); rect(324, 49, 5, 5, t % 4 < 3 ? 7 : 13);
  label("ONLINE", 335, 49, 7);
  rect(108, 68, 80, 49, 2); rect(197, 68, 80, 49, 2); rect(286, 68, 89, 49, 2);
  label("ACTIVE", 117, 76, 4); label("TODAY", 206, 76, 4); label("UNIQUE", 295, 76, 4);
  label(String(24 + Math.floor(t / 3) % 5), 117, 92, 7, 2);
  label(String(128 + t * 3), 206, 92, 6, 2);
  label(String(86 + Math.floor(t / 2)), 295, 92, 6, 2);
  rect(108, 125, 267, 32, 2);
  for (let i = 0; i < 18; i++) {
    const height = 5 + ((i * 7 + Math.floor(t / 2) * 3) % 19);
    rect(116 + i * 14, 151 - height, 8, height, i === (t + 12) % 18 ? 7 : 8);
  }
  for (let i = 0; i < 5; i++) {
    const x = 126 + i * 54;
    line(x, 139 - ((i * 7 + t) % 10), x + 54, 139 - (((i + 1) * 7 + t) % 10), 7);
  }
  return pixels;
}

// GIF89a with a fixed 16-color palette. Clear before each pixel keeps the
// LZW stream simple and deterministic; the banner stays small enough for GitHub.
function imageData(pixels) {
  const bytes = [];
  let buffer = 0, bits = 0;
  const code = (value) => {
    buffer |= value << bits;
    bits += 5;
    while (bits >= 8) { bytes.push(buffer & 255); buffer >>>= 8; bits -= 8; }
  };
  for (const pixel of pixels) { code(16); code(pixel); }
  code(17);
  if (bits) bytes.push(buffer & 255);
  const blocks = [];
  for (let i = 0; i < bytes.length; i += 255) blocks.push(bytes.length - i > 255 ? 255 : bytes.length - i, ...bytes.slice(i, i + 255));
  return Buffer.from([4, ...blocks, 0]);
}

const header = Buffer.from("GIF89a", "ascii");
const screen = Buffer.from([W & 255, W >> 8, H & 255, H >> 8, 0xf3, 0, 0]);
const palette = Buffer.from(colors.flat());
const loop = Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from("NETSCAPE2.0"), 3, 1, 0, 0, 0]);
const chunks = [header, screen, palette, loop];
for (let t = 0; t < 12; t++) {
  chunks.push(Buffer.from([0x21, 0xf9, 4, 0, 12, 0, 0, 0]));
  chunks.push(Buffer.from([0x2c, 0, 0, 0, 0, W & 255, W >> 8, H & 255, H >> 8, 0]));
  chunks.push(imageData(frame(t)));
}
chunks.push(Buffer.from([0x3b]));
mkdirSync("assets", { recursive: true });
writeFileSync("assets/readme-dashboard.gif", Buffer.concat(chunks));
