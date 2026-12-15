/// <reference types="vitest/config" />
import path from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// GitHub Pages serves the site under /<repository>/; the deploy workflow passes that as VITE_BASE.
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  build: {
    rollupOptions: {
      output: {
        // The libraries change far less often than the screens. In files of their own, a new version of the product
        // makes a browser fetch the screens again, not the libraries it already holds.
        manualChunks(id) {
          if (!id.includes("/node_modules/")) return undefined;
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "react";
          if (/\/node_modules\/(react-router|@tanstack|i18next|react-i18next|@radix-ui|@floating-ui|sonner|cmdk|react-remove-scroll|tailwind-merge|clsx|class-variance-authority)\//.test(id)) return "libraries";
          return undefined;
        },
      },
    },
  },
  // `npm run dev:live`: the screens talk to the real server, as if both were one site
  server: { proxy: { "/api": process.env.API_TARGET ?? "http://127.0.0.1:8787" } },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    // whole screens are rendered and clicked through; on a busy CI machine that can take a while
    testTimeout: 20_000,
  },
});
