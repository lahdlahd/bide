import type { MetadataRoute } from "next";

// Lets people add Bide to their home screen. On iPhone, Web Push only works
// for a site added to the home screen.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Bide: wait before you buy",
    short_name: "Bide",
    start_url: "/app",
    display: "standalone",
    background_color: "#0d1117",
    theme_color: "#0d1117",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
