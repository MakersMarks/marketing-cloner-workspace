import type { NextConfig } from "next";

// Hostnames (no protocol) that may load dev resources from another origin, comma separated.
// Next blocks the HMR client from an unlisted origin during `next dev`, and the page then
// never hydrates: it renders but no click works. Set this to the proxy host when previewing.
const devOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  // ffmpeg-static resolves its binary relative to __dirname, which bundling rewrites.
  serverExternalPackages: ["ffmpeg-static", "@resvg/resvg-js"],
  // Never trace the live data folder or local copies into the build: a deploy must not
  // carry a database file with it and overwrite the one on the server.
  outputFileTracingExcludes: {
    "*": [".data/**", "work/**", "shots/**", "live-db/**", "*.db", "*.db-wal", "*.db-shm"],
  },
  ...(devOrigins.length > 0 ? { allowedDevOrigins: devOrigins } : {}),
};

export default nextConfig;
