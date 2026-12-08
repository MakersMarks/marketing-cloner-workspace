import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  // ffmpeg-static resolves its binary relative to __dirname, which bundling rewrites.
  serverExternalPackages: ["ffmpeg-static"],
};

export default nextConfig;
