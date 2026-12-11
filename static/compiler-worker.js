import { compile } from "./vendor/browsercc/index.js";
import {
  ConsoleStdout,
  File,
  OpenFile,
  WASI
} from "./vendor/wasi/index.js";

const decoder = new TextDecoder();
const MAX_OUTPUT_BYTES = 1024 * 1024;

self.addEventListener("message", async ({ data }) => {
  const { source, standard, optimization, stdin } = data;
  const flags = [
    optimization,
    "-Wall",
    "-Wextra",
    `-std=${standard}`,
    "-fno-exceptions"
  ];

  try {
    self.postMessage({ type: "status", message: "Clang 正在编译…" });
    const { module, compileOutput } = await compile({
      source,
      fileName: "main.cpp",
      flags
    });
    if (!module) {
      self.postMessage({
        type: "error",
        message: "编译失败",
        diagnostics: compileOutput
      });
      return;
    }

    self.postMessage({ type: "status", message: "程序正在 WebAssembly 沙箱中运行…" });
    const stdout = [];
    const stderr = [];
    let outputBytes = 0;
    const collect = chunks => data => {
      const available = MAX_OUTPUT_BYTES - outputBytes;
      if (available <= 0) return;
      const chunk = data.subarray(0, available).slice();
      chunks.push(chunk);
      outputBytes += chunk.length;
    };
    const input = new TextEncoder().encode(stdin);
    const wasi = new WASI([], [], [
      new OpenFile(new File(input)),
      new ConsoleStdout(collect(stdout)),
      new ConsoleStdout(collect(stderr))
    ]);
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport
    });
    const exitCode = wasi.start(instance);
    const decode = chunks => {
      const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
      const bytes = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      return decoder.decode(bytes);
    };
    const suffix = outputBytes === MAX_OUTPUT_BYTES ? "\n[输出超过 1 MB，已截断]" : "";
    self.postMessage({
      type: "result",
      diagnostics: compileOutput,
      stdout: decode(stdout) + suffix,
      stderr: decode(stderr),
      exitCode
    });
  } catch (error) {
    self.postMessage({
      type: "error",
      message: error instanceof Error ? error.message : String(error)
    });
  }
});
