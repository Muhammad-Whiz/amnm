import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Type safety is enforced — build fails on any TS error (0% error policy)
  typescript: {
    ignoreBuildErrors: false,
  },
  reactStrictMode: false,
};

export default nextConfig;
