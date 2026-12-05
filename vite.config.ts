import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { APP_DESCRIPTION, APP_NAME } from "./src/lib/wording";

export default defineConfig({
  base: "/lernkonto/",
  plugins: [
    react(),
    // App-Name kommt aus src/lib/wording.ts (index.html: %APP_NAME%)
    { name: "app-name", transformIndexHtml: (html: string) => html.split("%APP_NAME%").join(APP_NAME) },
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon-192.png", "apple-touch-icon-180.png", "sigma-brain-logo.png"],
      manifest: {
        name: APP_NAME,
        short_name: APP_NAME,
        description: APP_DESCRIPTION,
        lang: "de",
        start_url: "/lernkonto/",
        scope: "/lernkonto/",
        display: "standalone",
        // passend zum Symbol (Hintergrund des gelieferten Symbolsatzes)
        background_color: "#F6F3EA",
        theme_color: "#F6F3EA",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallback: "/lernkonto/index.html",
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        runtimeCaching: [],
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 800 },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
