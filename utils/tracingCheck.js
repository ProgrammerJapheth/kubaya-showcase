import { Skia, TextAlign } from '@shopify/react-native-skia';

// Rasterizes a letter to an offscreen Skia surface and downsamples it into a
// boolean grid ("which cells contain glyph ink"), so tracing strokes can be
// scored against it even while the on-screen guide letter is hidden.

const GRID = 96;
const maskCache = new Map();

export function buildLetterMask(letter, width, height, fontSize) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const key = `${letter}|${w}x${h}|${Math.round(fontSize)}`;
  if (maskCache.has(key)) return maskCache.get(key);

  let mask = null;
  try {
    const surface = Skia.Surface.Make(w, h);
    if (!surface) throw new Error('surface unavailable');
    const canvas = surface.getCanvas();

    // Paragraph API resolves Ethiopic glyphs through system font fallback,
    // the same way the on-screen <Text> guide letter does.
    const builder = Skia.ParagraphBuilder.Make({
      textAlign: TextAlign?.Center ?? 2,
    });
    builder.pushStyle({ color: Skia.Color('#000000'), fontSize });
    builder.addText(letter);
    const paragraph = builder.build();
    paragraph.layout(w);
    const pHeight = paragraph.getHeight();
    paragraph.paint(canvas, 0, Math.max(0, (h - pHeight) / 2));
    surface.flush?.();

    const image = surface.makeImageSnapshot();
    const pixels = image.readPixels();
    if (!pixels) throw new Error('readPixels unavailable');

    const grid = new Uint8Array(GRID * GRID);
    const cellW = w / GRID;
    const cellH = h / GRID;
    let inkCells = 0;
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const alpha = pixels[(y * w + x) * 4 + 3];
        if (alpha > 40) {
          const gx = Math.min(GRID - 1, Math.floor(x / cellW));
          const gy = Math.min(GRID - 1, Math.floor(y / cellH));
          if (!grid[gy * GRID + gx]) {
            grid[gy * GRID + gx] = 1;
            inkCells++;
          }
        }
      }
    }
    if (inkCells === 0) throw new Error('no glyph ink rendered');
    mask = { grid, cellW, cellH };
  } catch (e) {
    mask = null;
  }
  maskCache.set(key, mask);
  return mask;
}

function dilate(grid, radiusCells) {
  const r = Math.max(1, Math.round(radiusCells));
  const out = new Uint8Array(grid.length);
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (!grid[y * GRID + x]) continue;
      for (let dy = -r; dy <= r; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= GRID) continue;
        for (let dx = -r; dx <= r; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= GRID) continue;
          if (dx * dx + dy * dy <= r * r) out[ny * GRID + nx] = 1;
        }
      }
    }
  }
  return out;
}

// Densify a stroke so fast swipes (sparse points) still count as continuous ink.
function densify(stroke, stepPx) {
  const out = [];
  for (let i = 0; i < stroke.length; i++) {
    const p = stroke[i];
    if (i === 0) {
      out.push(p);
      continue;
    }
    const q = stroke[i - 1];
    const dist = Math.hypot(p.x - q.x, p.y - q.y);
    const steps = Math.floor(dist / stepPx);
    for (let s = 1; s <= steps; s++) {
      const t = s / (steps + 1);
      out.push({ x: q.x + (p.x - q.x) * t, y: q.y + (p.y - q.y) * t });
    }
    out.push(p);
  }
  return out;
}

// strokes: array of strokes, each an array of {x, y} in canvas coordinates.
// Returns null when there is nothing to score, {supported:false} when the
// device could not rasterize the glyph, otherwise accuracy/coverage/passed.
export function scoreTracing(strokes, mask, strokeWidth) {
  const valid = (strokes || []).filter((s) => s && s.length > 0);
  if (!valid.length) return null;
  if (!mask) return { supported: false };

  const { grid, cellW, cellH } = mask;
  const avgCell = (cellW + cellH) / 2;
  const tolerancePx = Math.max(12, strokeWidth * 0.9);
  const rCells = tolerancePx / avgCell;

  const glyphDilated = dilate(grid, rCells);

  const userGrid = new Uint8Array(GRID * GRID);
  let total = 0;
  let onLine = 0;
  for (const stroke of valid) {
    for (const p of densify(stroke, avgCell)) {
      const gx = Math.min(GRID - 1, Math.max(0, Math.floor(p.x / cellW)));
      const gy = Math.min(GRID - 1, Math.max(0, Math.floor(p.y / cellH)));
      userGrid[gy * GRID + gx] = 1;
      total++;
      if (glyphDilated[gy * GRID + gx]) onLine++;
    }
  }
  if (!total) return null;

  const userDilated = dilate(userGrid, rCells);
  let glyphCells = 0;
  let covered = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i]) {
      glyphCells++;
      if (userDilated[i]) covered++;
    }
  }

  const accuracy = onLine / total;
  const coverage = glyphCells ? covered / glyphCells : 0;
  return {
    supported: true,
    accuracy,
    coverage,
    passed: accuracy >= 0.55 && coverage >= 0.5,
  };
}
