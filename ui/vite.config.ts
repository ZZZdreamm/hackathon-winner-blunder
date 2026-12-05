/// <reference types="vitest/config" />
import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

/** Adres odbiornika (osoba B) albo makiety `npm run mock`. */
const odbiornik = process.env.ODBIORNIK ?? "localhost:3000";

const proxy: Record<string, ProxyOptions> = {
  "/api": { target: `http://${odbiornik}`, changeOrigin: true },
  "/ui": { target: `ws://${odbiornik}`, ws: true, changeOrigin: true },
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy,
    // pliki mapy leżą poza ui/ — w ../data
    fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] },
  },
  preview: { port: 4173, proxy },
  build: {
    rollupOptions: {
      input: {
        sztab: fileURLToPath(new URL("index.html", import.meta.url)),
        ekipa: fileURLToPath(new URL("ekipa/index.html", import.meta.url)),
      },
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    setupFiles: ["tests/setup.ts"],
  },
});
