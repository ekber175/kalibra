import { createRequire } from "node:module";
import type { NextConfig } from "next";

const require = createRequire(import.meta.url);

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  webpack(config) {
    const tailwindLoader = require.resolve("@tailwindcss/turbopack");
    for (const rule of config.module?.rules ?? []) {
      if (!rule || typeof rule !== "object" || !Array.isArray(rule.oneOf)) {
        continue;
      }
      for (const oneOfRule of rule.oneOf) {
        if (
          !oneOfRule ||
          typeof oneOfRule !== "object" ||
          !Array.isArray(oneOfRule.use)
        ) {
          continue;
        }
        const usesPostcss = oneOfRule.use.some(
          (u: unknown) =>
            typeof u === "object" &&
            u !== null &&
            "loader" in u &&
            typeof (u as { loader?: unknown }).loader === "string" &&
            (u as { loader: string }).loader.includes("postcss-loader")
        );
        if (usesPostcss) {
          oneOfRule.use.push({ loader: tailwindLoader });
        }
      }
    }
    return config;
  },
};

export default nextConfig;
