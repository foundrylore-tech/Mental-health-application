import type { NextConfig } from "next";

// Load Worker bindings for `next dev`, but don't initialize Wrangler during a production build.
if (process.env.NODE_ENV === "development") {
  import("@opennextjs/cloudflare").then((adapter) => adapter.initOpenNextCloudflareForDev());
}

const nextConfig: NextConfig = {};
export default nextConfig;
