# tinycpp

`tinycpp` is a small, self-contained educational compiler written in C++. It compiles a deliberately limited C++-like language directly to GNU-style x86-64 assembly for Linux (System V ABI). It does not call any external APIs or download dependencies. The assembler and linker are only needed if you want to turn its generated assembly into an executable.

## Build

```sh
cmake -S . -B build
cmake --build build
```

Or compile the single source file with any C++17 compiler:

```sh
c++ -std=c++17 -O2 -Wall -Wextra -pedantic src/main.cpp -o tinycpp
```

## Use

```sh
./build/tinycpp example.cpp -o example.s
cc -no-pie example.s -o example
./example
```

With no `-o` option, assembly is written to standard output. Compiler errors go to standard error and return a non-zero status.

## Supported language

- `int` functions, with up to six integer parameters
- integer literals, local `int` variables and assignments
- `+`, `-`, `*`, `/`, `%`, unary `-` and `!`
- `==`, `!=`, `<`, `<=`, `>` and `>=`
- function calls (up to six arguments)
- blocks, `return`, `if`/`else` and `while`
- `//` and `/* ... */` comments

Example:

```cpp
int sum(int n) {
    int result = 0;
    int i = 1;
    while (i <= n) {
        result = result + i;
        i = i + 1;
    }
    return result;
}

int main() {
    return sum(10); // process exit status is 55
}
```

This is a teaching compiler, not a standards-compliant C++ implementation. It currently targets x86-64 Linux and emits AT&T syntax assembly; it does not support classes, templates, pointers, floating-point values, strings, global variables, or C++ name mangling.

## Browser version

The `static/` directory is a standalone browser implementation. It performs lexing,
parsing, interpretation and assembly-preview generation locally; it does not call
any API or require a backend.

GitHub Pages deploys `static/` automatically through
`.github/workflows/pages.yml`.
