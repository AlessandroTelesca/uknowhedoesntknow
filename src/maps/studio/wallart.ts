import * as THREE from 'three';
import { mulberry32, type Rand } from '../../core/rng';
import { canvasTex } from '../../scene/textures';
import { WALL } from './config';
import type { Glitch } from './events';

// The video wall's pictures, all abstract and drawn at run time: a programme per theme on one
// canvas covering the whole wall (the live panels show windows of it), plus fixed pictures for the
// panels that are dead or frozen and a blue search screen for after a fuse trip.

/** Width of the wall in metres, gaps included: the canvas covers exactly this. */
export const WALL_W = WALL.panels * WALL.panelW + (WALL.panels - 1) * WALL.gap;

/** Texture scroll in canvas widths per second, per theme: streams drift, the numeral and the board stay. */
export const THEME_SCROLL = [0.01, 0.035, 0.008, 0, 0] as const;

/** Horizontal window (u0, u1) of panel `i` in the wall canvas. */
export const panelWindow = (i: number): [number, number] => [(i * (WALL.panelW + WALL.gap)) / WALL_W, (i * (WALL.panelW + WALL.gap) + WALL.panelW) / WALL_W];

/** Stuck pixel columns: x in canvas pixels, colour, start/end of the lit stretch (fractions of the height). Two sit in live panels. */
const STUCK: [number, string, number, number][] = [
  [0.14, '#ff00ff', 0, 1],
  [0.62, '#00ff40', 0.2, 1],
  [0.86, '#ff00ff', 0, 0.55],
];

/** Draws `fn` three times, shifted by one canvas width each way, so scrolling loops without a seam. */
function wrapped(w: number, fn: (dx: number) => void): void {
  for (const dx of [-w, 0, w]) fn(dx);
}

/** A faceted diamond: two triangles with different shades, like a cut stone. */
function diamond(x: CanvasRenderingContext2D, cx: number, cy: number, rw: number, rh: number, rot: number, light: string, dark: string): void {
  x.save();
  x.translate(cx, cy);
  x.rotate(rot);
  x.fillStyle = light;
  x.beginPath();
  x.moveTo(0, -rh);
  x.lineTo(rw, 0);
  x.lineTo(0, rh);
  x.fill();
  x.fillStyle = dark;
  x.beginPath();
  x.moveTo(0, -rh);
  x.lineTo(-rw, 0);
  x.lineTo(0, rh);
  x.fill();
  x.restore();
}

function themeBlue(x: CanvasRenderingContext2D, w: number, h: number, r: Rand): void {
  const bg = x.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0d2a9a');
  bg.addColorStop(1, '#071452');
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  // Short tube rings.
  x.lineWidth = 7;
  for (let k = 0; k < 26; k++) {
    const cx = r() * w;
    const cy = r() * h;
    const rad = 18 + r() * 46;
    wrapped(w, (dx) => {
      x.strokeStyle = `rgba(${60 + r() * 60},${120 + r() * 80},255,${0.35 + r() * 0.4})`;
      x.beginPath();
      x.ellipse(cx + dx, cy, rad, rad * 0.45, 0.4, 0, Math.PI * 2);
      x.stroke();
    });
  }
  // Random cut diamonds and triangles in blues, no grid.
  for (let k = 0; k < 110; k++) {
    const cx = r() * w;
    const cy = r() * h;
    const s = 14 + r() * 46;
    const lightness = Math.round(70 + r() * 110);
    wrapped(w, (dx) => diamond(x, cx + dx, cy, s * 0.7, s, r() * Math.PI, `rgb(${Math.round(20 + lightness * 0.3)},${Math.round(60 + lightness * 0.5)},255)`, `rgb(13,${Math.round(30 + lightness * 0.2)},${Math.round(120 + lightness * 0.3)})`));
  }
  x.fillStyle = '#7fb3ff';
  for (let k = 0; k < 90; k++) x.fillRect(r() * w, r() * h, 3, 3);
}

function themeStreams(x: CanvasRenderingContext2D, w: number, h: number, r: Rand): void {
  x.fillStyle = '#06123f';
  x.fillRect(0, 0, w, h);
  for (let k = 0; k < 34; k++) {
    // A whole number of periods across the canvas keeps it seamless.
    const cycles = 1 + Math.floor(r() * 3);
    const amp = 20 + r() * 110;
    const base = r() * h;
    const ph = r() * Math.PI * 2;
    x.strokeStyle = `rgba(63,208,255,${0.25 + r() * 0.6})`;
    x.lineWidth = 1 + r() * 2.2;
    x.beginPath();
    for (let px = 0; px <= w; px += 6) {
      const y = base + Math.sin((px / w) * Math.PI * 2 * cycles + ph) * amp + Math.sin((px / w) * Math.PI * 2 * (cycles + 2) + ph * 2) * amp * 0.2;
      if (px === 0) x.moveTo(px, y);
      else x.lineTo(px, y);
    }
    x.stroke();
  }
  for (let k = 0; k < 160; k++) {
    x.fillStyle = `rgba(200,240,255,${0.3 + r() * 0.7})`;
    const s = 1 + r() * 3.5;
    x.fillRect(r() * w, r() * h, s, s);
  }
}

function themeFacets(x: CanvasRenderingContext2D, w: number, h: number, r: Rand): void {
  const bg = x.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#b0101c');
  bg.addColorStop(1, '#ff3b2a');
  x.fillStyle = bg;
  x.fillRect(0, 0, w, h);
  for (let k = 0; k < 90; k++) {
    const cx = r() * w;
    const cy = r() * h;
    const s = 12 + r() * 50;
    x.fillStyle = `rgba(${200 + r() * 55},${60 + r() * 90},20,${0.2 + r() * 0.35})`;
    wrapped(w, (dx) => {
      x.save();
      x.translate(cx + dx, cy);
      x.rotate(r() * Math.PI);
      x.fillRect(-s / 2, -s / 2, s, s * (0.5 + r() * 0.5));
      x.restore();
    });
  }
  for (let k = 0; k < 40; k++) {
    const cx = r() * w;
    const cy = r() * h;
    wrapped(w, (dx) => diamond(x, cx + dx, cy, 10 + r() * 20, 16 + r() * 30, r() * Math.PI, '#ff8a1a', 'rgba(255,138,26,.55)'));
  }
}

function themeRings(x: CanvasRenderingContext2D, w: number, h: number, count: number): void {
  x.fillStyle = '#143fc0';
  x.fillRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h / 2;
  for (let rad = 280; rad > 60; rad -= 22) {
    x.strokeStyle = `rgba(63,208,255,${0.25 + 0.5 * (1 - rad / 300)})`;
    x.lineWidth = rad % 66 < 22 ? 6 : 2.5;
    x.beginPath();
    x.arc(cx, cy, rad, 0, Math.PI * 2);
    x.stroke();
  }
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = 'bold 330px "Arial Narrow", Impact, "Helvetica Neue", sans-serif';
  x.shadowColor = 'rgba(0,10,60,.7)';
  x.shadowBlur = 18;
  x.fillText(String(count), cx, cy + 14);
  x.shadowBlur = 0;
}

const TILES = ['GESCHICHTE', 'SPORT', 'MUSIK', 'NATUR', 'KINO', 'ÜBERRASCHUNG'];

function themeBoard(x: CanvasRenderingContext2D, w: number, h: number): void {
  x.fillStyle = '#0b1f7a';
  x.fillRect(0, 0, w, h);
  const cols = 3;
  const tw = 360;
  const th = 190;
  const gx = 28;
  const ox = (w - (cols * tw + (cols - 1) * gx)) / 2;
  TILES.forEach((label, i) => {
    const px = ox + (i % cols) * (tw + gx);
    const py = 96 + Math.floor(i / cols) * (th + 30);
    const special = i === TILES.length - 1;
    x.fillStyle = special ? '#c8102e' : '#1a3fbf';
    x.fillRect(px, py, tw, th);
    x.strokeStyle = '#fff';
    x.lineWidth = 5;
    x.strokeRect(px + 3, py + 3, tw - 6, th - 6);
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `bold ${special ? 40 : 52}px "Arial Narrow", Impact, sans-serif`;
    x.fillText(label, px + tw / 2, py + th / 2);
  });
  x.fillStyle = '#3fd0ff';
  x.font = 'bold 40px "Arial Narrow", Impact, sans-serif';
  x.fillText('TRIELL', w / 2, 52);
}

/**
 * The wall's programme on one canvas covering all panels. `draw` repaints only when the programme,
 * the countdown numeral or the glitch state changed.
 */
export class WallCanvas {
  readonly texture: THREE.CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private shown = '';

  constructor() {
    const c = document.createElement('canvas');
    c.width = WALL.texW;
    c.height = WALL.texH;
    this.ctx = c.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.wrapS = THREE.RepeatWrapping;
  }

  draw(theme: number, count: number, glitch: Glitch | null): void {
    const key = `${theme}|${theme === 3 ? count : 0}|${glitch ? glitch.id : -1}`;
    if (key === this.shown) return;
    this.shown = key;
    const x = this.ctx;
    const { width: w, height: h } = x.canvas;
    const r = mulberry32(0x57a110 + theme * 977);
    x.save();
    x.shadowBlur = 0;
    if (theme === 0) themeBlue(x, w, h, r);
    else if (theme === 1) themeStreams(x, w, h, r);
    else if (theme === 2) themeFacets(x, w, h, r);
    else if (theme === 3) themeRings(x, w, h, count);
    else themeBoard(x, w, h);
    // LED cells: a fine dark grid.
    x.fillStyle = 'rgba(0,0,0,.2)';
    for (let i = 0; i < w; i += 6) x.fillRect(i, 0, 1, h);
    for (let j = 0; j < h; j += 6) x.fillRect(0, j, w, 1);
    // Stuck pixel columns.
    for (const [fx, col, a, b] of STUCK) {
      x.fillStyle = col;
      x.fillRect(Math.floor(fx * w / 6) * 6 + 2, a * h, 2, (b - a) * h);
    }
    if (glitch) {
      // A band shifted sideways with a colour fringe.
      const by = Math.floor(glitch.y * h);
      const bh = Math.floor(glitch.h * h);
      const sh = Math.floor(glitch.shift * w);
      x.drawImage(x.canvas, 0, by, w, bh, sh, by, w, bh);
      x.fillStyle = 'rgba(255,0,60,.25)';
      x.fillRect(0, by, w, 3);
      x.fillStyle = 'rgba(0,240,255,.25)';
      x.fillRect(0, by + bh - 3, w, 3);
    }
    x.restore();
    this.texture.needsUpdate = true;
  }
}

/** The dead panel: black glass with about one percent of stuck pixels. */
export function deadTex(): THREE.CanvasTexture {
  const rand = mulberry32(0x57de4d);
  return canvasTex(256, 512, (x, w, h) => {
    x.fillStyle = '#020204';
    x.fillRect(0, 0, w, h);
    for (let k = 0; k < (w * h) / 100; k++) {
      const v = rand();
      x.fillStyle = v < 0.34 ? '#b01828' : v < 0.67 ? '#18b048' : '#a0a0c0';
      x.fillRect(Math.floor(rand() * w), Math.floor(rand() * h), 1, 1);
    }
  });
}

/** The frozen panel: colour bars and a "no signal" box. */
export function testPatternTex(): THREE.CanvasTexture {
  return canvasTex(256, 512, (x, w, h) => {
    const bars = ['#c8c8c8', '#c8c800', '#00c8c8', '#00c800', '#c800c8', '#c80000', '#0000c8'];
    const bw = w / bars.length;
    bars.forEach((c, i) => {
      x.fillStyle = c;
      x.fillRect(i * bw, 0, bw + 1, h * 0.68);
      x.fillStyle = bars[bars.length - 1 - i];
      x.fillRect(i * bw, h * 0.68, bw + 1, h * 0.1);
    });
    const low = ['#001a50', '#ffffff', '#32006e', '#101010', '#202020'];
    low.forEach((c, i) => {
      x.fillStyle = c;
      x.fillRect((i * w) / low.length, h * 0.78, w / low.length + 1, h * 0.22);
    });
    x.fillStyle = 'rgba(0,0,0,.85)';
    x.fillRect(16, h * 0.4, w - 32, 64);
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = 'bold 36px Arial, sans-serif';
    x.fillText('KEIN SIGNAL', w / 2, h * 0.4 + 34);
  });
}

/** The blue search screen the live panels show after a fuse trip (one copy per live panel, in its window). */
export function searchTex(livePanels: readonly number[]): THREE.CanvasTexture {
  const t = canvasTex(WALL.texW, WALL.texH, (x, w, h) => {
    x.fillStyle = '#0a3aa8';
    x.fillRect(0, 0, w, h);
    for (const i of livePanels) {
      const [u0, u1] = panelWindow(i);
      const cx = ((u0 + u1) / 2) * w;
      x.fillStyle = '#fff';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.font = 'bold 40px Arial, sans-serif';
      x.fillText('SIGNAL', cx, h * 0.4);
      x.fillText('WIRD', cx, h * 0.4 + 46);
      x.fillText('GESUCHT', cx, h * 0.4 + 92);
      x.fillStyle = 'rgba(255,255,255,.5)';
      for (let k = 0; k < 3; k++) x.fillRect(cx - 36 + k * 28, h * 0.4 + 130, 18, 8);
    }
  });
  t.wrapS = THREE.ClampToEdgeWrapping;
  return t;
}
