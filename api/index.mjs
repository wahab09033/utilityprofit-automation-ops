import {
  PM_SYNC_ROWS,
  createIdempotencyStore,
  filterTraces,
  hasPrototypePollutionKey
} from "../src/engine.mjs";

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 90;
const rateStore = new Map();
const idempotencyStore = createIdempotencyStore();

function applySecurityHeaders(res) {
  res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cache-Control", "no-store");
}

function sendJson(res, status, payload) {
  applySecurityHeaders(res);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function checkRateLimit(req) {
  const ip =
    (req.headers["x-forwarded-for"] || "").toString().split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "local";
  const now = Date.now();
  const entry = rateStore.get(ip) || { count: 0, resetAt: now + RATE_WINDOW_MS };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + RATE_WINDOW_MS;
  }
  entry.count += 1;
  rateStore.set(ip, entry);
  return entry.count <= RATE_MAX_REQUESTS;
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 16_384) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

export default async function handler(req, res) {
  if (!checkRateLimit(req)) {
    return sendJson(res, 429, { error: "Rate limit exceeded. Try again shortly." });
  }

  const url = new URL(req.url || "/", "http://localhost");
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, service: "utilityprofit-automation-ops" });
  }

  if (req.method === "GET" && pathname === "/api/traces") {
    const category = url.searchParams.get("category") || "ALL";
    return sendJson(res, 200, filterTraces(category));
  }

  if (req.method === "GET" && pathname === "/api/pmsync") {
    return sendJson(res, 200, { rows: PM_SYNC_ROWS });
  }

  if (req.method === "POST" && pathname === "/api/idempotency/dispatch") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err.message === "PAYLOAD_TOO_LARGE") {
        return sendJson(res, 413, { error: "Payload exceeds 16KB limit." });
      }
      return sendJson(res, 400, { error: "Invalid JSON payload." });
    }

    if (hasPrototypePollutionKey(body)) {
      return sendJson(res, 400, { error: "Forbidden key detected in payload." });
    }

    try {
      const result = idempotencyStore.dispatch(body.key);
      return sendJson(res, result.status, result);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (req.method === "POST" && pathname === "/api/idempotency/reset") {
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { error: "Invalid JSON payload." });
    }
    if (hasPrototypePollutionKey(body)) {
      return sendJson(res, 400, { error: "Forbidden key detected in payload." });
    }
    return sendJson(res, 200, idempotencyStore.reset(body.key));
  }

  return sendJson(res, 404, { error: "Endpoint not found." });
}
