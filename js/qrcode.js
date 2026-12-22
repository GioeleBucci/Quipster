/**
 * Lightweight, zero-dependency ISO/IEC 18004 QR Code generator (Byte mode,
 * Error Correction Level M, Versions 1–10 — up to 213 UTF-8 bytes).
 * Renders crisp inline <svg> using createElementNS (never innerHTML).
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

// GF(256) with primitive polynomial 0x11D (x^8 + x^4 + x^3 + x^2 + 1).
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

// EC Level M parameters for Versions 1–10:
// [totalCodewords, ecPerBlock, group1Blocks, group1Data, group2Blocks, group2Data, alignCoords]
const VERSION_TABLE = [
  null,
  [26,  10, 1, 16, 0,  0, []],                  // V1 (21x21)  - 14 bytes
  [44,  16, 1, 28, 0,  0, [6, 18]],             // V2 (25x25)  - 26 bytes
  [70,  26, 1, 44, 0,  0, [6, 22]],             // V3 (29x29)  - 42 bytes
  [100, 18, 2, 32, 0,  0, [6, 26]],             // V4 (33x33)  - 62 bytes
  [134, 24, 2, 43, 0,  0, [6, 30]],             // V5 (37x37)  - 84 bytes
  [172, 16, 4, 27, 0,  0, [6, 34]],             // V6 (41x41)  - 106 bytes
  [196, 18, 4, 31, 0,  0, [6, 22, 38]],         // V7 (45x45)  - 122 bytes
  [242, 22, 2, 38, 2, 39, [6, 24, 42]],         // V8 (49x49)  - 152 bytes
  [292, 22, 3, 36, 2, 37, [6, 26, 46]],         // V9 (53x53)  - 180 bytes
  [346, 26, 4, 43, 1, 44, [6, 28, 50]]          // V10 (57x57) - 213 bytes
];

// Precomputed 18-bit BCH(18, 6) version info strings for Versions 7–10.
const VERSION_INFO_BITS = {
  7:  0x07c94,
  8:  0x085bc,
  9:  0x09a99,
  10: 0x0a4d3
};

// Precomputed 15-bit BCH(15, 5) format strings for EC Level M (00) + masks 0–7, XORed with 0x5412.
const FORMAT_BITS_M = [
  0x5412, // mask 0
  0x5125, // mask 1
  0x5e7c, // mask 2
  0x5b4b, // mask 3
  0x45f9, // mask 4
  0x40ce, // mask 5
  0x4f97, // mask 6
  0x4aa0  // mask 7
];

function chooseVersion(byteLen) {
  for (let v = 1; v < VERSION_TABLE.length; v++) {
    const [, , g1b, g1d, g2b, g2d] = VERSION_TABLE[v];
    const totalDataBytes = g1b * g1d + g2b * g2d;
    const countBits = v <= 9 ? 8 : 16;
    const requiredBits = 4 + countBits + byteLen * 8;
    if (requiredBits <= totalDataBytes * 8) {
      return v;
    }
  }
  throw new Error('QR payload is too long.');
}

function buildCodewords(bytes, version) {
  const [, ecPerBlock, g1b, g1d, g2b, g2d] = VERSION_TABLE[version];
  const totalDataBytes = g1b * g1d + g2b * g2d;
  const countBits = version <= 9 ? 8 : 16;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100), length, payload bytes.
  pushBits(0b0100, 4);
  pushBits(bytes.length, countBits);
  for (const b of bytes) pushBits(b, 8);

  // Up to 4 terminator zero bits.
  const capacityBits = totalDataBytes * 8;
  const termLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, termLen);

  // Pad to byte boundary.
  while (bits.length % 8 !== 0) bits.push(0);

  // Convert to bytes and fill remaining capacity with 0xEC / 0x11.
  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataBytes.push(b);
  }
  let padToggle = true;
  while (dataBytes.length < totalDataBytes) {
    dataBytes.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }

  // Split into RS blocks.
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < g1b; i++) {
    const block = dataBytes.slice(offset, offset + g1d);
    offset += g1d;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, ecPerBlock));
  }
  for (let i = 0; i < g2b; i++) {
    const block = dataBytes.slice(offset, offset + g2d);
    offset += g2d;
    dataBlocks.push(block);
    ecBlocks.push(rsComputeEc(block, ecPerBlock));
  }

  // Interleave data codewords, then EC codewords.
  const result = [];
  const maxDataLen = Math.max(g1d, g2d);
  for (let col = 0; col < maxDataLen; col++) {
    for (const block of dataBlocks) {
      if (col < block.length) result.push(block[col]);
    }
  }
  for (let col = 0; col < ecPerBlock; col++) {
    for (const ec of ecBlocks) {
      result.push(ec[col]);
    }
  }
  return result;
}

function placeFunctionPatterns(version) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const isCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (isBorder || isCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  const coords = VERSION_TABLE[version][6];
  for (let i = 0; i < coords.length; i++) {
    for (let j = 0; j < coords.length; j++) {
      // Skip corners overlapping the 3 finder patterns.
      const isCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === coords.length - 1) ||
        (i === coords.length - 1 && j === 0);
      if (isCorner) continue;
      const cr = coords[i];
      const cc = coords[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
  }

  // Reserve format info strips (values filled per mask later)
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i++) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }

  // Fixed dark module
  setFunc(size - 8, 8, true);

  // Version info for versions >= 7
  if (version >= 7) {
    const vBits = VERSION_INFO_BITS[version];
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { size, modules, isFunc };
}

function placeDataBits(modules, isFunc, codewords) {
  const size = modules.length;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Skip vertical timing column
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        modules[r][c] = bit;
      }
    }
    upward = !upward;
  }
}

function writeFormatBits(modules, mask) {
  const size = modules.length;
  const bits = FORMAT_BITS_M[mask];

  // Around top-left finder
  for (let i = 0; i <= 5; i++) modules[8][i] = (bits >>> (14 - i)) & 1;
  modules[8][7] = (bits >>> 8) & 1;
  modules[8][8] = (bits >>> 7) & 1;
  modules[7][8] = (bits >>> 6) & 1;
  for (let i = 9; i < 15; i++) modules[14 - i][8] = (bits >>> (14 - i)) & 1;

  // Bottom-left and top-right strips
  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = (bits >>> i) & 1;
  for (let i = 0; i < 7; i++) modules[size - 1 - i][8] = (bits >>> (14 - i)) & 1;
  modules[size - 8][8] = 1;
}

function maskBit(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function computePenalty(modules) {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: runs of 5+ same color in rows and columns
  const scoreRun = (len) => (len >= 5 ? 3 + (len - 5) : 0);
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        penalty += scoreRun(runLen);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    penalty += scoreRun(runLen);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        penalty += scoreRun(runLen);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    penalty += scoreRun(runLen);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const isPatA = (get, i) =>
    get(i) === 1 && get(i + 1) === 0 && get(i + 2) === 1 && get(i + 3) === 1 &&
    get(i + 4) === 1 && get(i + 5) === 0 && get(i + 6) === 1 &&
    get(i + 7) === 0 && get(i + 8) === 0 && get(i + 9) === 0 && get(i + 10) === 0;
  const isPatB = (get, i) =>
    get(i) === 0 && get(i + 1) === 0 && get(i + 2) === 0 && get(i + 3) === 0 &&
    get(i + 4) === 1 && get(i + 5) === 0 && get(i + 6) === 1 && get(i + 7) === 1 &&
    get(i + 8) === 1 && get(i + 9) === 0 && get(i + 10) === 1;

  for (let r = 0; r < size; r++) {
    const row = modules[r];
    const getRow = (i) => row[i];
    for (let c = 0; c <= size - 11; c++) {
      if (isPatA(getRow, c) || isPatB(getRow, c)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    const getCol = (i) => modules[i][c];
    for (let r = 0; r <= size - 11; r++) {
      if (isPatA(getCol, r) || isPatB(getCol, r)) penalty += 40;
    }
  }

  // Rule 4: dark module ratio deviation from 50%
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) dark += modules[r][c];
  }
  const pct = (dark * 100) / (size * size);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

/**
 * Generate a QR code boolean/0-1 matrix for the given UTF-8 text.
 */
export function generateQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const version = chooseVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const { size, modules: base, isFunc } = placeFunctionPatterns(version);
  placeDataBits(base, isFunc, codewords);

  let bestMask = 0;
  let bestScore = Infinity;
  let bestMatrix = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map((row) => Uint8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskBit(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatBits(candidate, mask);
    const score = computePenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestMatrix = candidate;
    }
  }

  return { version, mask: bestMask, size, modules: bestMatrix };
}

/**
 * Build a crisp inline SVG element for the given URL/text.
 */
export function createQrSvg(text, { quietZone = 4, label = 'QR Code' } = {}) {
  const { size, modules } = generateQrMatrix(text);
  const fullSize = size + quietZone * 2;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${fullSize} ${fullSize}`);
  svg.setAttribute('class', 'qr-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('shape-rendering', 'crispEdges');

  const bg = document.createElementNS(SVG_NS, 'rect');
  bg.setAttribute('width', String(fullSize));
  bg.setAttribute('height', String(fullSize));
  bg.setAttribute('fill', '#ffffff');
  svg.appendChild(bg);

  // Merge all dark modules into one compact SVG path for crisp, gap-free rendering.
  let d = '';
  for (let r = 0; r < size; r++) {
    const row = modules[r];
    const y = r + quietZone;
    let c = 0;
    while (c < size) {
      if (row[c]) {
        const start = c;
        while (c < size && row[c]) c++;
        d += `M${start + quietZone} ${y}h${c - start}v1h-${c - start}z`;
      } else {
        c++;
      }
    }
  }

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#120829');
  svg.appendChild(path);

  return svg;
}
