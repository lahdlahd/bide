import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: { unoptimized: true },
  // Pin the project root to this folder, so a stray package-lock.json higher up
  // (for example in your home folder) isn't mistaken for the workspace root.
  turbopack: { root: process.cwd() },
  // Old links (notifications sent before the new layout, shared links) still work.
  async redirects() {
    return [
      { source: "/watch/:id", destination: "/app/bide/:id", permanent: false },
      { source: "/token/:mint", destination: "/app/token/:mint", permanent: false },
      { source: "/history", destination: "/app/history", permanent: false },
    ];
  },
  // Security headers on every page and API answer. frame-ancestors stops other
  // sites showing Bide in a frame (clickjacking a wallet app); the rest are
  // standard hardening that doesn't change how the app works.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
