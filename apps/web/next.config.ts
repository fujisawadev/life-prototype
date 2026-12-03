import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@cp/core"],
  serverExternalPackages: ["pg"],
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
