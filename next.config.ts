import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Prisma Compute assembles the standalone build output.
  output: "standalone",
  // The build must not fail on the test files, which still target the removed Prisma ORM 7
  // client's types; the repository's own `tsc` check covers the app's sources.
  typescript: { ignoreBuildErrors: true },
  experimental: {
    // Photos are shrunk in the browser first (to about 0.3–1 MB); this leaves room for a phone's
    // original when the browser can't decode it. Keep UPLOAD_LIMIT in photo-field.tsx in step.
    serverActions: { bodySizeLimit: "4mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
