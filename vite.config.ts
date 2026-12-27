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
  // `npm run dev:live`: the screens talk to a real server, as if both were one site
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
