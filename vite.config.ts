import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function stripDemoAssetsInProd(): Plugin {
  let isBuild = false;
  let outDir = "dist";
  return {
    name: "strip-demo-assets-in-prod",
    configResolved(resolved) {
      isBuild = resolved.command === "build";
      outDir = resolved.build.outDir;
    },
    closeBundle() {
      if (!isBuild || process.env.VITE_DEMO_MODE === "true") return;
      rmSync(resolve(outDir, "demo"), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), stripDemoAssetsInProd()],
  build: {
    sourcemap: false,
    target: "es2022",
  },
});
