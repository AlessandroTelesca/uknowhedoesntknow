import type * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import { canvasTex } from '../../scene/textures';

// Studio textures, all drawn at runtime. Fixed seeds: the set looks the same in every room.

/**
 * What the video wall shows in phase A: a deep blue-violet field with soft rings and bright
 * diagonal sweeps. Tiles horizontally (everything is drawn at -w, 0 and +w), so scrolling the
 * texture offset loops without a seam.
 */
export function wallTex(): THREE.CanvasTexture {
  const rand = mulberry32(0x57a110);
  return canvasTex(1024, 512, (x, w, h) => {
    const bg = x.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0b1240');
    bg.addColorStop(0.55, '#2a1470');
    bg.addColorStop(1, '#4a1668');
    x.fillStyle = bg;
    x.fillRect(0, 0, w, h);
    for (const dx of [-w, 0, w]) {
      // Rings: two centres per tile.
      for (const cx of [w * 0.25, w * 0.75]) {
        for (let r = 60; r < 330; r += 38) {
          x.strokeStyle = `rgba(120,170,255,${0.05 + 0.2 * (1 - r / 330)})`;
          x.lineWidth = 3;
          x.beginPath();
          x.arc(cx + dx, h * 0.5, r, 0, Math.PI * 2);
          x.stroke();
        }
      }
      // Diagonal sweeps.
      for (let k = 0; k < 4; k++) {
        const sx = k * (w / 4) + dx;
        const g = x.createLinearGradient(sx, 0, sx + 140, h);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(160,200,255,.22)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g;
        x.beginPath();
        x.moveTo(sx, 0);
        x.lineTo(sx + 70, 0);
        x.lineTo(sx + 210, h);
        x.lineTo(sx + 140, h);
        x.fill();
      }
    }
    // Fine pixel grid, like the cells of an LED wall.
    x.fillStyle = 'rgba(0,0,0,.25)';
    for (let i = 0; i < w; i += 8) x.fillRect(i, 0, 1, h);
    for (let j = 0; j < h; j += 8) x.fillRect(0, j, w, 1);
    for (let k = 0; k < 500; k++) {
      x.fillStyle = `rgba(255,255,255,${0.04 + rand() * 0.1})`;
      x.fillRect(Math.floor(rand() * (w / 8)) * 8, Math.floor(rand() * (h / 8)) * 8, 7, 7);
    }
  });
}

/** Dark polished floor: large tile seams, a little wear. */
export function floorTex(): THREE.CanvasTexture {
  const rand = mulberry32(0x57f100);
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#10131c';
    x.fillRect(0, 0, w, h);
    for (let k = 0; k < 900; k++) {
      x.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,.02)' : 'rgba(0,0,0,.08)';
      x.fillRect(rand() * w, rand() * h, 1 + rand() * 6, 1 + rand() * 2);
    }
    x.fillStyle = 'rgba(0,0,0,.6)';
    x.fillRect(0, 0, 2, h);
    x.fillRect(0, 0, w, 2);
  });
}
