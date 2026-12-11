// ==========================================================================
// PULSE RICOCHET: Scannable QR Code Generator (Pure JS, Zero Dependencies)
// Supports Byte Mode, Versions 1-8 (up to 150 UTF-8 bytes), Error Correction L
// ==========================================================================
(function(global) {
  'use strict';

  // Version 1..8 total data codewords for EC Level L (and EC codewords count)
  // Format: [version, size, totalDataCodewords, ecCodewordsPerBlock, numBlocks, alignPositions]
  const QR_VERSIONS = [
    null,
    [1, 21, 19, 7, 1, []],
    [2, 25, 34, 10, 1, [6, 18]],
    [3, 29, 55, 15, 1, [6, 22]],
    [4, 33, 80, 20, 1, [6, 26]],
    [5, 37, 108, 26, 1, [6, 30]],
    [6, 41, 136, 18, 2, [6, 34]],
    [7, 45, 156, 20, 2, [6, 22, 38]],
    [8, 49, 194, 24, 2, [6, 24, 42]]
  ];

  // GF(256) log/exp tables with primitive polynomial 0x11d (285)
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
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
  })();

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

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const res = new Uint8Array(data.length + ecCount);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(str));
    }
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return bytes;
  }

  function encodeData(bytes) {
    let spec = null;
    for (let v = 1; v < QR_VERSIONS.length; v++) {
      // Byte mode overhead: 4 bits mode + 8 bits count + 4 bits terminator = 16 bits = 2 bytes
      if (bytes.length + 2 <= QR_VERSIONS[v][2]) {
        spec = QR_VERSIONS[v];
        break;
      }
    }
    if (!spec) spec = QR_VERSIONS[QR_VERSIONS.length - 1];

    const [version, size, totalData, ecPerBlock, numBlocks, alignPos] = spec;
    const maxBytes = Math.min(bytes.length, totalData - 2);
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    // Mode: Byte (0100), Length (8-bit for V1-9)
    pushBits(0b0100, 4);
    pushBits(maxBytes, 8);
    for (let i = 0; i < maxBytes; i++) pushBits(bytes[i], 8);

    // Terminator (up to 4 zeros)
    const totalBits = totalData * 8;
    const termLen = Math.min(4, totalBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCodewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCodewords.push(b);
    }

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (dataCodewords.length < totalData) {
      dataCodewords.push(padBytes[padIdx % 2]);
      padIdx++;
    }

    // Split into blocks and compute RS EC
    const baseBlockLen = Math.floor(totalData / numBlocks);
    const extraBlocks = totalData % numBlocks;
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let b = 0; b < numBlocks; b++) {
      const len = baseBlockLen + (b >= numBlocks - extraBlocks ? 1 : 0);
      const slice = dataCodewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(Array.from(rsEncode(slice, ecPerBlock)));
    }

    // Interleave data then EC codewords
    const finalCodewords = [];
    const maxDataLen = baseBlockLen + (extraBlocks > 0 ? 1 : 0);
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < numBlocks; b++) {
        if (i < dataBlocks[b].length) finalCodewords.push(dataBlocks[b][i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (let b = 0; b < numBlocks; b++) {
        finalCodewords.push(ecBlocks[b][i]);
      }
    }

    return { version, size, alignPos, finalCodewords };
  }

  function buildMatrix(text) {
    const bytes = utf8Bytes(text);
    const { version, size, alignPos, finalCodewords } = encodeData(bytes);

    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));

    function setFunc(r, c, val) {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = val;
        isFunc[r][c] = true;
      }
    }

    function drawFinder(top, left) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
          const black = dist === 0 || dist === 1 || dist === 3;
          setFunc(r, c, dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 ? black : false);
        }
      }
    }

    function drawAlign(centerR, centerC) {
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(centerR + dr, centerC + dc, dist !== 1);
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    for (let i = 0; i < alignPos.length; i++) {
      for (let j = 0; j < alignPos.length; j++) {
        const r = alignPos[i];
        const c = alignPos[j];
        if (isFunc[r][c]) continue;
        drawAlign(r, c);
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Dark module & reserve format info areas
    setFunc(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
      if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
    }

    // Reserve version info for V7+
    if (version >= 7) {
      for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 3; j++) {
          setFunc(i, size - 11 + j, false);
          setFunc(size - 11 + j, i, false);
        }
      }
    }

    // Place data bits
    const bitStream = [];
    for (const cw of finalCodewords) {
      for (let b = 7; b >= 0; b--) bitStream.push((cw >> b) & 1);
    }

    let bitIdx = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          const upward = ((right + 1) & 2) === 0;
          const r = upward ? (size - 1 - vert) : vert;
          if (!isFunc[r][c] && bitIdx < bitStream.length) {
            modules[r][c] = bitStream[bitIdx] === 1;
            bitIdx++;
          }
        }
      }
    }

    // Format info (EC Level L = 01, Mask 0..7) with BCH(15,5) + XOR 0x5412
    function applyFormat(mat, mask) {
      const data = (0b01 << 3) | mask;
      let rem = data;
      for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >> 9) & 1) * 0x537);
      const bits = ((data << 10) | rem) ^ 0x5412;

      for (let i = 0; i <= 5; i++) mat[8][i] = ((bits >> i) & 1) === 1;
      mat[8][7] = ((bits >> 6) & 1) === 1;
      mat[8][8] = ((bits >> 7) & 1) === 1;
      mat[7][8] = ((bits >> 8) & 1) === 1;
      for (let i = 9; i < 15; i++) mat[14 - i][8] = ((bits >> i) & 1) === 1;

      for (let i = 0; i < 8; i++) mat[8][size - 1 - i] = ((bits >> i) & 1) === 1;
      for (let i = 8; i < 15; i++) mat[size - 15 + i][8] = ((bits >> i) & 1) === 1;
      mat[size - 8][8] = true;
    }

    // Version info for V7+
    function applyVersion(mat) {
      if (version < 7) return;
      let rem = version;
      for (let i = 0; i < 12; i++) rem = (rem << 1) ^ (((rem >> 11) & 1) * 0x1f25);
      const bits = (version << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const bit = ((bits >> i) & 1) === 1;
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        mat[a][b] = bit;
        mat[b][a] = bit;
      }
    }

    const maskFns = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    function penaltyScore(mat) {
      let score = 0;
      for (let r = 0; r < size; r++) {
        let runColor = mat[r][0], runLen = 1;
        for (let c = 1; c < size; c++) {
          if (mat[r][c] === runColor) {
            runLen++;
            if (runLen === 5) score += 3;
            else if (runLen > 5) score += 1;
          } else {
            runColor = mat[r][c];
            runLen = 1;
          }
        }
      }
      for (let c = 0; c < size; c++) {
        let runColor = mat[0][c], runLen = 1;
        for (let r = 1; r < size; r++) {
          if (mat[r][c] === runColor) {
            runLen++;
            if (runLen === 5) score += 3;
            else if (runLen > 5) score += 1;
          } else {
            runColor = mat[r][c];
            runLen = 1;
          }
        }
      }
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          const v = mat[r][c];
          if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
        }
      }
      return score;
    }

    let bestMask = 0;
    let bestScore = Infinity;
    let bestMat = null;

    for (let mask = 0; mask < 8; mask++) {
      const candidate = modules.map((row, r) =>
        row.map((val, c) => (isFunc[r][c] ? val : (maskFns[mask](r, c) ? !val : val)))
      );
      applyFormat(candidate, mask);
      applyVersion(candidate);
      const sc = penaltyScore(candidate);
      if (sc < bestScore) {
        bestScore = sc;
        bestMask = mask;
        bestMat = candidate;
      }
    }

    return bestMat;
  }

  function generateQRCodeCanvas(text, targetCanvas, size = 180) {
    if (!targetCanvas) return null;
    const mat = buildMatrix(text);
    const count = mat.length;
    const quiet = 2;
    const totalModules = count + quiet * 2;
    const cellSize = size / totalModules;

    const ctx = targetCanvas.getContext('2d');
    targetCanvas.width = size;
    targetCanvas.height = size;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = '#070b14';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (mat[r][c]) {
          ctx.fillRect(
            Math.floor((c + quiet) * cellSize),
            Math.floor((r + quiet) * cellSize),
            Math.ceil(cellSize),
            Math.ceil(cellSize)
          );
        }
      }
    }
    return mat;
  }

  global.generateQRCodeCanvas = generateQRCodeCanvas;
  global._buildQRMatrix = buildMatrix;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { generateQRCodeCanvas, buildMatrix };
  }
})(typeof window !== 'undefined' ? window : globalThis);
