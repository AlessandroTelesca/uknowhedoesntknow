import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import { canvasTex } from '../../scene/textures';
import { STAGE } from './config';
import { seatLocal } from './layout';
import type { Spot } from '../types';

// Studio textures, all drawn at runtime with fixed seeds: the set looks the same in every room.

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

// --- The stage floor ---------------------------------------------------------------------------

/** World size the stage canvas covers (a square around the lectern) and its resolution. */
export const STAGE_SPAN = STAGE.r * 2;
const STAGE_PX = 1024;
/** Stage canvas pixel of a world point. */
const sp = (x: number, z: number): [number, number] => [((x + STAGE.r) / STAGE_SPAN) * STAGE_PX, ((z + STAGE.r) / STAGE_SPAN) * STAGE_PX];

/** UV of a world point on the stage canvas (the canvas has y down, the texture v up). */
export const stageUV = (x: number, z: number): [number, number] => [(x + STAGE.r) / STAGE_SPAN, 1 - (z + STAGE.r) / STAGE_SPAN];

/** Faded tape colours of the spike marks. */
const TAPES = ['#d8c23a', '#46b04a', '#e0802a', '#d9609a', '#e8e8e8', '#4a78d8', '#c84a3a', '#a07ae0'];

/**
 * The scratched glossy stage: hundreds of faint scuff arcs, dull camera-wheel ruts, dried tape,
 * faded spike marks at each podium and older ones elsewhere. Colour and roughness are painted in
 * one pass, so what is scuffed is also duller. The LED lines are geometry (they animate).
 */
export function stageTex(seats: readonly Spot[], podiumZ: number): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const S = STAGE_PX;
  const draw = (x: CanvasRenderingContext2D, rough: boolean) => {
    // Re-seeded per canvas: both passes lay the same marks.
    const r = mulberry32(0x57a6e1);
    x.fillStyle = rough ? 'rgb(80,80,80)' : '#07080c';
    x.fillRect(0, 0, S, S);
    // Fine grain.
    for (let k = 0; k < 5000; k++) {
      const v = r();
      x.fillStyle = rough ? (v < 0.5 ? 'rgba(10,10,10,.05)' : 'rgba(130,130,130,.05)') : `rgba(255,255,255,${0.012 + v * 0.02})`;
      x.fillRect(r() * S, r() * S, 1 + r() * 3, 1);
    }
    x.lineCap = 'round';
    // Scuff arcs.
    for (let k = 0; k < 900; k++) {
      const a = r() * Math.PI * 2;
      x.strokeStyle = rough ? `rgba(${90 + r() * 70},${90 + r() * 70},${90 + r() * 70},.5)` : `rgba(190,200,230,${0.05 + r() * 0.09})`;
      x.lineWidth = 0.6 + r() * 1.1;
      x.beginPath();
      x.arc(r() * S, r() * S, 6 + r() * 60, a, a + 0.4 + r() * 1.4);
      x.stroke();
    }
    // Camera-wheel ruts: long dull curved tracks from the wings to the middle.
    for (const [x0, y0, cx, cy, x1, y1] of [
      [0.08, 0.66, 0.3, 0.32, 0.62, 0.28],
      [0.1, 0.7, 0.34, 0.37, 0.66, 0.32],
      [0.92, 0.6, 0.7, 0.44, 0.4, 0.52],
      [0.9, 0.64, 0.72, 0.5, 0.43, 0.57],
    ]) {
      x.strokeStyle = rough ? 'rgba(190,190,190,.55)' : 'rgba(60,64,78,.4)';
      x.lineWidth = 3;
      x.beginPath();
      x.moveTo(x0 * S, y0 * S);
      x.quadraticCurveTo(cx * S, cy * S, x1 * S, y1 * S);
      x.stroke();
    }
    // Dried tape: grey translucent rectangles.
    for (let k = 0; k < 16; k++) {
      x.save();
      x.translate(r() * S, r() * S);
      x.rotate(r() * Math.PI);
      x.fillStyle = rough ? 'rgba(200,200,200,.8)' : 'rgba(150,152,160,.22)';
      x.fillRect(-4, -1.5, 8 + r() * 14, 3);
      x.restore();
    }
    // Spike marks: older ones in other colours and half gone, then the current ones at each podium.
    const mark = (px: number, py: number, rot: number, col: string, alpha: number, len: number) => {
      x.save();
      x.translate(px, py);
      x.rotate(rot);
      x.globalAlpha = rough ? 0.9 : alpha;
      x.fillStyle = rough ? 'rgb(170,170,170)' : col;
      x.fillRect(-len, -1.8, len * 2, 3.6);
      x.rotate(Math.PI / 2 + (r() - 0.5) * 0.3);
      x.fillRect(-len, -1.8, len * 2, 3.6);
      x.restore();
    };
    for (let k = 0; k < 14; k++) {
      const a = r() * Math.PI * 2;
      const d = 2 + r() * 5.6;
      const [px, py] = sp(Math.sin(a) * d, -Math.cos(a) * d);
      mark(px, py, r() * 3, TAPES[k % TAPES.length], 0.22, 6 + r() * 3);
    }
    seats.forEach((s, i) => {
      const p = seatLocal(s, 0, podiumZ);
      const [px, py] = sp(p.x, p.z);
      mark(px, py, -s.yaw + Math.PI / 4, TAPES[i % TAPES.length], 0.75, 20);
    });
    x.globalAlpha = 1;
    // A worn rim where people step on and off.
    x.strokeStyle = rough ? 'rgba(150,150,150,.6)' : 'rgba(90,96,112,.35)';
    x.lineWidth = 5;
    x.beginPath();
    x.arc(S / 2, S / 2, (STAGE.r - 0.12) * (S / STAGE_SPAN), 0, Math.PI * 2);
    x.stroke();
  };
  const make = (rough: boolean) => {
    const t = canvasTex(S, S, (x) => draw(x, rough));
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    if (rough) t.colorSpace = THREE.NoColorSpace;
    return t;
  };
  return { map: make(false), rough: make(true) };
}

/** Grey-black painted concrete around the stage: speckle, a few hairline cracks. Tiles every 3 m. */
export function concreteTex(): THREE.CanvasTexture {
  const rand = mulberry32(0x57c0c3);
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#2b2d34';
    x.fillRect(0, 0, w, h);
    for (let k = 0; k < 1800; k++) {
      x.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.12)';
      x.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 2);
    }
    x.strokeStyle = 'rgba(0,0,0,.35)';
    x.lineWidth = 1;
    for (let k = 0; k < 3; k++) {
      x.beginPath();
      let px = rand() * w;
      let py = rand() * h;
      x.moveTo(px, py);
      for (let j = 0; j < 6; j++) x.lineTo((px += (rand() - 0.5) * 50), (py += (rand() - 0.2) * 30));
      x.stroke();
    }
    // Scrubbed lighter patches and the seam of the slab.
    for (let k = 0; k < 6; k++) {
      x.fillStyle = 'rgba(120,125,140,.05)';
      x.beginPath();
      x.ellipse(rand() * w, rand() * h, 20 + rand() * 40, 8 + rand() * 16, rand() * 3, 0, Math.PI * 2);
      x.fill();
    }
    x.fillStyle = 'rgba(0,0,0,.5)';
    x.fillRect(0, 0, 2, h);
    x.fillRect(0, 0, w, 2);
  });
}

/** Black pleated drape: vertical folds, repeats sideways. */
export function drapeTex(): THREE.CanvasTexture {
  const rand = mulberry32(0x57d4a9);
  return canvasTex(256, 128, (x, w, h) => {
    x.fillStyle = '#0c0c12';
    x.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 8) {
      const g = x.createLinearGradient(i, 0, i + 8, 0);
      g.addColorStop(0, 'rgba(255,255,255,0.0)');
      g.addColorStop(0.35, `rgba(120,130,170,${0.1 + rand() * 0.06})`);
      g.addColorStop(1, 'rgba(0,0,0,0.5)');
      x.fillStyle = g;
      x.fillRect(i, 0, 8, h);
    }
  });
}

/** A brown water stain with a darker tide line, on a transparent ground (a decal on the drape). */
export function stainTex(): THREE.CanvasTexture {
  const rand = mulberry32(0x57b377);
  return canvasTex(128, 256, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    // Runs downwards from the top, widening to a blotch.
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(110,70,30,0.0)');
    g.addColorStop(0.1, 'rgba(170,110,50,0.8)');
    g.addColorStop(0.8, 'rgba(140,90,40,0.65)');
    g.addColorStop(1, 'rgba(70,40,20,0)');
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(w * 0.35, 0);
    x.bezierCurveTo(w * 0.1, h * 0.4, w * 0.0, h * 0.7, w * 0.3, h * 0.95);
    x.bezierCurveTo(w * 0.55, h * 1.02, w * 0.9, h * 0.9, w * 0.85, h * 0.6);
    x.bezierCurveTo(w * 0.8, h * 0.3, w * 0.7, h * 0.1, w * 0.62, 0);
    x.fill();
    x.strokeStyle = 'rgba(60,35,15,0.5)';
    x.lineWidth = 2;
    x.stroke();
    for (let k = 0; k < 40; k++) {
      x.fillStyle = `rgba(60,35,15,${0.05 + rand() * 0.1})`;
      x.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 4 + rand() * 20);
    }
  });
}

/** The LED disc under the lectern: concentric rings and rays; the mesh rotates it slowly. */
export function discTex(): THREE.CanvasTexture {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#04122e';
    x.fillRect(0, 0, w, h);
    x.translate(w / 2, h / 2);
    for (let r = 124; r > 10; r -= 18) {
      x.strokeStyle = r % 36 === 4 ? 'rgba(255,255,255,.9)' : 'rgba(63,208,255,.8)';
      x.lineWidth = r % 36 === 4 ? 3 : 5;
      x.beginPath();
      x.arc(0, 0, r, 0, Math.PI * 2);
      x.stroke();
    }
    x.strokeStyle = 'rgba(63,208,255,.55)';
    x.lineWidth = 3;
    for (let k = 0; k < 12; k++) {
      x.rotate(Math.PI / 6);
      x.beginPath();
      x.moveTo(20, 0);
      x.lineTo(124, 0);
      x.stroke();
    }
    // A bright wedge, so the rotation reads.
    x.fillStyle = 'rgba(255,255,255,.55)';
    x.beginPath();
    x.moveTo(0, 0);
    x.arc(0, 0, 124, -0.25, 0.25);
    x.fill();
  });
}

// --- Podium screens ----------------------------------------------------------------------------

/** Front screens are 4 x 2 cells of 256 x 184, the back strips 4 x 2 cells of 256 x 52 beneath them. */
const FW = 256;
const FH = 184;
const BH = 52;
const ATLAS_W = 1024;
const ATLAS_H = 512;
const BACK_Y = 384;

/** UV rectangle (u0, v0, u1, v1) of seat `i`'s front screen or back strip in the atlas. */
export function podiumCell(i: number, side: 'front' | 'back'): [number, number, number, number] {
  const col = i % 4;
  const row = Math.floor(i / 4);
  const x = col * FW;
  const y = side === 'front' ? row * FH : BACK_Y + row * 56;
  const h = side === 'front' ? FH : BH;
  return [x / ATLAS_W, 1 - (y + h) / ATLAS_H, (x + FW) / ATLAS_W, 1 - y / ATLAS_H];
}

/** Which podium has which fault; the rest are fine. */
export const PODIUM_FAULTS = { flicker: 2, cracked: 4, segment: 1, tape: 6, dead: 3 } as const;

const SEG: Record<string, string> = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg' };

/** One 7-segment digit in box (x, y, w, h); `missing` leaves one segment dark. */
function sevenSeg(x: CanvasRenderingContext2D, ch: string, px: number, py: number, w: number, h: number, missing = ''): void {
  const t = w * 0.2;
  const rects: Record<string, [number, number, number, number]> = {
    a: [px + t, py, w - 2 * t, t],
    b: [px + w - t, py + t, t, h / 2 - t],
    c: [px + w - t, py + h / 2, t, h / 2 - t],
    d: [px + t, py + h - t, w - 2 * t, t],
    e: [px, py + h / 2, t, h / 2 - t],
    f: [px, py + t, t, h / 2 - t],
    g: [px + t, py + h / 2 - t / 2, w - 2 * t, t],
  };
  for (const s of SEG[ch] ?? '') {
    if (missing.includes(s)) continue;
    x.fillRect(...rects[s]);
  }
}

/** The atlas of every podium's front screen and back strip; faults are painted in, the flicker is a vertex colour at run time. */
export function podiumAtlas(): THREE.CanvasTexture {
  const rand = mulberry32(0x57b0d1);
  return canvasTex(ATLAS_W, ATLAS_H, (x) => {
    x.fillStyle = '#05060a';
    x.fillRect(0, 0, ATLAS_W, ATLAS_H);
    const F = PODIUM_FAULTS;
    for (let i = 0; i < 8; i++) {
      const ox = (i % 4) * FW;
      const oy = Math.floor(i / 4) * FH;
      const name = `KANDIDAT ${i + 1}`;
      x.save();
      x.translate(ox, oy);
      x.beginPath();
      x.rect(0, 0, FW, FH);
      x.clip();
      if (i === F.dead) {
        // Dead screen: black glass with a ghost of the layout, masking tape with a handwritten name over it.
        x.fillStyle = '#06070b';
        x.fillRect(0, 0, FW, FH);
        x.fillStyle = 'rgba(40,60,120,.12)';
        x.fillRect(0, 0, FW, 54);
        x.fillRect(0, 54, FW, FH - 54);
        x.save();
        x.translate(FW / 2, 30);
        x.rotate(-0.04);
        x.fillStyle = '#d9c9a0';
        x.fillRect(-100, -22, 200, 44);
        x.fillStyle = 'rgba(0,0,0,.08)';
        for (let k = -100; k < 100; k += 6) x.fillRect(k, -22, 2, 44);
        x.fillStyle = '#26211a';
        x.font = 'italic 34px "Brush Script MT", "Segoe Script", cursive';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText('Uschi', 0, 2);
        x.restore();
      } else {
        // Red name strip over the royal blue money field.
        x.fillStyle = '#d4202c';
        x.fillRect(0, 0, FW, 55);
        x.fillStyle = '#1a3fbf';
        x.fillRect(0, 55, FW, FH - 55);
        x.fillStyle = 'rgba(255,255,255,.1)';
        x.fillRect(0, 55, FW, 3);
        x.fillStyle = '#fff';
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.font = 'bold 36px "Arial Narrow", Impact, "Helvetica Neue", sans-serif';
        x.fillText(name, FW / 2, 29);
        x.font = 'bold 56px "Arial Narrow", Impact, sans-serif';
        if (i === F.segment) {
          // Seven-segment money with a segment missing: 10.000 € reads as 10.0O0.
          x.fillStyle = '#fff';
          const digits = '10000';
          let px = 20;
          for (const [k, ch] of [...digits].entries()) {
            sevenSeg(x, ch, px, 76, 30, 58, k === 2 ? 'be' : '');
            px += 38;
            if (k === 1) {
              x.fillRect(px - 4, 126, 6, 6);
              px += 8;
            }
          }
          x.font = 'bold 40px "Arial Narrow", Impact, sans-serif';
          x.fillText('€', 226, 110);
        } else x.fillText('10.000 €', FW / 2, 106);
        // Glass: a faint diagonal sheen and fingerprints.
        x.fillStyle = 'rgba(255,255,255,.05)';
        x.beginPath();
        x.moveTo(0, FH);
        x.lineTo(90, 0);
        x.lineTo(130, 0);
        x.lineTo(40, FH);
        x.fill();
        for (let k = 0; k < 6; k++) {
          x.fillStyle = 'rgba(255,255,255,.04)';
          x.beginPath();
          x.arc(rand() * FW, 60 + rand() * 110, 6 + rand() * 6, 0, Math.PI * 2);
          x.fill();
        }
        if (i === F.cracked) {
          // Radial cracks from an impact point and a ring of web.
          const cx = 168;
          const cy = 118;
          x.strokeStyle = 'rgba(0,0,0,.85)';
          x.lineWidth = 1.5;
          for (let k = 0; k < 9; k++) {
            const a = (k / 9) * Math.PI * 2 + rand() * 0.4;
            let px = cx;
            let py = cy;
            x.beginPath();
            x.moveTo(px, py);
            for (let j = 0; j < 5; j++) {
              px += Math.cos(a + (rand() - 0.5) * 0.5) * (14 + rand() * 24);
              py += Math.sin(a + (rand() - 0.5) * 0.5) * (14 + rand() * 24);
              x.lineTo(px, py);
            }
            x.stroke();
          }
          x.strokeStyle = 'rgba(0,0,0,.5)';
          x.lineWidth = 1;
          for (const r of [16, 30, 48]) {
            x.beginPath();
            x.arc(cx, cy, r, 0.2, 5.8);
            x.stroke();
          }
          x.fillStyle = 'rgba(0,0,0,.7)';
          x.beginPath();
          x.arc(cx, cy, 4, 0, Math.PI * 2);
          x.fill();
        }
        if (i === F.tape) {
          // Silver gaffer tape over the corner of the name strip, curling at one end.
          x.save();
          x.translate(FW - 44, 14);
          x.rotate(0.5);
          x.fillStyle = '#9a9ca2';
          x.fillRect(-52, -16, 104, 32);
          x.fillStyle = 'rgba(255,255,255,.18)';
          x.fillRect(-52, -16, 104, 8);
          x.fillStyle = 'rgba(0,0,0,.2)';
          x.fillRect(-52, 12, 104, 4);
          x.restore();
        }
      }
      x.restore();
      // Back strip: the name again, small.
      const bx = (i % 4) * FW;
      const by = BACK_Y + Math.floor(i / 4) * 56;
      x.fillStyle = i === F.dead ? '#d9c9a0' : '#d4202c';
      x.fillRect(bx, by, FW, BH);
      x.fillStyle = i === F.dead ? '#26211a' : '#fff';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.font = i === F.dead ? 'italic 32px "Brush Script MT", "Segoe Script", cursive' : 'bold 30px "Arial Narrow", Impact, sans-serif';
      x.fillText(i === F.dead ? 'Uschi' : name, bx + FW / 2, by + BH / 2 + 1);
    }
    // Stuck-on stickers and scratches across the whole atlas are left out: the faults above are the story.
  });
}

// --- Signs -------------------------------------------------------------------------------------

export interface SignStyle {
  text: string;
  font: string;
  bg: string;
  /** Letter colour when lit, and when dead. */
  on: [number, number, number];
  off: string;
  border?: string;
}

/**
 * A light box whose letters are lit one by one: a dying letter or the applause blink redraws it
 * (only when a brightness step changes, never per frame).
 */
export class LetterSign {
  readonly texture: THREE.CanvasTexture;
  readonly count: number;
  private ctx: CanvasRenderingContext2D;
  private shown = -1;
  private xs: number[] = [];

  constructor(
    private style: SignStyle,
    w = 512,
    h = 128,
  ) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    this.ctx = c.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const n = style.text.length;
    this.count = n;
    // Monospaced slots keep the layout independent of font metrics.
    const slot = (w - 40) / n;
    for (let i = 0; i < n; i++) this.xs.push(20 + slot * (i + 0.5));
    this.draw(null, 1);
  }

  /** Brightness of letter i (0..1; null = all lit) and of the box as a whole (`all`). */
  draw(k: readonly number[] | null, all: number): void {
    let key = Math.round(all * 4);
    for (let i = 0; i < this.count; i++) key = key * 5 + Math.round((k ? k[i] : 1) * 4);
    if (key === this.shown) return;
    this.shown = key;
    const x = this.ctx;
    const { width: w, height: h } = x.canvas;
    const S = this.style;
    x.fillStyle = S.bg;
    x.fillRect(0, 0, w, h);
    if (S.border) {
      x.strokeStyle = S.border;
      x.lineWidth = 8;
      x.strokeRect(4, 4, w - 8, h - 8);
    }
    x.font = S.font;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    for (let i = 0; i < this.count; i++) {
      const v = (k ? k[i] : 1) * all;
      x.fillStyle = v > 0.05 ? `rgb(${Math.round(S.on[0] * (0.3 + 0.7 * v))},${Math.round(S.on[1] * (0.3 + 0.7 * v))},${Math.round(S.on[2] * (0.3 + 0.7 * v))})` : S.off;
      x.fillText(S.text[i], this.xs[i], h / 2 + 4);
    }
    this.texture.needsUpdate = true;
  }
}

/** Red recording box over the entrance. */
export const recSign = (): LetterSign => new LetterSign({ text: 'AUFNAHME', font: 'bold 76px "Arial Narrow", Impact, sans-serif', bg: '#7a0814', on: [255, 244, 240], off: '#4a0710', border: '#2a0408' }, 512, 128);

/** The applause light box over the audience: gold letters. */
export const applauseSign = (): LetterSign => new LetterSign({ text: 'APPLAUS', font: 'bold 80px "Arial Narrow", Impact, sans-serif', bg: '#2a1c04', on: [255, 200, 70], off: '#3a2a0a', border: '#120c02' }, 512, 128);

/** Green fire exit sign with a plain running figure and arrow; German text. */
export function exitTex(): THREE.CanvasTexture {
  return canvasTex(256, 96, (x, w, h) => {
    x.fillStyle = hex(0x1f8a2e);
    x.fillRect(0, 0, w, h);
    x.strokeStyle = '#eafbe9';
    x.lineWidth = 4;
    x.strokeRect(4, 4, w - 8, h - 8);
    x.fillStyle = '#fff';
    x.font = 'bold 26px Arial, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('NOTAUSGANG', w * 0.6, h / 2 + 2);
    // Running figure, abstract.
    x.fillStyle = '#fff';
    x.beginPath();
    x.arc(34, 26, 7, 0, Math.PI * 2);
    x.fill();
    x.lineWidth = 6;
    x.lineCap = 'round';
    x.strokeStyle = '#fff';
    x.beginPath();
    x.moveTo(30, 36);
    x.lineTo(40, 56);
    x.lineTo(28, 74);
    x.moveTo(40, 56);
    x.lineTo(52, 70);
    x.moveTo(30, 40);
    x.lineTo(50, 44);
    x.stroke();
  });
}

/** A casting call pinned by the entrance (invented, no phone number). */
export function posterTex(): THREE.CanvasTexture {
  const rand = mulberry32(0x57e0a1);
  return canvasTex(256, 352, (x, w, h) => {
    x.fillStyle = '#d9d5c8';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#1a3fbf';
    x.fillRect(0, 0, w, 96);
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    x.font = 'bold 40px "Arial Narrow", Impact, sans-serif';
    x.fillText('KANDIDATEN', w / 2, 46);
    x.fillText('GESUCHT', w / 2, 86);
    x.fillStyle = '#24262c';
    x.font = 'bold 22px Arial, sans-serif';
    x.fillText('Probe Mi. 14 Uhr', w / 2, 140);
    x.font = '16px Arial, sans-serif';
    for (let k = 0; k < 7; k++) x.fillRect(30, 170 + k * 20, 120 + rand() * 80, 6);
    // Torn corner and a tape strip.
    x.fillStyle = '#07080c';
    x.beginPath();
    x.moveTo(w, h);
    x.lineTo(w - 50, h);
    x.lineTo(w, h - 60);
    x.fill();
    x.fillStyle = 'rgba(200,200,205,.7)';
    x.fillRect(w / 2 - 30, 0, 60, 18);
  });
}

