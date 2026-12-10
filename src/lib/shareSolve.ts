import type { MoveRecord, SolvePenalty, SolveRecord } from "@/types/solve";

/**
 * Serverless solve sharing: the solve (scramble + timestamped moves) is compressed and written into the `#` part
 * of the link. The URL fragment never leaves the browser, so nothing is stored on or sent to any server.
 * The analysis (Cross/F2L/OLL/PLL) is NOT embedded in the link; the recipient recomputes it with the current analyzer.
 *
 * Format: the first character is the compression kind ("z" = deflate, "r" = raw), the rest is base64url(JSON).
 */

const FORMAT_VERSION = 1;
const MAX_MOVES = 3000;
const MAX_SCRAMBLE_TOKENS = 300;
const MAX_PAYLOAD_CHARS = 60_000;
const MAX_JSON_BYTES = 400_000;
const MAX_DURATION_MS = 60 * 60 * 1000;

const MOVE_RE = /^(?:[URFDLB]w?|[urfdlb]|[xyzMES])(?:2'?|')?$/;
const PENALTIES: SolvePenalty[] = ["none", "+2", "DNF"];

interface SharedPayload {
  v: number;
  s: string; // scramble
  d: number; // duration (ms)
  p: SolvePenalty;
  m: string; // space-separated moves
  t: number[]; // move times: the first is absolute, the rest are deltas from the previous one (ms)
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error("Invalid character");
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function runStream(
  bytes: Uint8Array,
  transform: CompressionStream | DecompressionStream,
  maxOutputBytes: number
): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(transform as unknown as ReadableWritablePair);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxOutputBytes) {
      await reader.cancel();
      throw new Error("Data too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

export function isShareSupported(): boolean {
  return typeof btoa === "function";
}

/** Turns the solve into the text embedded in the link. */
export async function encodeSharedSolve(
  solve: Pick<SolveRecord, "scramble" | "durationMs" | "penalty" | "moves">
): Promise<string> {
  const times: number[] = [];
  let prev = 0;
  for (const m of solve.moves) {
    const ts = Math.max(0, Math.round(m.timestampMs));
    times.push(ts - prev);
    prev = ts;
  }
  const payload: SharedPayload = {
    v: FORMAT_VERSION,
    s: solve.scramble,
    d: Math.round(solve.durationMs),
    p: solve.penalty ?? "none",
    m: solve.moves.map((m) => m.move).join(" "),
    t: times,
  };
  const json = new TextEncoder().encode(JSON.stringify(payload));
  if (typeof CompressionStream === "function") {
    const packed = await runStream(json, new CompressionStream("deflate-raw"), MAX_JSON_BYTES);
    return "z" + toBase64Url(packed);
  }
  return "r" + toBase64Url(json);
}

function isMoveToken(token: string): boolean {
  return MOVE_RE.test(token);
}

/**
 * Validates the link content and turns it into a solve record (without analysis). Returns null for anything invalid or suspicious.
 * Because the data comes from outside, every field is validated strictly.
 */
export async function decodeSharedSolve(encoded: string): Promise<SolveRecord | null> {
  try {
    const text = encoded.trim().replace(/^#/, "");
    if (text.length < 2 || text.length > MAX_PAYLOAD_CHARS) return null;
    const kind = text[0];
    const body = fromBase64Url(text.slice(1));
    let jsonBytes: Uint8Array;
    if (kind === "z") {
      if (typeof DecompressionStream !== "function") return null;
      jsonBytes = await runStream(body, new DecompressionStream("deflate-raw"), MAX_JSON_BYTES);
    } else if (kind === "r") {
      if (body.length > MAX_JSON_BYTES) return null;
      jsonBytes = body;
    } else {
      return null;
    }

    const data = JSON.parse(new TextDecoder().decode(jsonBytes)) as Partial<SharedPayload>;
    if (data.v !== FORMAT_VERSION) return null;
    if (typeof data.s !== "string" || typeof data.m !== "string") return null;
    if (!Array.isArray(data.t) || typeof data.d !== "number" || !Number.isFinite(data.d)) return null;
    if (data.d < 0 || data.d > MAX_DURATION_MS) return null;
    const penalty = data.p ?? "none";
    if (!PENALTIES.includes(penalty)) return null;

    const scrambleTokens = data.s.split(/\s+/).filter(Boolean);
    if (scrambleTokens.length > MAX_SCRAMBLE_TOKENS || !scrambleTokens.every(isMoveToken)) return null;

    const tokens = data.m.split(/\s+/).filter(Boolean);
    if (tokens.length === 0 || tokens.length > MAX_MOVES || tokens.length !== data.t.length) return null;
    if (!tokens.every(isMoveToken)) return null;

    const moves: MoveRecord[] = [];
    let ts = 0;
    for (let i = 0; i < tokens.length; i++) {
      const delta = data.t[i];
      if (!Number.isInteger(delta) || delta < 0 || delta > MAX_DURATION_MS) return null;
      ts += delta;
      if (ts > MAX_DURATION_MS) return null;
      moves.push({
        index: i,
        move: tokens[i],
        timestampMs: ts,
        deltaMs: i === 0 ? 0 : delta,
        isRotation: /^[xyz]/.test(tokens[i]),
      });
    }

    const durationMs = Math.max(data.d, 1);
    const htmCount = moves.filter((m) => !m.isRotation).length;
    const pauses = moves.slice(1).map((m) => m.deltaMs);
    return {
      id: "shared",
      createdAt: Date.now(),
      scramble: scrambleTokens.join(" "),
      durationMs,
      penalty,
      moves,
      htmCount,
      tps: Number((htmCount / (durationMs / 1000)).toFixed(2)),
      maxPauseMs: pauses.length > 0 ? Math.max(...pauses) : 0,
      pauseCount: pauses.filter((p) => p >= 500).length,
    };
  } catch {
    return null;
  }
}

/** Full share link for the current site address. */
export async function buildShareUrl(
  solve: Pick<SolveRecord, "scramble" | "durationMs" | "penalty" | "moves">,
  origin: string
): Promise<string> {
  return `${origin}/share#${await encodeSharedSolve(solve)}`;
}
