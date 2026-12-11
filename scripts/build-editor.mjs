import { build } from "esbuild";
import { mkdir } from "node:fs/promises";

await mkdir("static/vendor", { recursive: true });
await build({
  entryPoints: ["static/editor-entry.js"],
  bundle: true,
  format: "esm",
  outfile: "static/vendor/editor.js",
  minify: true,
  sourcemap: false
});
