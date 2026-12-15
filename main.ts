// Fastest top-10 word frequency in Node.
//
// One byte scan over the raw Buffer: each lowercase word is hashed
// incrementally (djb2-style, Math.imul) and counted in a custom
// open-addressing table whose slots live in a single Int32Array
// (start, length, count, hash per slot). Probes first compare the
// stored hash and length, then confirm with an exact byte compare,
// so no per-word string is ever allocated while counting. Only the
// final top 10 words are materialised as strings; ties at the
// boundary are resolved by comparing the raw bytes in place.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

function solve(buf) {
  const n = buf.length;

  // Table sized from the input length; grows by rehashing if needed.
  let cap = 1024;
  while (cap < (n >> 4) && cap < 1 << 20) cap <<= 1;
  let mask = cap - 1;
  let table = new Int32Array(cap * 4); // start, len, count, hash
  for (let s = 0; s < cap; s++) table[s * 4] = -1;
  let used = 0;
  let slots = new Int32Array(1024); // slot indices of distinct words
  let slotCount = 0;

  function growTable() {
    const old = table;
    const oldCap = cap;
    cap <<= 1;
    mask = cap - 1;
    table = new Int32Array(cap * 4);
    for (let s = 0; s < cap; s++) table[s * 4] = -1;
    slotCount = 0;
    for (let s = 0; s < oldCap; s++) {
      const o = s * 4;
      if (old[o] === -1) continue;
      let slot = old[o + 3] & mask;
      while (table[slot * 4] !== -1) slot = (slot + 1) & mask;
      const t = slot * 4;
      table[t] = old[o];
      table[t + 1] = old[o + 1];
      table[t + 2] = old[o + 2];
      table[t + 3] = old[o + 3];
      if (slotCount === slots.length) {
        const bigger = new Int32Array(slots.length << 1);
        bigger.set(slots);
        slots = bigger;
      }
      slots[slotCount++] = slot;
    }
  }

  let i = 0;
  while (i < n) {
    let b = buf[i];
    if (b < 97 || b > 122) { i++; continue; }
    const start = i;
    let h = 5381;
    while (i < n) {
      b = buf[i];
      if (b < 97 || b > 122) break;
      h = (Math.imul(h, 33) ^ b) | 0;
      i++;
    }
    const len = i - start;
    h ^= h >>> 16;
    let slot = h & mask;
    for (;;) {
      const t = slot * 4;
      const st = table[t];
      if (st === -1) {
        table[t] = start;
        table[t + 1] = len;
        table[t + 2] = 1;
        table[t + 3] = h;
        if (slotCount === slots.length) {
          const bigger = new Int32Array(slots.length << 1);
          bigger.set(slots);
          slots = bigger;
        }
        slots[slotCount++] = slot;
        used++;
        if (used > cap * 0.65) growTable();
        break;
      }
      if (table[t + 3] === h && table[t + 1] === len) {
        let eq = true;
        for (let j = 0; j < len; j++) {
          if (buf[st + j] !== buf[start + j]) { eq = false; break; }
        }
        if (eq) { table[t + 2]++; break; }
      }
      slot = (slot + 1) & mask;
    }
  }

  // Lexicographic compare of two distinct words by their raw bytes.
  function compareSlots(a, b) {
    const ta = a * 4;
    const tb = b * 4;
    const la = table[ta + 1];
    const lb = table[tb + 1];
    const m = la < lb ? la : lb;
    const sa = table[ta];
    const sb = table[tb];
    for (let j = 0; j < m; j++) {
      const d = buf[sa + j] - buf[sb + j];
      if (d !== 0) return d;
    }
    return la - lb;
  }

  // Keep the best 10 slots, ordered count desc then word asc.
  const top = [];
  for (let s = 0; s < slotCount; s++) {
    const slot = slots[s];
    const c = table[slot * 4 + 2];
    if (top.length === 10) {
      const worst = top[9];
      const wc = table[worst * 4 + 2];
      if (c < wc) continue;
      if (c === wc && compareSlots(slot, worst) >= 0) continue;
    }
    let pos = top.length;
    while (pos > 0) {
      const prev = top[pos - 1];
      const pc = table[prev * 4 + 2];
      if (pc > c) break;
      if (pc === c && compareSlots(prev, slot) < 0) break;
      pos--;
    }
    top.splice(pos, 0, slot);
    if (top.length > 10) top.length = 10;
  }

  let out = "";
  for (let t = 0; t < top.length; t++) {
    const base = top[t] * 4;
    out += buf.toString("latin1", table[base], table[base] + table[base + 1]);
    out += " " + table[base + 2] + "\n";
  }
  return out;
}

if (process.argv[2]) {
  process.stdout.write(solve(readFileSync(process.argv[2])));
} else {
  let files = null;
  try {
    files = readdirSync("/input").filter((f) => f.endsWith(".in"));
  } catch {
    files = null;
  }
  if (files && files.length > 0) {
    try { mkdirSync("/output", { recursive: true }); } catch {}
    for (const f of files) {
      writeFileSync("/output/" + f.slice(0, -3) + ".out", solve(readFileSync("/input/" + f)));
    }
  } else {
    process.stdout.write(solve(readFileSync(0)));
  }
}
