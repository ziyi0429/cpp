const source = document.getElementById("source");
const assembly = document.getElementById("assembly");
const result = document.getElementById("result");
const run = document.getElementById("run");

source.value = `int sum(int n) {
    int result = 0;
    int i = 1;
    while (i <= n) {
        result = result + i;
        i = i + 1;
    }
    return result;
}

int main() {
    return sum(10);
}
`;

run.addEventListener("click", async () => {
  run.disabled = true;
  result.textContent = "正在编译并运行…";
  assembly.value = "";

  try {
    const response = await fetch("/api/compile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: source.value })
    });
    const data = await response.json();

    assembly.value = data.assembly || "";
    if (!data.ok) {
      result.textContent = `${data.stage ? data.stage + ": " : ""}${data.error || "Compilation failed."}`;
      return;
    }

    const parts = [];
    if (data.stdout) parts.push(`stdout:\n${data.stdout}`);
    if (data.stderr) parts.push(`stderr:\n${data.stderr}`);
    parts.push(`exit code: ${data.exit_code}`);
    result.textContent = parts.join("\n\n");
  } catch (error) {
    result.textContent = `网络或服务器错误：${error.message}`;
  } finally {
    run.disabled = false;
  }
});
