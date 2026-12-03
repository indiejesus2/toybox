import type { MetadataRoute } from "next";

// No service worker on purpose: family data must never be stored on the device.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Toybox",
    short_name: "Toybox",
    description: "See what they have. Plan what to give.",
    start_url: "/families",
    display: "standalone",
    theme_color: "#78350f",
    background_color: "#fffbeb",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
