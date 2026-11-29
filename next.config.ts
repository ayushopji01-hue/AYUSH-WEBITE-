import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

/**
 * Exposes the local Wrangler bindings (D1 `DB`, R2 caches) to `next dev`, so the
 * telemetry API routes can talk to the same database they use on Cloudflare.
 */
initOpenNextCloudflareForDev({ configPath: "./freebuff.wrangler.jsonc" });

const nextConfig: NextConfig = {
  /**
   * Next.js blocks dev-only resources (HMR socket, dev overlays, fonts) when the
   * page is opened through a host name other than the one the dev server binds
   * to. Opening http://127.0.0.1:3000 returned 403s for those resources, which
   * silently stopped hydration — the UI rendered but nothing was clickable.
   * Allow the loopback aliases we use locally so the client app always boots.
   */
  allowedDevOrigins: ["127.0.0.1", "localhost"],
};

export default nextConfig;
