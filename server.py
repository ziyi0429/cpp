import os
import resource
import secrets
import subprocess
import tempfile
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

app = Flask(__name__, static_folder="static", static_url_path="")
COMPILER = Path("/app/tinycpp")
MAX_SOURCE_BYTES = 64 * 1024


def limits():
    resource.setrlimit(resource.RLIMIT_CPU, (5, 5))
    resource.setrlimit(resource.RLIMIT_FSIZE, (2 * 1024 * 1024, 2 * 1024 * 1024))


@app.get("/")
def index():
    return send_from_directory(app.static_folder, "index.html")


@app.post("/api/compile")
def compile_source():
    data = request.get_json(silent=True) or {}
    source = data.get("source", "")
    if not isinstance(source, str):
        return jsonify(ok=False, error="Source must be text."), 400
    if len(source.encode("utf-8")) > MAX_SOURCE_BYTES:
        return jsonify(ok=False, error="Source exceeds 64 KB."), 413

    run_id = secrets.token_hex(8)
    with tempfile.TemporaryDirectory(prefix="tinycpp-") as directory:
        directory = Path(directory)
        source_file = directory / f"{run_id}.cpp"
        assembly_file = directory / f"{run_id}.s"
        binary_file = directory / f"{run_id}"
        source_file.write_text(source, encoding="utf-8")

        compile_result = subprocess.run(
            [str(COMPILER), str(source_file), "-o", str(assembly_file)],
            capture_output=True,
            text=True,
            timeout=5,
            preexec_fn=limits,
        )

        if compile_result.returncode != 0:
            return jsonify(
                ok=False,
                stage="compile",
                error=compile_result.stderr.strip() or "Compilation failed.",
            )

        assembly = assembly_file.read_text(encoding="utf-8", errors="replace")
        link_result = subprocess.run(
            ["cc", "-no-pie", str(assembly_file), "-o", str(binary_file)],
            capture_output=True,
            text=True,
            timeout=5,
            preexec_fn=limits,
            cwd=directory,
        )

        if link_result.returncode != 0:
            return jsonify(
                ok=False,
                stage="link",
                assembly=assembly,
                error=(link_result.stderr or link_result.stdout).strip(),
            )

        run_result = subprocess.run(
            [str(binary_file)],
            capture_output=True,
            text=True,
            timeout=5,
            preexec_fn=limits,
            cwd=directory,
        )

        exit_code = run_result.returncode
        if exit_code > 127:
            exit_code = 128 - (256 - exit_code)

        return jsonify(
            ok=True,
            assembly=assembly,
            stdout=run_result.stdout,
            stderr=run_result.stderr,
            exit_code=exit_code,
        )


@app.get("/api/health")
def health():
    return jsonify(ok=True)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", "10000")))
