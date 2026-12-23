import os from "node:os";
import type { NextConfig } from "next";

/** Every non-internal IPv4 this machine is reachable on (LAN phone testing). */
function localNetworkHosts(): string[] {
  return Object.values(os.networkInterfaces())
    .flatMap((iface) => iface ?? [])
    .filter((net) => net.family === "IPv4" && !net.internal)
    .map((net) => net.address);
}

const nextConfig: NextConfig = {
  // Next's proxy gives up after 30 s by default ("socket hang up"); the first measurement after a restart loads the vision models and takes longer.
  experimental: { proxyTimeout: 300_000 },
  allowedDevOrigins: [
    ...localNetworkHosts(),
    "192.168.0.0/16",
    "10.0.0.0/8",
    "172.16.0.0/12",
    "*.ngrok-free.app",
    "*.ngrok-free.dev",
    "*.ngrok.app",
    "*.ngrok.io",
    "*.trycloudflare.com",
  ],
  // Measurement service (onehand-service/, `npm run onehand`). Only the public flow is proxied.
  // The admin/config/dashboard endpoints are deliberately NOT proxied: the service trusts
  // requests from localhost, and through this proxy every visitor would look local.
  async rewrites() {
    const service = (process.env.ONEHAND_SERVICE_URL || "http://127.0.0.1:4185").replace(/\/$/, "");
    return [
      { source: "/api/inspect", destination: `${service}/api/inspect` },
      { source: "/api/session", destination: `${service}/api/session` },
      { source: "/api/session/:path*", destination: `${service}/api/session/:path*` },
      { source: "/api/link", destination: `${service}/api/link` },
      { source: "/api/link/:code", destination: `${service}/api/link/:code` },
    ];
  },
  serverExternalPackages: ["@huggingface/transformers", "sharp", "onnxruntime-node"],
  webpack: (config, { isServer }) => {
    // The sizing service writes test photos and logs inside this project (onehand-service/data).
    // Next's dev watcher treated every written file as a change and hot-updated the open pages (/m on the phone):
    // that was the "auto refresh" after scanning the QR code. These folders are not part of the app, so ignore them.
    config.watchOptions = {
      ...config.watchOptions,
      ignored: /(^|[\\/])(\.git|\.next|node_modules|checkpoints|outputs|Claude outputs|KB|velio|onehand-service[\\/]data)([\\/]|$)/,
    };
    if (!isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        sharp$: false,
        "onnxruntime-node$": false,
      };
    }
    // MediaPipe's bundle uses a dynamic require webpack can't statically
    // resolve — harmless, but it spams "Critical dependency" warnings.
    config.ignoreWarnings = [
      ...(config.ignoreWarnings ?? []),
      { module: /@mediapipe[\\/]tasks-vision/ },
    ];
    return config;
  },
};

export default nextConfig;
