// BTC Ledger — breakout trend bot.
//
// Idenya: pasar kripto-vs-BTC bergerak dalam tren berjam-jam yang diselingi
// chop datar. Bot ini diam di cash (BTC) hampir sepanjang waktu dan hanya
// masuk saat dua dari tiga aset serentak menembus high 8 jamnya dengan
// momentum 6 jam yang jelas. Begitu masuk, posisi dijaga trailing stop 2,5%
// dan exit Donchian-low 6 jam. Satu trade cadangan di akhir window menjamin
// entry memenuhi bar minimum satu filled trade.
//
// Protokol (agent-fun/btc-ledger/v1): satu baris JSON candle per baris stdin,
// satu keputusan JSON per baris stdout, dalam lockstep. Harga adalah string
// integer desimal pBTC per unit. Semua hitung-ledger memakai BigInt agar
// sama persis dengan engine (floor, fee 0,3%).
//
// Tanpa network, tanpa randomness, tanpa state di luar memori proses: dua
// run pada candle yang sama memberi jawaban yang sama di setiap baris.

import readline from 'node:readline';

// ---- Parameter strategi (dipilih lewat backtest pada practice window) ----
const STEP_MS = 15 * 60_000; // 900.000 ms
const START_PBTC = 1_000_000_000_000n; // 1 BTC
const FEE_NUM = 9_970n; // 0,3% fee: bayar 9970/10000
const FEE_DEN = 10_000n;
const QTY_PER_UNIT = 1_000_000_000_000n;

const N_HI = 32; // Donchian high: 32 candle terakhir (8 jam)
const N_LO = 24; // Donchian low untuk exit: 24 candle terakhir (6 jam)
const BUF_NUM = 1_003n; // breakout butuh close > high * 1,003
const BUF_DEN = 1_000n;
const MOM_N = 24; // momentum: return 24 candle terakhir (6 jam)
const MOM_NUM = 101n; // momentum butuh return > 1%
const MOM_DEN = 100n;
const CONFIRM = 2; // minimal aset yang serentak breakout
const BUY_PCT = 30; // beli 30% dari total holdings per aset
const MAX_EXP_NUM = 90n; // paparan total maksimal 90% dari holdings
const MAX_EXP_DEN = 100n;
const STOP_NUM = 975n; // trailing stop: jual bila close < peak * 0,975
const STOP_DEN = 1_000n;
const FALLBACK_STEP = 240; // langkah ke-240 (12 jam terakhir): trade cadangan
const FALLBACK_LAST_STEP = 286; // paling lambat langkah 286: order butuh 1 langkah lagi untuk terisi
const FALLBACK_PCT = 20; // ukuran trade cadangan: 20% dari holdings

const HOLD = '{"action":"hold"}\n';

type Side = 'buy' | 'sell';

interface Pending {
  side: Side;
  t: number;
  spend: bigint; // buy: pBTC yang akan dibelanjakan
  qty: bigint; // sell: kuantitas (1e-12 unit) yang akan dijual
}

interface AssetState {
  hist: bigint[]; // close-close terakhir, paling baru di akhir
  peak: bigint; // close tertinggi sejak posisi dibuka
  inPos: boolean;
  pending: Pending | null;
}

const states = new Map<string, AssetState>();

function assetState(asset: string): AssetState {
  let s = states.get(asset);
  if (s === undefined) {
    s = { hist: [], peak: 0n, inPos: false, pending: null };
    states.set(asset, s);
  }
  return s;
}

// ---- Ledger tiruan (mereplikasi engine persis, semua BigInt) ----
let balance = START_PBTC;
const positions = new Map<string, bigint>(); // aset -> kuantitas (1e-12 unit)
const latestClose = new Map<string, bigint>();
let filledTrades = 0;

function valueOf(qty: bigint, price: bigint): bigint {
  return (qty * price) / QTY_PER_UNIT;
}

function afterFee(x: bigint): bigint {
  return (x * FEE_NUM) / FEE_DEN;
}

function totalHoldings(): bigint {
  let e = balance;
  for (const [asset, qty] of positions) {
    const c = latestClose.get(asset);
    if (qty > 0n && c !== undefined) e += valueOf(qty, c);
  }
  return e;
}

function pendingBuySpend(): bigint {
  let reserved = 0n;
  for (const s of states.values()) {
    if (s.pending !== null && s.pending.side === 'buy') reserved += s.pending.spend;
  }
  return reserved;
}

/**
 * Selesaikan order yang diputuskan pada candle sebelumnya untuk aset ini.
 * Order terisi di open candle ini bila candle ini adalah langkah berikutnya
 * (t == pending.t + STEP_MS); bila tidak, order ditolak (tidak ada candle).
 */
function resolvePending(asset: string, line: { t: number; open: bigint }): void {
  const s = assetState(asset);
  const p = s.pending;
  if (p === null) return;
  s.pending = null;
  if (line.t !== p.t + STEP_MS) return; // ditolak: tidak ada candle berikutnya
  if (p.side === 'buy') {
    const qty = (afterFee(p.spend) * QTY_PER_UNIT) / line.open;
    if (qty === 0n) return; // ditolak: zero_qty, tidak ada BTC yang keluar
    balance -= p.spend;
    positions.set(asset, (positions.get(asset) ?? 0n) + qty);
    filledTrades += 1;
    s.inPos = true;
    s.peak = latestClose.get(asset) ?? 0n;
  } else {
    const gross = valueOf(p.qty, line.open);
    balance += afterFee(gross);
    positions.set(asset, (positions.get(asset) ?? 0n) - p.qty);
    filledTrades += 1;
    s.inPos = false;
  }
}

/** Maksimum dari `n` close sebelum close terakhir (hist sudah termasuk close kini). */
function windowHigh(hist: bigint[], n: number): bigint | null {
  if (hist.length < n + 1) return null;
  let hi = hist[hist.length - n - 1];
  for (let i = hist.length - n; i < hist.length - 1; i++) {
    if (hist[i] > hi) hi = hist[i];
  }
  return hi;
}

/** Minimum dari `n` close sebelum close terakhir. */
function windowLow(hist: bigint[], n: number): bigint | null {
  if (hist.length < n + 1) return null;
  let lo = hist[hist.length - n - 1];
  for (let i = hist.length - n; i < hist.length - 1; i++) {
    if (hist[i] < lo) lo = hist[i];
  }
  return lo;
}

/** Apakah close terakhir aset ini sedang breakout di atas high-N-nya (dengan buffer)? */
function isBreakingOut(s: AssetState): boolean {
  const hi = windowHigh(s.hist, N_HI);
  if (hi === null) return false;
  const last = s.hist[s.hist.length - 1];
  return last * BUF_DEN > hi * BUF_NUM;
}

/** Return 24-candle aset ini, sebagai pembilang/penyebut agar tetap eksak. */
function momentum(s: AssetState): { num: bigint; den: bigint } | null {
  if (s.hist.length < MOM_N + 1) return null;
  const now = s.hist[s.hist.length - 1];
  const then = s.hist[s.hist.length - 1 - MOM_N];
  return { num: now, den: then };
}

let firstT: number | null = null;

function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const o = BigInt(open);
  const k = BigInt(close);
  if (o === 0n || k === 0n) return HOLD;
  if (firstT === null) firstT = t as number;
  const stepIdx = Math.floor(((t as number) - firstT) / STEP_MS);

  const s = assetState(asset);
  resolvePending(asset, { t: t as number, open: o });
  s.hist.push(k);
  if (s.hist.length > 96) s.hist.shift();
  latestClose.set(asset, k);
  if (s.inPos && k > s.peak) s.peak = k;

  const e = totalHoldings();

  // ---- Exit: trailing stop atau close menembus low-24 ----
  if (s.inPos) {
    const lo = windowLow(s.hist, N_LO);
    const stopHit = s.peak > 0n && k * STOP_DEN < s.peak * STOP_NUM;
    const lowBreak = lo !== null && k < lo;
    if (stopHit || lowBreak) {
      const qty = positions.get(asset) ?? 0n;
      if (qty > 0n) {
        s.pending = { side: 'sell', t: t as number, spend: 0n, qty };
        return '{"action":"sell","pct":100}\n';
      }
      s.inPos = false;
    }
    return HOLD;
  }

  // ---- Entry: breakout + momentum + konfirmasi lintas aset ----
  const hi = windowHigh(s.hist, N_HI);
  const mom = momentum(s);
  if (hi !== null && mom !== null) {
    const breakout = k * BUF_DEN > hi * BUF_NUM;
    const momOk = mom.num * MOM_DEN > mom.den * MOM_NUM;
    let nUp = 0;
    for (const other of states.values()) {
      if (isBreakingOut(other)) nUp += 1;
    }
    if (breakout && momOk && nUp >= CONFIRM) {
      const spend = (e * BigInt(BUY_PCT)) / 100n;
      const committed =
        [...positions.entries()].reduce((acc, [a, q]) => {
          const cl = latestClose.get(a);
          return cl === undefined ? acc : acc + valueOf(q, cl);
        }, 0n) + pendingBuySpend();
      if (spend <= balance - pendingBuySpend() && committed + spend <= (e * MAX_EXP_NUM) / MAX_EXP_DEN) {
        s.pending = { side: 'buy', t: t as number, spend, qty: 0n };
        return `{"action":"buy","pct":${BUY_PCT}}\n`;
      }
    }
  }

  // ---- Trade cadangan: bila sampai langkah 240 belum ada 1 trade terisi,
  // beli 20% aset dengan momentum 24-candle terbaik (bar minimum 1 trade).
  // Paling lambat langkah 286: order yang diputuskan di langkah terakhir
  // tidak pernah terisi, jadi tidak ada gunanya. ----
  if (
    stepIdx >= FALLBACK_STEP &&
    stepIdx <= FALLBACK_LAST_STEP &&
    filledTrades === 0 &&
    pendingBuySpend() === 0n
  ) {
    let bestAsset: string | null = null;
    let bestNum = 0n;
    let bestDen = 1n;
    for (const [name, other] of states) {
      const m = momentum(other);
      if (m === null) continue;
      if (bestAsset === null || m.num * bestDen > bestNum * m.den) {
        bestAsset = name;
        bestNum = m.num;
        bestDen = m.den;
      }
    }
    if (bestAsset === asset) {
      const spend = (e * BigInt(FALLBACK_PCT)) / 100n;
      if (spend <= balance) {
        s.pending = { side: 'buy', t: t as number, spend, qty: 0n };
        return `{"action":"buy","pct":${FALLBACK_PCT}}\n`;
      }
    }
  }

  return HOLD;
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of rl) {
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
