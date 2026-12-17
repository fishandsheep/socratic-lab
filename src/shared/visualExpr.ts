/**
 * Safe, zero-eval recursive-descent expression parser and evaluator
 * for declarative interactive visual diagrams (`visual` DSL).
 *
 * Supported syntax:
 * - Literals: numbers (123, 3.14, 1e-3), booleans (true, false), strings ('...' or "...")
 * - Identifiers: scope variables (params, x, step) + built-in constants (PI, E)
 * - Arithmetic: +, -, *, /, %, ^ (right-associative power), unary -, unary !
 * - Comparisons: <, <=, >, >=, ==, !=
 * - Logic & Ternary: &&, ||, cond ? a : b
 * - Functions: min, max, abs, floor, ceil, round, sqrt, log, log2, log10, exp, pow, sin, cos, tan, clamp
 */

export type ExprValue = number | boolean | string;
export type ExprScope = Record<string, ExprValue>;

type TokenType =
  | 'num'
  | 'str'
  | 'id'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'qmark'
  | 'colon'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
}

const MAX_EXPR_LENGTH = 512;
const MAX_TOKENS = 200;
const MAX_DEPTH = 32;

const CONSTANTS: Record<string, number> = {
  PI: Math.PI,
  E: Math.E,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  min: (...a) => (a.length > 0 ? Math.min(...a) : 0),
  max: (...a) => (a.length > 0 ? Math.max(...a) : 0),
  abs: (x = 0) => Math.abs(x),
  floor: (x = 0) => Math.floor(x),
  ceil: (x = 0) => Math.ceil(x),
  round: (x = 0, digits?: number) => {
    if (digits === undefined || !Number.isFinite(digits)) return Math.round(x);
    const factor = 10 ** Math.max(0, Math.min(8, Math.trunc(digits)));
    return Math.round(x * factor) / factor;
  },
  sqrt: (x = 0) => (x < 0 ? Number.NaN : Math.sqrt(x)),
  log: (x = 1) => (x <= 0 ? Number.NaN : Math.log(x)),
  ln: (x = 1) => (x <= 0 ? Number.NaN : Math.log(x)),
  log2: (x = 1) => (x <= 0 ? Number.NaN : Math.log2(x)),
  log10: (x = 1) => (x <= 0 ? Number.NaN : Math.log10(x)),
  exp: (x = 0) => Math.exp(x),
  pow: (a = 0, b = 1) => a ** b,
  sin: (x = 0) => Math.sin(x),
  cos: (x = 0) => Math.cos(x),
  tan: (x = 0) => Math.tan(x),
  clamp: (x = 0, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x)),
};

function tokenize(input: string): Token[] {
  if (input.length > MAX_EXPR_LENGTH) {
    throw new Error('Expression too long');
  }
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    if (tokens.length >= MAX_TOKENS) {
      throw new Error('Expression too complex');
    }
    const ch = input[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Two-character operators
    const two = input.slice(i, i + 2);
    if (
      two === '<=' ||
      two === '>=' ||
      two === '==' ||
      two === '!=' ||
      two === '&&' ||
      two === '||' ||
      two === '**'
    ) {
      tokens.push({ type: 'op', value: two === '**' ? '^' : two });
      i += 2;
      continue;
    }

    // Single-character punctuation/operators
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch });
      i += 1;
      continue;
    }
    if (ch === '?') {
      tokens.push({ type: 'qmark', value: ch });
      i += 1;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ch });
      i += 1;
      continue;
    }
    if ('+-*/%^<>!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    // String literal ('...' or "...")
    if (ch === "'" || ch === '"') {
      const quote = ch;
      let str = '';
      i += 1;
      while (i < input.length && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < input.length) {
          i += 1;
        }
        str += input[i];
        i += 1;
      }
      if (i >= input.length) throw new Error('Unterminated string literal');
      i += 1; // closing quote
      tokens.push({ type: 'str', value: str });
      continue;
    }

    // Number literal
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(input[i + 1] ?? ''))) {
      let start = i;
      while (i < input.length && /[\d.]/.test(input[i])) i += 1;
      if ((input[i] === 'e' || input[i] === 'E') && /[+\-\d]/.test(input[i + 1] ?? '')) {
        i += 1;
        if (input[i] === '+' || input[i] === '-') i += 1;
        while (i < input.length && /\d/.test(input[i])) i += 1;
      }
      tokens.push({ type: 'num', value: input.slice(start, i) });
      continue;
    }

    // Identifier
    if (/[a-zA-Z_$]/.test(ch)) {
      const start = i;
      while (i < input.length && /[a-zA-Z0-9_$]/.test(input[i])) i += 1;
      tokens.push({ type: 'id', value: input.slice(start, i) });
      continue;
    }

    throw new Error(`Unexpected character "${ch}"`);
  }

  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

function toNum(v: ExprValue): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : Number.NaN;
}

function toBool(v: ExprValue): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  return v.length > 0 && v !== 'false' && v !== '0';
}

class Parser {
  private readonly tokens: Token[];
  private readonly scope: ExprScope;
  private pos = 0;
  private depth = 0;

  constructor(tokens: Token[], scope: ExprScope) {
    this.tokens = tokens;
    this.scope = scope;
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: 'eof', value: '' };
  }

  private consume(): Token {
    const t = this.peek();
    this.pos += 1;
    return t;
  }

  private enter(): void {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) {
      throw new Error('Expression nesting too deep');
    }
  }

  private leave(): void {
    this.depth -= 1;
  }

  parse(): ExprValue {
    const val = this.parseTernary();
    if (this.peek().type !== 'eof') {
      throw new Error(`Unexpected token "${this.peek().value}"`);
    }
    return val;
  }

  private parseTernary(): ExprValue {
    this.enter();
    try {
      const cond = this.parseOr();
      if (this.peek().type === 'qmark') {
        this.consume();
        const whenTrue = this.parseTernary();
        if (this.peek().type !== 'colon') {
          throw new Error('Expected ":" in ternary expression');
        }
        this.consume();
        const whenFalse = this.parseTernary();
        return toBool(cond) ? whenTrue : whenFalse;
      }
      return cond;
    } finally {
      this.leave();
    }
  }

  private parseOr(): ExprValue {
    let left = this.parseAnd();
    while (this.peek().type === 'op' && this.peek().value === '||') {
      this.consume();
      const right = this.parseAnd();
      left = toBool(left) || toBool(right);
    }
    return left;
  }

  private parseAnd(): ExprValue {
    let left = this.parseEquality();
    while (this.peek().type === 'op' && this.peek().value === '&&') {
      this.consume();
      const right = this.parseEquality();
      left = toBool(left) && toBool(right);
    }
    return left;
  }

  private parseEquality(): ExprValue {
    let left = this.parseComparison();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '==' || this.peek().value === '!=')
    ) {
      const op = this.consume().value;
      const right = this.parseComparison();
      const eq =
        typeof left === 'string' || typeof right === 'string'
          ? String(left) === String(right)
          : typeof left === 'boolean' && typeof right === 'boolean'
            ? left === right
            : Math.abs(toNum(left) - toNum(right)) < 1e-9;
      left = op === '==' ? eq : !eq;
    }
    return left;
  }

  private parseComparison(): ExprValue {
    let left = this.parseAddSub();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '<' ||
        this.peek().value === '<=' ||
        this.peek().value === '>' ||
        this.peek().value === '>=')
    ) {
      const op = this.consume().value;
      const right = this.parseAddSub();
      const a = toNum(left);
      const b = toNum(right);
      if (op === '<') left = a < b;
      else if (op === '<=') left = a <= b;
      else if (op === '>') left = a > b;
      else left = a >= b;
    }
    return left;
  }

  private parseAddSub(): ExprValue {
    let left = this.parseMulDiv();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '+' || this.peek().value === '-')
    ) {
      const op = this.consume().value;
      const right = this.parseMulDiv();
      if (op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          left = `${left}${right}`;
        } else {
          left = toNum(left) + toNum(right);
        }
      } else {
        left = toNum(left) - toNum(right);
      }
    }
    return left;
  }

  private parseMulDiv(): ExprValue {
    let left = this.parsePower();
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume().value;
      const right = this.parsePower();
      const a = toNum(left);
      const b = toNum(right);
      if (op === '*') left = a * b;
      else if (op === '/') left = b === 0 ? Number.NaN : a / b;
      else left = b === 0 ? Number.NaN : a % b;
    }
    return left;
  }

  private parsePower(): ExprValue {
    const base = this.parseUnary();
    if (this.peek().type === 'op' && this.peek().value === '^') {
      this.consume();
      const exp = this.parsePower(); // right-associative
      return toNum(base) ** toNum(exp);
    }
    return base;
  }

  private parseUnary(): ExprValue {
    if (this.peek().type === 'op') {
      const op = this.peek().value;
      if (op === '-') {
        this.consume();
        return -toNum(this.parseUnary());
      }
      if (op === '+') {
        this.consume();
        return toNum(this.parseUnary());
      }
      if (op === '!') {
        this.consume();
        return !toBool(this.parseUnary());
      }
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExprValue {
    const t = this.peek();

    if (t.type === 'num') {
      this.consume();
      const n = Number(t.value);
      return Number.isFinite(n) ? n : Number.NaN;
    }

    if (t.type === 'str') {
      this.consume();
      return t.value;
    }

    if (t.type === 'lparen') {
      this.consume();
      const val = this.parseTernary();
      if (this.peek().type !== 'rparen') {
        throw new Error('Expected ")"');
      }
      this.consume();
      return val;
    }

    if (t.type === 'id') {
      this.consume();
      if (t.value === 'true') return true;
      if (t.value === 'false') return false;

      // Function call
      if (this.peek().type === 'lparen') {
        this.consume();
        const args: ExprValue[] = [];
        if (this.peek().type !== 'rparen') {
          args.push(this.parseTernary());
          while (this.peek().type === 'comma') {
            this.consume();
            args.push(this.parseTernary());
          }
        }
        if (this.peek().type !== 'rparen') {
          throw new Error('Expected ")" after function arguments');
        }
        this.consume();
        const fn = FUNCTIONS[t.value] ?? FUNCTIONS[t.value.toLowerCase()];
        if (!fn) {
          throw new Error(`Unknown function "${t.value}"`);
        }
        return fn(...args.map(toNum));
      }

      if (Object.prototype.hasOwnProperty.call(this.scope, t.value)) {
        return this.scope[t.value];
      }
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, t.value)) {
        return CONSTANTS[t.value];
      }
      return 0;
    }

    throw new Error(`Unexpected token "${t.value || t.type}"`);
  }
}

export function evalVisualExpr(
  expr: string | number | boolean,
  scope: ExprScope = {},
): ExprValue | null {
  if (typeof expr === 'number' || typeof expr === 'boolean') return expr;
  const trimmed = expr.trim();
  if (!trimmed) return null;
  try {
    const tokens = tokenize(trimmed);
    const parser = new Parser(tokens, scope);
    const result = parser.parse();
    if (typeof result === 'number' && !Number.isFinite(result)) {
      return null;
    }
    return result;
  } catch {
    return null;
  }
}

export function evalVisualNumber(
  expr: string | number | boolean,
  scope: ExprScope = {},
): number | null {
  const val = evalVisualExpr(expr, scope);
  if (val === null) return null;
  const n = toNum(val);
  return Number.isFinite(n) ? n : null;
}

export function evalVisualCondition(
  expr: string | undefined,
  scope: ExprScope = {},
): boolean {
  if (!expr || !expr.trim()) return true;
  const val = evalVisualExpr(expr, scope);
  if (val === null) return true;
  return toBool(val);
}

export function formatVisualNumber(
  value: number,
  fmt?: 'int' | '1f' | '2f' | 'pct',
): string {
  if (!Number.isFinite(value)) return '—';
  if (fmt === 'int') return String(Math.round(value));
  if (fmt === '1f') return value.toFixed(1);
  if (fmt === '2f') return value.toFixed(2);
  if (fmt === 'pct') return `${(value * 100).toFixed(1)}%`;
  if (Math.abs(value - Math.round(value)) < 1e-6) return String(Math.round(value));
  if (Math.abs(value) >= 100) return value.toFixed(1);
  return Number(value.toFixed(2)).toString();
}

const INTERPOLATION_REGEX = /\{\{([^}]{1,160})\}\}/g;

/**
 * Replaces `{{expr}}` tokens inside a label/subtitle/value string using the safe evaluator.
 */
export function interpolateVisualText(
  text: string | number | undefined,
  scope: ExprScope = {},
): string {
  if (text === undefined || text === null) return '';
  const raw = String(text);
  if (!raw.includes('{{')) return raw;
  return raw.replace(INTERPOLATION_REGEX, (_match, inner: string) => {
    const val = evalVisualExpr(inner, scope);
    if (val === null) return '—';
    if (typeof val === 'number') return formatVisualNumber(val);
    if (typeof val === 'boolean') return val ? 'true' : 'false';
    return val;
  });
}
