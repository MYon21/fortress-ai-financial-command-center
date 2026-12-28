/**
 * Runtime isolation flag for the public Vercel portfolio demo build.
 * When VITE_DEMO_ONLY="true", the frontend uses fictional fixtures strictly inside
 * browser memory/localStorage and disables all calls to private backend APIs,
 * local Hermes services, SQLite databases, and live credentials.
 */
export const IS_VERCEL_DEMO_MODE: boolean = import.meta.env.VITE_DEMO_ONLY === "true";

/**
 * Base URL of the FastAPI backend for Live SQLite mode when the frontend is not
 * served behind the local Express proxy (e.g. the Vercel deployment talking to a
 * hosted backend). Empty string keeps the same-origin relative paths used by
 * `server.ts` on localhost:3000.
 */
export const API_BASE_URL: string = String(import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
