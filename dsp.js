/* DSP: cắt khoảng lặng + đổi tốc độ giữ cao độ (WSOLA). Dùng được cả trong trình duyệt và Node. */
(function (root) {
  const tick = () => new Promise((r) => setTimeout(r, 0));

  /** Tìm khoảng lặng dài hơn minSilence và trả về phần thừa cần cắt [{start,end}] (mẫu), để mỗi khoảng lặng còn đúng minSilence. */
  function findSilences(channels, sr, { thresholdDb = -40, minSilence = 0.5, padMs = 0 } = {}) {
    const n = channels[0].length;
    const win = Math.max(1, Math.round(sr * 0.01)); // cửa sổ 10ms
    const nWin = Math.ceil(n / win);
    const thr = Math.pow(10, thresholdDb / 20);
    const silent = new Uint8Array(nWin);
    for (let w = 0; w < nWin; w++) {
      const s = w * win, e = Math.min(n, s + win);
      let sum = 0;
      for (let c = 0; c < channels.length; c++) {
        const d = channels[c];
        for (let i = s; i < e; i++) sum += d[i] * d[i];
      }
      const rms = Math.sqrt(sum / ((e - s) * channels.length));
      silent[w] = rms < thr ? 1 : 0;
    }
    const minWin = Math.ceil(minSilence / 0.01);
        const regions = [];
    let w = 0;
    while (w < nWin) {
      if (!silent[w]) { w++; continue; }
      let e = w;
      while (e < nWin && silent[e]) e++;
      if (e - w > minWin) { // dài hơn 0.5s -> rút còn đúng 0.5s (giữ nửa đầu + nửa cuối)
        const keepHalf = Math.round((minSilence * sr) / 2);
        const s0 = w * win + keepHalf, e0 = Math.min(n, e * win) - keepHalf;
        if (e0 > s0) regions.push({ start: s0, end: e0 });
      }
      w = e;
    }
    return regions;
  }

  /** Ghép lại các đoạn còn lại (bỏ regions), có fade ngắn ở điểm cắt để không bị click. */
  function removeRegions(channels, sr, regions) {
    const n = channels[0].length;
    const keep = [];
    let pos = 0;
    for (const r of regions) { if (r.start > pos) keep.push([pos, r.start]); pos = r.end; }
    if (pos < n) keep.push([pos, n]);
    const total = keep.reduce((a, [s, e]) => a + (e - s), 0);
    const fade = Math.round(sr * 0.004);
    const out = channels.map(() => new Float32Array(total));
    let o = 0;
    keep.forEach(([s, e], idx) => {
      const len = e - s;
      const fin = idx > 0 ? Math.min(fade, len >> 1) : 0;
      const fout = idx < keep.length - 1 ? Math.min(fade, len >> 1) : 0;
      for (let c = 0; c < channels.length; c++) {
        const src = channels[c], dst = out[c];
        dst.set(src.subarray(s, e), o);
        for (let i = 0; i < fin; i++) dst[o + i] *= i / fin;
        for (let i = 0; i < fout; i++) dst[o + len - 1 - i] *= i / fout;
      }
      o += len;
    });
    return out;
  }

  /** WSOLA: đổi tốc độ `speed` (>1 nhanh hơn) mà giữ nguyên cao độ. Các kênh dùng chung vị trí ghép để giữ pha stereo. */
  async function timeStretch(channels, sr, speed, onProgress) {
    if (Math.abs(speed - 1) < 1e-3) return channels;
    const n = channels[0].length;
    const nCh = channels.length;
    let N = Math.round(sr * 0.032); if (N % 2) N++;      // khung ~32ms
    const Hs = N / 2;                                    // bước tổng hợp
    const Ha = Hs * speed;                               // bước phân tích
    const seek = Math.round(sr * 0.012);                 // tìm kiếm ±12ms
    const D = 4;                                         // hệ số giảm mẫu để tìm thô
    const outLen = Math.ceil(n / speed);
    const out = channels.map(() => new Float32Array(outLen + N * 2));
    const hann = new Float32Array(N);
    for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

    // tín hiệu mono (đầy đủ + giảm mẫu) để so khớp
    const mono = new Float32Array(n);
    for (let c = 0; c < nCh; c++) { const d = channels[c]; for (let i = 0; i < n; i++) mono[i] += d[i] / nCh; }
    const nd = Math.floor(n / D);
    const dec = new Float32Array(nd);
    for (let i = 0; i < nd; i++) { let s = 0; for (let k = 0; k < D; k++) s += mono[i * D + k]; dec[i] = s / D; }

    const get = (a, i) => (i >= 0 && i < a.length ? a[i] : 0);
    const frames = Math.ceil(outLen / Hs) + 1;
    let prev = 0; // vị trí đầu khung trước (mẫu đầu vào)

    for (let k = 0; k < frames; k++) {
      const nominal = Math.round(k * Ha);
      let pos;
      if (k === 0) pos = 0;
      else {
        // đoạn "tự nhiên" nối tiếp khung trước: bắt đầu tại prev + Hs, dài Hs
        const tpl = prev + Hs;
        // tìm thô trên tín hiệu giảm mẫu
        const L = Hs / D, tD = Math.floor(tpl / D), rng = Math.ceil(seek / D);
        const centerD = Math.floor(nominal / D);
        let best = -Infinity, bestD = 0;
        for (let d = -rng; d <= rng; d++) {
          const cs = centerD + d;
          if (cs < 0 || cs * D >= n) continue;
          let corr = 0, en = 1e-9;
          for (let i = 0; i < L; i += 1) {
            const a = get(dec, tD + i), b = get(dec, cs + i);
            corr += a * b; en += b * b;
          }
          const score = corr / Math.sqrt(en);
          if (score > best) { best = score; bestD = d; }
        }
        // tinh chỉnh ở tần số gốc
        const c0 = (centerD + bestD) * D;
        let bestF = -Infinity, bp = c0;
        for (let d = -D; d <= D; d++) {
          const cs = c0 + d;
          if (cs < 0 || cs >= n) continue;
          let corr = 0, en = 1e-9;
          for (let i = 0; i < Hs; i += 2) {
            const a = get(mono, tpl + i), b = get(mono, cs + i);
            corr += a * b; en += b * b;
          }
          const score = corr / Math.sqrt(en);
          if (score > bestF) { bestF = score; bp = cs; }
        }
        pos = bp;
      }
      const o = k * Hs;
      if (o >= outLen) break;
      for (let c = 0; c < nCh; c++) {
        const src = channels[c], dst = out[c];
        for (let i = 0; i < N; i++) {
          const si = pos + i;
          if (si >= n) break;
          dst[o + i] += src[si] * hann[i];
        }
      }
      prev = pos;
      if (onProgress && (k & 255) === 0) { onProgress(k / frames); await tick(); }
    }
    return out.map((a) => a.subarray(0, outLen));
  }

  /** Mã hóa MP3 bằng lamejs (`lamejs` toàn cục). */
  async function encodeMp3(channels, sr, kbps, lame, onProgress) {
    const nCh = Math.min(2, channels.length);
    const enc = new lame.Mp3Encoder(nCh, sr, kbps);
    const toI16 = (f) => {
      const o = new Int16Array(f.length);
      for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
      return o;
    };
    const L = toI16(channels[0]);
    const R = nCh > 1 ? toI16(channels[1]) : null;
    const parts = [];
    const block = 1152 * 20;
    for (let i = 0; i < L.length; i += block) {
      const buf = nCh > 1 ? enc.encodeBuffer(L.subarray(i, i + block), R.subarray(i, i + block)) : enc.encodeBuffer(L.subarray(i, i + block));
      if (buf.length) parts.push(new Uint8Array(buf));
      if (onProgress && ((i / block) & 31) === 0) { onProgress(i / L.length); await tick(); }
    }
    const end = enc.flush();
    if (end.length) parts.push(new Uint8Array(end));
    return new Blob(parts, { type: 'audio/mpeg' });
  }

  function encodeWav(channels, sr) {
    const nCh = channels.length, n = channels[0].length;
    const buf = new ArrayBuffer(44 + n * nCh * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * nCh * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nCh, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * nCh * 2, true); v.setUint16(32, nCh * 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * nCh * 2, true);
    let o = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < nCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2;
    }
    return new Blob([buf], { type: 'audio/wav' });
  }

  const api = { findSilences, removeRegions, timeStretch, encodeMp3, encodeWav };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DSP = api;
})(typeof self !== 'undefined' ? self : globalThis);
