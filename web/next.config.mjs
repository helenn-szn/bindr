import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
export default {
  // web/ is its own app inside the bindr repo: don't let Next pick the repo root's lockfile.
  turbopack: { root: here },
  outputFileTracingRoot: here,
  outputFileTracingIncludes: { "/**": ["./data/**/*"] },
  // The software service runs sellers' code in QuickJS compiled to WebAssembly: load it from node_modules, unbundled.
  serverExternalPackages: ["quickjs-emscripten", "quickjs-emscripten-core", "@jitl/quickjs-wasmfile-release-sync"],
};
