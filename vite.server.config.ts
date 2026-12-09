import { builtinModules } from "node:module";
import { defineConfig } from "vite";

const nodeExternals = [
  ...builtinModules,
  ...builtinModules.map((mod) => `node:${mod}`),
];

export default defineConfig({
  ssr: {
    noExternal: true,
    target: "node",
  },
  build: {
    ssr: "server/index.ts",
    outDir: "server-dist",
    emptyOutDir: true,
    target: "node24",
    rollupOptions: {
      external: nodeExternals,
      output: {
        format: "es",
        entryFileNames: "index.mjs",
      },
    },
  },
});
