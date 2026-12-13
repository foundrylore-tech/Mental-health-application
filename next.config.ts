import type { NextConfig } from "next";

// Load Worker bindings for `next dev` when local Hyperdrive config is available, without initializing Wrangler in Node-only environments or production builds.
if (process.env.NODE_ENV === "development" && process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE) {
  import("@opennextjs/cloudflare")
    .then((adapter) => adapter.initOpenNextCloudflareForDev())
    .catch(() => {});
}

const nextConfig: NextConfig = {};
export default nextConfig;
