/**
 * Vercel Serverless Function — same-origin proxy for the live FastAPI backend.
 *
 * Routes /api/v2/* from the deployed frontend to the tunneled local backend
 * named by FORTRESS_BACKEND_URL (e.g. https://<random>.run.pinggy-free.link).
 * Proxying server-side keeps the browser on one origin: no CORS preflights and
 * no tunnel interstitial pages, and the tunnel URL can change without a rebuild
 * (update FORTRESS_BACKEND_URL in the Vercel project and redeploy).
 */
const RAW_BACKEND = (process.env.FORTRESS_BACKEND_URL || "").trim().replace(/\/+$/, "");

const PASS_REQUEST_HEADERS = ["authorization", "content-type", "accept", "accept-language"];
const PASS_RESPONSE_HEADERS = ["content-type", "content-disposition", "cache-control", "etag", "last-modified"];

export default async function handler(req, res) {
  if (!RAW_BACKEND) {
    res.status(503).json({ error: "Live backend is not configured. Set FORTRESS_BACKEND_URL in the Vercel project." });
    return;
  }

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  const incoming = new URL(req.url, "http://localhost");
  // vercel.json rewrites /api/v2/:path* here with the tail in ?__path=; fall back
  // to the raw URL when the function is hit directly.
  const rewritten = typeof req.query?.__path === "string" ? req.query.__path : "";
  const rawPath = rewritten || incoming.pathname.replace(/^\/api\/proxy\/?/, "/api/v2/");
  const subPath = rawPath.startsWith("/api/v2") ? rawPath.replace(/^\/api\/v2\/?/, "") : rawPath.replace(/^\/+/, "");
  const target = `${RAW_BACKEND}/api/v2/${subPath}${incoming.search}`;

  const headers = {};
  for (const name of PASS_REQUEST_HEADERS) {
    const value = req.headers[name];
    if (value) headers[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  // Never let the upstream treat this as a browser navigation (tunnel warning pages).
  headers["user-agent"] = "fortress-financial-vercel-proxy/1.0";
  headers["accept"] = headers["accept"] || "application/json";

  let body;
  if (req.method !== "GET" && req.method !== "HEAD") {
    const chunks = [];
    let totalBytes = 0;
    const MAX_PROXY_BYTES = 15 * 1024 * 1024;
    for await (const chunk of req) {
      totalBytes += chunk.length;
      if (totalBytes > MAX_PROXY_BYTES) {
        res.status(413).json({ error: "payload_too_large", detail: "Request exceeds 15 MB limit." });
        return;
      }
      chunks.push(chunk);
    }
    body = chunks.length ? Buffer.concat(chunks) : undefined;
  }

  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(45_000),
    });

    res.status(upstream.status);
    upstream.headers.forEach((value, key) => {
      if (PASS_RESPONSE_HEADERS.includes(key.toLowerCase())) res.setHeader(key, value);
    });
    const payload = Buffer.from(await upstream.arrayBuffer());
    res.end(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upstream request failed";
    res.status(502).json({ error: "Live backend unreachable through the tunnel.", detail: message });
  }
}
