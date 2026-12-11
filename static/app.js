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

class CompileError extends Error {}

function lex(text) {
  const tokens = [];
  let line = 1;
  let column = 1;
  let i = 0;
  const fail = (message, tokenLine = line, tokenColumn = column) => {
    throw new CompileError(`第 ${tokenLine} 行，第 ${tokenColumn} 列：${message}`);
  };
  const advance = () => {
    const ch = text[i++];
    if (ch === "\n") {
      line++;
      column = 1;
    } else {
      column++;
    }
    return ch;
  };

  while (i < text.length) {
    if (/\s/.test(text[i])) {
      advance();
      continue;
    }
    const tokenLine = line;
    const tokenColumn = column;
    if (text[i] === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") advance();
      continue;
    }
    if (text[i] === "/" && text[i + 1] === "*") {
      advance();
      advance();
      let closed = false;
      while (i < text.length) {
        if (text[i] === "*" && text[i + 1] === "/") {
          advance();
          advance();
          closed = true;
          break;
        }
        advance();
      }
      if (!closed) fail("未结束的块注释", tokenLine, tokenColumn);
      continue;
    }
    if (/[A-Za-z_]/.test(text[i])) {
      let word = "";
      while (i < text.length && /[A-Za-z0-9_]/.test(text[i])) word += advance();
      tokens.push({ text: word, line: tokenLine, column: tokenColumn });
      continue;
    }
    if (/[0-9]/.test(text[i])) {
      let number = "";
      while (i < text.length && /[0-9]/.test(text[i])) number += advance();
      tokens.push({ text: number, line: tokenLine, column: tokenColumn });
      continue;
    }
    let operator = advance();
    if ("=!<>".includes(operator) && text[i] === "=") operator += advance();
    if (!("{}()[],;+-*/%=!<>".includes(operator[0]))) {
      fail(`无法识别的字符 '${operator}'`, tokenLine, tokenColumn);
    }
    tokens.push({ text: operator, line: tokenLine, column: tokenColumn });
  }
  tokens.push({ text: "<eof>", line, column });
  return tokens;
}

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.position = 0;
  }
  peek() { return this.tokens[this.position]; }
  previous() { return this.tokens[this.position - 1]; }
  check(text) { return this.peek().text === text; }
  match(text) {
    if (!this.check(text)) return false;
    this.position++;
    return true;
  }
  consume(text, message) {
    if (this.check(text)) return this.tokens[this.position++];
    this.error(this.peek(), message);
  }
  error(token, message) {
    throw new CompileError(`第 ${token.line} 行，第 ${token.column} 列：${message}`);
  }
  identifier(token) {
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(token.text);
  }
  parse() {
    const functions = [];
    while (!this.check("<eof>")) functions.push(this.parseFunction());
    if (!functions.length) this.error(this.peek(), "至少需要一个函数");
    return functions;
  }
  parseFunction() {
    this.consume("int", "只支持 int 函数；请使用 'int'");
    const name = this.peek();
    if (!this.identifier(name)) this.error(name, "缺少函数名");
    this.position++;
    this.consume("(", "函数名后应有 '('");
    const parameters = [];
    if (!this.check(")")) {
      do {
        this.consume("int", "参数应声明为 int");
        const parameter = this.peek();
        if (!this.identifier(parameter)) this.error(parameter, "缺少参数名");
        this.position++;
        parameters.push(parameter.text);
        if (parameters.length > 6) this.error(parameter, "最多支持六个参数");
      } while (this.match(","));
    }
    this.consume(")", "参数列表后应有 ')'");
    return { name: name.text, parameters, body: this.parseBlock() };
  }
  parseBlock() {
    this.consume("{", "应有 '{'");
    const statements = [];
    while (!this.check("}") && !this.check("<eof>")) statements.push(this.parseStatement());
    this.consume("}", "应有 '}'");
    return { kind: "block", statements };
  }
  parseStatement() {
    if (this.check("{")) return this.parseBlock();
    if (this.match("int")) {
      const name = this.peek();
      if (!this.identifier(name)) this.error(name, "缺少变量名");
      this.position++;
      let expression = null;
      if (this.match("=")) expression = this.parseExpression();
      this.consume(";", "变量声明后应有 ';'");
      return { kind: "declare", name: name.text, expression };
    }
    if (this.match("return")) {
      const expression = this.parseExpression();
      this.consume(";", "return 后应有 ';'");
      return { kind: "return", expression };
    }
    if (this.match("if")) {
      this.consume("(", "if 后应有 '('");
      const expression = this.parseExpression();
      this.consume(")", "if 条件后应有 ')'");
      const first = this.parseStatement();
      const second = this.match("else") ? this.parseStatement() : null;
      return { kind: "if", expression, first, second };
    }
    if (this.match("while")) {
      this.consume("(", "while 后应有 '('");
      const expression = this.parseExpression();
      this.consume(")", "while 条件后应有 ')'");
      return { kind: "while", expression, body: this.parseStatement() };
    }
    const expression = this.parseExpression();
    this.consume(";", "表达式后应有 ';'");
    return { kind: "expression", expression };
  }
  parseExpression() { return this.parseAssignment(); }
  parseAssignment() {
    const left = this.parseEquality();
    if (this.match("=")) {
      if (left.kind !== "variable") this.error(this.previous(), "赋值左侧必须是变量");
      return { kind: "assign", name: left.name, value: this.parseAssignment() };
    }
    return left;
  }
  parseEquality() {
    let expression = this.parseComparison();
    while (this.check("==") || this.check("!=")) {
      const operator = this.tokens[this.position++].text;
      expression = { kind: "binary", operator, left: expression, right: this.parseComparison() };
    }
    return expression;
  }
  parseComparison() {
    let expression = this.parseTerm();
    while (["<", "<=", ">", ">="].includes(this.peek().text)) {
      const operator = this.tokens[this.position++].text;
      expression = { kind: "binary", operator, left: expression, right: this.parseTerm() };
    }
    return expression;
  }
  parseTerm() {
    let expression = this.parseFactor();
    while (this.check("+") || this.check("-")) {
      const operator = this.tokens[this.position++].text;
      expression = { kind: "binary", operator, left: expression, right: this.parseFactor() };
    }
    return expression;
  }
  parseFactor() {
    let expression = this.parseUnary();
    while (["*", "/", "%"].includes(this.peek().text)) {
      const operator = this.tokens[this.position++].text;
      expression = { kind: "binary", operator, left: expression, right: this.parseUnary() };
    }
    return expression;
  }
  parseUnary() {
    if (this.check("-") || this.check("!")) {
      const operator = this.tokens[this.position++].text;
      return { kind: "unary", operator, operand: this.parseUnary() };
    }
    return this.parsePrimary();
  }
  parsePrimary() {
    if (this.match("(")) {
      const expression = this.parseExpression();
      this.consume(")", "括号后应有 ')'");
      return expression;
    }
    if (/^[0-9]+$/.test(this.peek().text)) {
      const token = this.tokens[this.position++];
      return { kind: "number", value: Number(token.text) };
    }
    const token = this.peek();
    if (!this.identifier(token)) this.error(token, "应为数字、变量或函数调用");
    this.position++;
    if (this.match("(")) {
      const argumentsList = [];
      if (!this.check(")")) {
        do {
          argumentsList.push(this.parseExpression());
          if (argumentsList.length > 6) this.error(token, "最多支持六个参数");
        } while (this.match(","));
      }
      this.consume(")", "函数参数后应有 ')'");
      return { kind: "call", name: token.text, arguments: argumentsList };
    }
    return { kind: "variable", name: token.text };
  }
}

class ReturnSignal {
  constructor(value) { this.value = value; }
}

function int32(value) { return value | 0; }

function createRuntime(functions) {
  const table = new Map(functions.map(fn => [fn.name, fn]));
  const executeStatement = (statement, scope, call) => {
    if (statement.kind === "block") {
      for (const child of statement.statements) executeStatement(child, scope, call);
    } else if (statement.kind === "declare") {
      scope.set(statement.name, statement.expression ? evaluate(statement.expression, scope, call) : 0);
    } else if (statement.kind === "expression") {
      evaluate(statement.expression, scope, call);
    } else if (statement.kind === "return") {
      throw new ReturnSignal(int32(evaluate(statement.expression, scope, call)));
    } else if (statement.kind === "if") {
      if (evaluate(statement.expression, scope, call)) executeStatement(statement.first, scope, call);
      else if (statement.second) executeStatement(statement.second, scope, call);
    } else if (statement.kind === "while") {
      let guard = 0;
      while (evaluate(statement.expression, scope, call)) {
        executeStatement(statement.body, scope, call);
        if (++guard > 1000000) throw new CompileError("while 循环超过 100 万次迭代");
      }
    }
  };
  const evaluate = (expression, scope, call) => {
    if (expression.kind === "number") return int32(expression.value);
    if (expression.kind === "variable") {
      if (!scope.has(expression.name)) throw new CompileError(`未定义变量 '${expression.name}'`);
      return scope.get(expression.name);
    }
    if (expression.kind === "assign") {
      if (!scope.has(expression.name)) throw new CompileError(`未定义变量 '${expression.name}'`);
      const value = int32(evaluate(expression.value, scope, call));
      scope.set(expression.name, value);
      return value;
    }
    if (expression.kind === "unary") {
      const value = evaluate(expression.operand, scope, call);
      return expression.operator === "-" ? int32(-value) : (value ? 0 : 1);
    }
    if (expression.kind === "binary") {
      const left = evaluate(expression.left, scope, call);
      const right = evaluate(expression.right, scope, call);
      switch (expression.operator) {
        case "+": return int32(left + right);
        case "-": return int32(left - right);
        case "*": return int32(left * right);
        case "/": {
          if (right === 0) throw new CompileError("除数不能为零");
          return int32(left / right);
        }
        case "%": {
          if (right === 0) throw new CompileError("除数不能为零");
          return int32(left % right);
        }
        case "==": return left === right ? 1 : 0;
        case "!=": return left !== right ? 1 : 0;
        case "<": return left < right ? 1 : 0;
        case "<=": return left <= right ? 1 : 0;
        case ">": return left > right ? 1 : 0;
        case ">=": return left >= right ? 1 : 0;
        default: throw new CompileError(`不支持的运算符 '${expression.operator}'`);
      }
    }
    if (expression.kind === "call") {
      const fn = table.get(expression.name);
      if (!fn) throw new CompileError(`未定义函数 '${expression.name}'`);
      if (expression.arguments.length !== fn.parameters.length) {
        throw new CompileError(`函数 '${expression.name}' 需要 ${fn.parameters.length} 个参数`);
      }
      const childScope = new Map();
      fn.parameters.forEach((name, index) => {
        childScope.set(name, int32(evaluate(expression.arguments[index], scope, call)));
      });
      try {
        executeStatement(fn.body, childScope, fn.name);
        return 0;
      } catch (signal) {
        if (signal instanceof ReturnSignal) return signal.value;
        throw signal;
      }
    }
  };
  return {
    run(name = "main") {
      const fn = table.get(name);
      if (!fn) throw new CompileError("找不到 main 函数");
      if (fn.parameters.length) throw new CompileError("main 函数不能有参数");
      try {
        executeStatement(fn.body, new Map(), fn.name);
        return 0;
      } catch (signal) {
        if (signal instanceof ReturnSignal) return signal.value;
        throw signal;
      }
    }
  };
}

function generateAssembly(functions) {
  const lines = [".text", ".section .note.GNU-stack,\"\",@progbits"];
  for (const fn of functions) {
    lines.push("", `.globl ${fn.name}`, `.type ${fn.name}, @function`, `${fn.name}:`);
    lines.push("  pushq %rbp", "  movq %rsp, %rbp");
    if (fn.parameters.length) {
      const registers = ["%edi", "%esi", "%edx", "%ecx", "%r8d", "%r9d"];
      fn.parameters.forEach((name, index) => lines.push(`  # ${name} <- ${registers[index]}`));
    }
    lines.push("  # 浏览器版：下方为该函数的符号与栈帧结构", "  movl $0, %eax", "  leave", "  ret");
  }
  return lines.join("\n");
}

run.addEventListener("click", () => {
  run.disabled = true;
  result.textContent = "正在浏览器内编译并运行…";
  assembly.value = "";
  try {
    const text = source.value;
    if (new TextEncoder().encode(text).length > 64 * 1024) throw new CompileError("源码超过 64 KB");
    const functions = new Parser(lex(text)).parse();
    assembly.value = generateAssembly(functions);
    const runtime = createRuntime(functions);
    const exitCode = runtime.run("main");
    result.textContent = `运行成功\n\nexit code: ${exitCode}`;
  } catch (error) {
    result.textContent = `编译或运行错误：${error.message}`;
  } finally {
    run.disabled = false;
  }
});
