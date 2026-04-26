import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [
    solid(),
    cloudflare(),
  ],
  resolve: {
    alias: {
      "~": "/src",
    },
  },
  server: {
    proxy: {
      // dev-only: route /ingester/* to the local TTB ingester service
      // started via `npm run ingest:ttb` (default port 8788).
      "/ingester": {
        target: process.env.TTB_INGESTER_URL ?? "http://localhost:8788",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/ingester/, ""),
      },
    },
  },
});
