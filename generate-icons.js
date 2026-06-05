/**
 * generate-icons.js — Generates all Recap icon PNGs using Canvas.
 * Run with: node generate-icons.js
 * Requires: npm install canvas
 */

const { createCanvas } = require('canvas');
const fs = require('fs');
const path = require('path');

const SIZES = [16, 48, 128];
const OUT_DIR = path.join(__dirname, 'icons');

fs.mkdirSync(OUT_DIR, { recursive: true });

function drawIcon(size, active = false) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const r = size / 2;

  // Background — dark navy with slight rounded rect feel (square canvas)
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#141927');
  grad.addColorStop(1, '#0f1117');

  // Rounded rect background
  const rr = size * 0.18;
  ctx.beginPath();
  ctx.moveTo(rr, 0);
  ctx.lineTo(size - rr, 0);
  ctx.quadraticCurveTo(size, 0, size, rr);
  ctx.lineTo(size, size - rr);
  ctx.quadraticCurveTo(size, size, size - rr, size);
  ctx.lineTo(rr, size);
  ctx.quadraticCurveTo(0, size, 0, size - rr);
  ctx.lineTo(0, rr);
  ctx.quadraticCurveTo(0, 0, rr, 0);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Teal border (subtle)
  ctx.strokeStyle = 'rgba(0, 212, 170, 0.4)';
  ctx.lineWidth = Math.max(1, size * 0.02);
  ctx.stroke();

  // "R" letter
  const fontSize = Math.round(size * 0.52);
  ctx.font = `800 ${fontSize}px "Arial Black", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';

  // Subtle shadow for depth
  ctx.shadowColor = 'rgba(0, 212, 170, 0.3)';
  ctx.shadowBlur = size * 0.1;
  ctx.fillText('R', size / 2, size / 2 + size * 0.02);
  ctx.shadowBlur = 0;

  // Active teal dot (bottom-right corner)
  if (active) {
    const dotR = Math.max(3, size * 0.18);
    const dotX = size - dotR * 0.8;
    const dotY = size - dotR * 0.8;

    // White ring behind dot
    ctx.beginPath();
    ctx.arc(dotX, dotY, dotR + Math.max(1, size * 0.03), 0, Math.PI * 2);
    ctx.fillStyle = '#0f1117';
    ctx.fill();

    // Teal dot
    const dotGrad = ctx.createRadialGradient(dotX - dotR*0.2, dotY - dotR*0.2, 0, dotX, dotY, dotR);
    dotGrad.addColorStop(0, '#33e8c0');
    dotGrad.addColorStop(1, '#00d4aa');
    ctx.beginPath();
    ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
    ctx.fillStyle = dotGrad;
    ctx.fill();
  }

  return canvas.toBuffer('image/png');
}

// Generate all sizes
SIZES.forEach(size => {
  // Normal icon
  const normal = drawIcon(size, false);
  fs.writeFileSync(path.join(OUT_DIR, `icon${size}.png`), normal);
  console.log(`✓ icon${size}.png`);

  // Active icon (with teal dot)
  const active = drawIcon(size, true);
  fs.writeFileSync(path.join(OUT_DIR, `icon${size}_active.png`), active);
  console.log(`✓ icon${size}_active.png`);
});

console.log('\n✅ All icons generated in ./icons/');
