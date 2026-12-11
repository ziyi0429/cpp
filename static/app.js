import { createCppEditor } from "./vendor/editor.js";

const standard = document.getElementById("standard");
const optimization = document.getElementById("optimization");
const stdin = document.getElementById("stdin");
const diagnostics = document.getElementById("diagnostics");
const result = document.getElementById("result");
const run = document.getElementById("run");
const compilerWorkerUrl = new URL("compiler-worker.js", import.meta.url);

const sourceEditor = createCppEditor(document.getElementById("source-editor"), `#include <iostream>
#include <vector>
#include <numeric>

int main() {
    std::vector<int> numbers{1, 2, 3, 4, 5};
    std::cout << "sum = "
              << std::accumulate(numbers.begin(), numbers.end(), 0)
              << '\\n';
    return 0;
}
`);

run.addEventListener("click", () => {
  const sourceText = sourceEditor.state.doc.toString();
  if (new TextEncoder().encode(sourceText).length > 1024 * 1024) {
    result.textContent = "源码不能超过 1 MB。";
    return;
  }

  run.disabled = true;
  diagnostics.value = "";
  result.textContent = "正在启动本地 Clang WebAssembly 工具链…首次加载需要下载约 100 MB。";

  const worker = new Worker(compilerWorkerUrl, {
    type: "module"
  });
  let finished = false;
  const timeout = setTimeout(() => {
    worker.terminate();
    finish();
    result.textContent = "编译或运行超过 180 秒，已停止。";
  }, 180000);

  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    worker.terminate();
    run.disabled = false;
  }

  worker.addEventListener("message", ({ data }) => {
    if (data.type === "status") {
      result.textContent = data.message;
    } else if (data.type === "result") {
      diagnostics.value = data.diagnostics || "";
      result.textContent = [
        data.stdout ? `stdout:\n${data.stdout}` : "",
        data.stderr ? `stderr:\n${data.stderr}` : "",
        `exit code: ${data.exitCode}`
      ].filter(Boolean).join("\n\n");
      finish();
    } else if (data.type === "error") {
      diagnostics.value = data.diagnostics || "";
      result.textContent = `错误：${data.message}`;
      finish();
    }
  });
  worker.addEventListener("error", event => {
    result.textContent = `编译器启动失败：${event.message}`;
    finish();
  });
  worker.postMessage({
    source: sourceText,
    standard: standard.value,
    optimization: optimization.value,
    stdin: stdin.value
  });
});
