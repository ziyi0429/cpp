#include <cctype>
#include <cerrno>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace {

struct CompileError : std::runtime_error {
    using std::runtime_error::runtime_error;
};

struct Token {
    std::string text;
    int line;
    int column;
};

class Lexer {
public:
    explicit Lexer(std::string source) : source_(std::move(source)) {}

    std::vector<Token> run() {
        std::vector<Token> tokens;
        while (!at_end()) {
            if (std::isspace(static_cast<unsigned char>(peek()))) {
                advance();
                continue;
            }
            const int line = line_;
            const int column = column_;
            if (peek() == '/' && peek_next() == '/') {
                while (!at_end() && peek() != '\n') advance();
                continue;
            }
            if (peek() == '/' && peek_next() == '*') {
                advance(); advance();
                bool closed = false;
                while (!at_end()) {
                    if (peek() == '*' && peek_next() == '/') {
                        advance(); advance(); closed = true; break;
                    }
                    advance();
                }
                if (!closed) fail(line, column, "unterminated block comment");
                continue;
            }
            if (std::isalpha(static_cast<unsigned char>(peek())) || peek() == '_') {
                std::string text;
                while (std::isalnum(static_cast<unsigned char>(peek())) || peek() == '_')
                    text += advance();
                tokens.push_back({text, line, column});
                continue;
            }
            if (std::isdigit(static_cast<unsigned char>(peek()))) {
                std::string text;
                while (std::isdigit(static_cast<unsigned char>(peek()))) text += advance();
                tokens.push_back({text, line, column});
                continue;
            }
            std::string op(1, advance());
            if ((op == "=" || op == "!" || op == "<" || op == ">") && peek() == '=')
                op += advance();
            if (std::string("{}()[],;+-*/%=!<>").find(op[0]) == std::string::npos)
                fail(line, column, "unexpected character '" + op + "'");
            tokens.push_back({op, line, column});
        }
        tokens.push_back({"<eof>", line_, column_});
        return tokens;
    }

private:
    bool at_end() const { return position_ >= source_.size(); }
    char peek() const { return at_end() ? '\0' : source_[position_]; }
    char peek_next() const { return position_ + 1 >= source_.size() ? '\0' : source_[position_ + 1]; }
    char advance() {
        const char c = source_[position_++];
        if (c == '\n') { ++line_; column_ = 1; } else { ++column_; }
        return c;
    }
    [[noreturn]] static void fail(int line, int column, const std::string& message) {
        throw CompileError("line " + std::to_string(line) + ":" + std::to_string(column) + ": " + message);
    }
    std::string source_;
    std::size_t position_ = 0;
    int line_ = 1;
    int column_ = 1;
};

struct Expr {
    enum class Kind { Number, Variable, Unary, Binary, Assign, Call } kind;
    std::string op;
    long long value = 0;
    int slot = 0;
    std::vector<std::unique_ptr<Expr>> children;
};

struct Stmt {
    enum class Kind { Block, Declare, Expression, Return, If, While } kind;
    int slot = 0;
    std::unique_ptr<Expr> expr;
    std::unique_ptr<Stmt> first;
    std::unique_ptr<Stmt> second;
    std::vector<std::unique_ptr<Stmt>> statements;
};

struct Function {
    std::string name;
    std::vector<std::string> parameters;
    std::vector<int> parameter_slots;
    int local_count = 0;
    std::unique_ptr<Stmt> body;
};

class Parser {
public:
    explicit Parser(std::vector<Token> tokens) : tokens_(std::move(tokens)) {}

    std::vector<Function> parse() {
        std::vector<Function> functions;
        while (!check("<eof>")) functions.push_back(parse_function());
        if (functions.empty()) error(peek(), "expected at least one function");
        return functions;
    }

private:
    const Token& peek() const { return tokens_[position_]; }
    const Token& previous() const { return tokens_[position_ - 1]; }
    bool check(const std::string& text) const { return peek().text == text; }
    bool match(const std::string& text) {
        if (!check(text)) return false;
        ++position_;
        return true;
    }
    const Token& consume(const std::string& text, const std::string& message) {
        if (check(text)) return tokens_[position_++];
        error(peek(), message);
    }
    bool identifier(const Token& token) const {
        return !token.text.empty() && (std::isalpha(static_cast<unsigned char>(token.text[0])) || token.text[0] == '_');
    }
    [[noreturn]] void error(const Token& token, const std::string& message) const {
        throw CompileError("line " + std::to_string(token.line) + ":" + std::to_string(token.column) + ": " + message);
    }

    Function parse_function() {
        consume("int", "only int functions are supported; expected 'int'");
        const Token name = peek();
        if (!identifier(name)) error(name, "expected function name");
        ++position_;
        Function function;
        function.name = name.text;
        consume("(", "expected '(' after function name");
        scopes_.clear();
        next_slot_ = 0;
        scopes_.emplace_back();
        if (!check(")")) {
            do {
                consume("int", "expected 'int' before parameter");
                const Token param = peek();
                if (!identifier(param)) error(param, "expected parameter name");
                ++position_;
                if (function.parameters.size() >= 6) error(param, "at most six parameters are supported");
                function.parameters.push_back(param.text);
                function.parameter_slots.push_back(declare_name(param));
            } while (match(","));
        }
        consume(")", "expected ')' after parameters");
        function.body = parse_block(false);
        function.local_count = next_slot_;
        scopes_.clear();
        return function;
    }

    int declare_name(const Token& name) {
        auto& scope = scopes_.back();
        if (scope.find(name.text) != scope.end()) error(name, "duplicate variable '" + name.text + "'");
        const int slot = ++next_slot_;
        scope.emplace(name.text, slot);
        return slot;
    }
    int find_name(const Token& name) const {
        for (auto it = scopes_.rbegin(); it != scopes_.rend(); ++it) {
            const auto found = it->find(name.text);
            if (found != it->end()) return found->second;
        }
        error(name, "unknown variable '" + name.text + "'");
    }

    std::unique_ptr<Stmt> parse_block(bool create_scope = true) {
        consume("{", "expected '{'");
        if (create_scope) scopes_.emplace_back();
        auto block = std::make_unique<Stmt>();
        block->kind = Stmt::Kind::Block;
        while (!check("}") && !check("<eof>")) block->statements.push_back(parse_statement());
        consume("}", "expected '}' after block");
        if (create_scope) scopes_.pop_back();
        return block;
    }

    std::unique_ptr<Stmt> parse_statement() {
        if (check("{")) return parse_block();
        if (match("int")) {
            const Token name = peek();
            if (!identifier(name)) error(name, "expected variable name");
            ++position_;
            const int slot = declare_name(name);
            auto stmt = std::make_unique<Stmt>();
            stmt->kind = Stmt::Kind::Declare;
            stmt->slot = slot;
            if (match("=")) stmt->expr = parse_expression();
            consume(";", "expected ';' after declaration");
            return stmt;
        }
        if (match("return")) {
            auto stmt = std::make_unique<Stmt>();
            stmt->kind = Stmt::Kind::Return;
            stmt->expr = parse_expression();
            consume(";", "expected ';' after return value");
            return stmt;
        }
        if (match("if")) {
            auto stmt = std::make_unique<Stmt>();
            stmt->kind = Stmt::Kind::If;
            consume("(", "expected '(' after if");
            stmt->expr = parse_expression();
            consume(")", "expected ')' after condition");
            stmt->first = parse_statement();
            if (match("else")) stmt->second = parse_statement();
            return stmt;
        }
        if (match("while")) {
            auto stmt = std::make_unique<Stmt>();
            stmt->kind = Stmt::Kind::While;
            consume("(", "expected '(' after while");
            stmt->expr = parse_expression();
            consume(")", "expected ')' after condition");
            stmt->first = parse_statement();
            return stmt;
        }
        auto stmt = std::make_unique<Stmt>();
        stmt->kind = Stmt::Kind::Expression;
        stmt->expr = parse_expression();
        consume(";", "expected ';' after expression");
        return stmt;
    }

    std::unique_ptr<Expr> node(Expr::Kind kind, std::string op = {}) {
        auto expr = std::make_unique<Expr>();
        expr->kind = kind;
        expr->op = std::move(op);
        return expr;
    }
    std::unique_ptr<Expr> parse_expression() { return parse_assignment(); }
    std::unique_ptr<Expr> parse_assignment() {
        auto lhs = parse_equality();
        if (match("=")) {
            if (lhs->kind != Expr::Kind::Variable) error(previous(), "left side of assignment must be a variable");
            auto expr = node(Expr::Kind::Assign, "=");
            expr->slot = lhs->slot;
            expr->children.push_back(parse_assignment());
            return expr;
        }
        return lhs;
    }
    std::unique_ptr<Expr> binary(std::unique_ptr<Expr> lhs, const std::string& op, std::unique_ptr<Expr> rhs) {
        auto expr = node(Expr::Kind::Binary, op);
        expr->children.push_back(std::move(lhs));
        expr->children.push_back(std::move(rhs));
        return expr;
    }
    std::unique_ptr<Expr> parse_equality() {
        auto expr = parse_comparison();
        while (check("==") || check("!=")) { const auto op = tokens_[position_++].text; expr = binary(std::move(expr), op, parse_comparison()); }
        return expr;
    }
    std::unique_ptr<Expr> parse_comparison() {
        auto expr = parse_term();
        while (check("<") || check("<=") || check(">") || check(">=")) { const auto op = tokens_[position_++].text; expr = binary(std::move(expr), op, parse_term()); }
        return expr;
    }
    std::unique_ptr<Expr> parse_term() {
        auto expr = parse_factor();
        while (check("+") || check("-")) { const auto op = tokens_[position_++].text; expr = binary(std::move(expr), op, parse_factor()); }
        return expr;
    }
    std::unique_ptr<Expr> parse_factor() {
        auto expr = parse_unary();
        while (check("*") || check("/") || check("%")) { const auto op = tokens_[position_++].text; expr = binary(std::move(expr), op, parse_unary()); }
        return expr;
    }
    std::unique_ptr<Expr> parse_unary() {
        if (match("-") || match("!")) {
            const std::string op = previous().text;
            auto expr = node(Expr::Kind::Unary, op);
            expr->children.push_back(parse_unary());
            return expr;
        }
        return parse_primary();
    }
    std::unique_ptr<Expr> parse_primary() {
        if (match("(")) {
            auto expr = parse_expression();
            consume(")", "expected ')' after expression");
            return expr;
        }
        const Token token = peek();
        if (!token.text.empty() && std::isdigit(static_cast<unsigned char>(token.text[0]))) {
            ++position_;
            auto expr = node(Expr::Kind::Number);
            errno = 0;
            char* end = nullptr;
            expr->value = std::strtoll(token.text.c_str(), &end, 10);
            if (errno == ERANGE || end == token.text.c_str() || *end != '\0') error(token, "integer literal is out of range");
            return expr;
        }
        if (identifier(token)) {
            ++position_;
            if (match("(")) {
                auto expr = node(Expr::Kind::Call, token.text);
                if (!check(")")) {
                    do {
                        expr->children.push_back(parse_expression());
                        if (expr->children.size() > 6) error(token, "at most six call arguments are supported");
                    } while (match(","));
                }
                consume(")", "expected ')' after function arguments");
                return expr;
            }
            auto expr = node(Expr::Kind::Variable);
            expr->slot = find_name(token);
            return expr;
        }
        error(token, "expected expression");
    }

    std::vector<Token> tokens_;
    std::size_t position_ = 0;
    int next_slot_ = 0;
    std::vector<std::unordered_map<std::string, int>> scopes_;
};

class CodeGenerator {
public:
    explicit CodeGenerator(const std::vector<Function>& functions) : functions_(functions) {}

    std::string generate() {
        out_ << ".text\n";
        for (const auto& function : functions_) emit_function(function);
        out_ << ".section .note.GNU-stack,\"\",@progbits\n";
        return out_.str();
    }

private:
    static int offset(int slot) { return slot * 8; }
    void line(const std::string& text) { out_ << "\t" << text << "\n"; }
    int label() { return next_label_++; }

    void emit_function(const Function& function) {
        current_function_ = function.name;
        return_label_ = label();
        const int frame_size = ((function.local_count * 8 + 15) / 16) * 16;
        out_ << "\n.globl " << function.name << "\n.type " << function.name << ", @function\n";
        out_ << function.name << ":\n";
        line("pushq %rbp");
        line("movq %rsp, %rbp");
        if (frame_size) line("subq $" + std::to_string(frame_size) + ", %rsp");
        static const char* regs[] = {"%rdi", "%rsi", "%rdx", "%rcx", "%r8", "%r9"};
        for (std::size_t i = 0; i < function.parameter_slots.size(); ++i)
            line("movq " + std::string(regs[i]) + ", -" + std::to_string(offset(function.parameter_slots[i])) + "(%rbp)");
        emit_stmt(*function.body);
        line("movq $0, %rax");
        out_ << ".Lret" << return_label_ << ":\n";
        line("leave");
        line("ret");
        out_ << ".size " << function.name << ", .-" << function.name << "\n";
    }

    void emit_stmt(const Stmt& stmt) {
        switch (stmt.kind) {
        case Stmt::Kind::Block:
            for (const auto& child : stmt.statements) emit_stmt(*child);
            break;
        case Stmt::Kind::Declare:
            if (stmt.expr) {
                emit_expr(*stmt.expr);
                line("movq %rax, -" + std::to_string(offset(stmt.slot)) + "(%rbp)");
            } else {
                line("movq $0, -" + std::to_string(offset(stmt.slot)) + "(%rbp)");
            }
            break;
        case Stmt::Kind::Expression:
            emit_expr(*stmt.expr);
            break;
        case Stmt::Kind::Return:
            emit_expr(*stmt.expr);
            out_ << "\tjmp .Lret" << return_label_ << "\n";
            break;
        case Stmt::Kind::If: {
            const int otherwise = label();
            const int done = label();
            emit_expr(*stmt.expr);
            line("cmpq $0, %rax");
            out_ << "\tje .L" << otherwise << "\n";
            emit_stmt(*stmt.first);
            if (stmt.second) {
                out_ << "\tjmp .L" << done << "\n";
                out_ << ".L" << otherwise << ":\n";
                emit_stmt(*stmt.second);
                out_ << ".L" << done << ":\n";
            } else {
                out_ << ".L" << otherwise << ":\n";
            }
            break;
        }
        case Stmt::Kind::While: {
            const int start = label();
            const int done = label();
            out_ << ".L" << start << ":\n";
            emit_expr(*stmt.expr);
            line("cmpq $0, %rax");
            out_ << "\tje .L" << done << "\n";
            emit_stmt(*stmt.first);
            out_ << "\tjmp .L" << start << "\n.L" << done << ":\n";
            break;
        }
        }
    }

    void emit_expr(const Expr& expr) {
        switch (expr.kind) {
        case Expr::Kind::Number:
            line("movabsq $" + std::to_string(expr.value) + ", %rax");
            break;
        case Expr::Kind::Variable:
            line("movq -" + std::to_string(offset(expr.slot)) + "(%rbp), %rax");
            break;
        case Expr::Kind::Assign:
            emit_expr(*expr.children[0]);
            line("movq %rax, -" + std::to_string(offset(expr.slot)) + "(%rbp)");
            break;
        case Expr::Kind::Unary:
            emit_expr(*expr.children[0]);
            if (expr.op == "-") line("negq %rax");
            else { line("cmpq $0, %rax"); line("sete %al"); line("movzbq %al, %rax"); }
            break;
        case Expr::Kind::Binary:
            emit_expr(*expr.children[0]);
            line("pushq %rax");
            emit_expr(*expr.children[1]);
            line("popq %rcx");
            if (expr.op == "+") { line("addq %rcx, %rax"); }
            else if (expr.op == "-") { line("subq %rax, %rcx"); line("movq %rcx, %rax"); }
            else if (expr.op == "*") { line("imulq %rcx, %rax"); }
            else if (expr.op == "/" || expr.op == "%") {
                line("movq %rax, %r10");
                line("movq %rcx, %rax");
                line("cqto");
                line("idivq %r10");
                if (expr.op == "%") line("movq %rdx, %rax");
            } else {
                line("cmpq %rax, %rcx");
                const std::string condition = expr.op == "==" ? "sete" : expr.op == "!=" ? "setne" :
                    expr.op == "<" ? "setl" : expr.op == "<=" ? "setle" : expr.op == ">" ? "setg" : "setge";
                line(condition + " %al");
                line("movzbq %al, %rax");
            }
            break;
        case Expr::Kind::Call:
            emit_call(expr);
            break;
        }
    }

    void emit_call(const Expr& expr) {
        for (const auto& arg : expr.children) {
            emit_expr(*arg);
            line("pushq %rax");
        }
        static const char* regs[] = {"%rdi", "%rsi", "%rdx", "%rcx", "%r8", "%r9"};
        for (std::size_t i = expr.children.size(); i > 0; --i)
            line("popq " + std::string(regs[i - 1]));
        const bool pad = (expr.children.size() % 2) != 0;
        if (pad) line("subq $8, %rsp");
        line("call " + expr.op);
        if (pad) line("addq $8, %rsp");
        
    }

    const std::vector<Function>& functions_;
    std::ostringstream out_;
    int next_label_ = 0;
    int return_label_ = 0;
    std::string current_function_;
};

std::string read_file(const std::string& path) {
    std::ifstream input(path);
    if (!input) throw CompileError("cannot open input file '" + path + "'");
    std::ostringstream contents;
    contents << input.rdbuf();
    if (input.bad()) throw CompileError("failed while reading input file '" + path + "'");
    return contents.str();
}

} // namespace

int main(int argc, char** argv) {
    try {
        std::string input_path;
        std::string output_path;
        for (int i = 1; i < argc; ++i) {
            const std::string arg = argv[i];
            if (arg == "-h" || arg == "--help") {
                std::cout << "Usage: tinycpp <input.cpp> [-o output.s]\n";
                return 0;
            }
            if (arg == "-o") {
                if (++i >= argc) throw CompileError("-o requires an output path");
                output_path = argv[i];
            } else if (!arg.empty() && arg[0] == '-') {
                throw CompileError("unknown option '" + arg + "'");
            } else if (input_path.empty()) {
                input_path = arg;
            } else {
                throw CompileError("unexpected argument '" + arg + "'");
            }
        }
        if (input_path.empty()) throw CompileError("no input file (try --help)");
        const auto tokens = Lexer(read_file(input_path)).run();
        const auto functions = Parser(tokens).parse();
        const std::string assembly = CodeGenerator(functions).generate();
        if (output_path.empty()) {
            std::cout << assembly;
            if (!std::cout) throw CompileError("failed writing assembly to standard output");
        } else {
            std::ofstream output(output_path);
            if (!output) throw CompileError("cannot open output file '" + output_path + "'");
            output << assembly;
            if (!output) throw CompileError("failed writing output file '" + output_path + "'");
        }
        return 0;
    } catch (const CompileError& error) {
        std::cerr << "tinycpp: " << error.what() << "\n";
        return 1;
    } catch (const std::exception& error) {
        std::cerr << "tinycpp: internal error: " << error.what() << "\n";
        return 2;
    }
}
