import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: { unoptimized: true },
  // Pin the project root to this folder, so a stray package-lock.json higher up
  // (for example in your home folder) isn't mistaken for the workspace root.
  turbopack: { root: process.cwd() },
};

export default nextConfig;
