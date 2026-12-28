/**
 * Runtime isolation flag for the public Vercel portfolio demo build.
 * When VITE_DEMO_ONLY="true", the frontend uses fictional fixtures strictly inside
 * browser memory/localStorage and disables all calls to private backend APIs,
 * local Hermes services, SQLite databases, and live credentials.
 */
export const IS_VERCEL_DEMO_MODE: boolean = import.meta.env.VITE_DEMO_ONLY === "true";
