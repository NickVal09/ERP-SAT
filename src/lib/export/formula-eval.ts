/**
 * Evaluador mínimo de fórmulas Excel para auditar los libros que genera el ERP:
 * recalcula cada fórmula y la compara con el resultado en caché. Soporta
 * + − × ÷, & (concatenación), comparaciones, referencias con hoja y rangos,
 * errores como valores (#N/A, #DIV/0!, #VALUE!) y las funciones que usan los
 * libros: ROUND, ROUNDUP, SUM, MIN, MAX, IF, IFERROR, ISNUMBER, AND, OR, NA, N,
 * HYPERLINK, SUMIF, SUMIFS, COUNTIFS, INDEX, MATCH, NETWORKDAYS.INTL y WORKDAY.INTL.
 * No es un motor Excel general: lo usan el libro APU (para guardar el resultado
 * en caché de cada fórmula) y las pruebas (para auditar los libros generados).
 */
import type ExcelJS from "exceljs";

type Ref = { sheet: string; col: number; row: number };
type Range = { sheet: string; from: Ref; to: Ref };
export type XlError = { error: string };
type Val = number | string | boolean | null | Range | XlError;

const isRange = (v: Val): v is Range => typeof v === "object" && v !== null && "from" in v;
export const isError = (v: unknown): v is XlError => typeof v === "object" && v !== null && "error" in v;
const err = (code: string): XlError => ({ error: code });

function colNum(letters: string) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
function colName(n: number) {
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** ROUND de Excel: mitad lejos de cero, con la precisión de 15 dígitos de Excel. */
export function excelRound(x: number, digits: number) {
  const v = Number(Math.abs(x).toPrecision(15));
  // Sin construir "…e2" a partir del texto: falla con valores ya en notación exponencial (3.6e-12)
  const factor = 10 ** digits;
  const r = Math.round(Number((v * factor).toPrecision(15))) / factor;
  return x < 0 ? -r : r;
}

/** Fecha de Excel (número de serie) → día de la semana con lunes = 0. */
const weekdayMon0 = (serial: number) => (new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000).getUTCDay() + 6) % 7;

type Tok = { k: "num"; v: number } | { k: "str"; v: string } | { k: "ref"; sheet: string | null; col: number; row: number } | { k: "fn"; v: string } | { k: "op"; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const refRe = /^(?:(?:'([^']+)'|([A-Za-z_][\w.]*))!)?\$?([A-Z]{1,3})\$?(\d+)/;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === " ") {
      i++;
      continue;
    }
    const rest = src.slice(i);
    const num = /^\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/.exec(rest);
    if (num) {
      out.push({ k: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    if (ch === '"') {
      const end = src.indexOf('"', i + 1);
      out.push({ k: "str", v: src.slice(i + 1, end) });
      i = end + 1;
      continue;
    }
    const ref = refRe.exec(rest);
    if (ref && !/^[A-Z][A-Z0-9]*(?:\.[A-Z0-9]+)*\(/.test(rest)) {
      out.push({ k: "ref", sheet: ref[1] ?? ref[2] ?? null, col: colNum(ref[3]!), row: Number(ref[4]) });
      i += ref[0].length;
      continue;
    }
    const fn = /^([A-Z][A-Z0-9]*(?:\.[A-Z0-9]+)*)\(/.exec(rest);
    if (fn) {
      out.push({ k: "fn", v: fn[1]! });
      i += fn[1]!.length; // el "(" se lee como operador
      continue;
    }
    const op = /^(<=|>=|<>|[-+*/(),:=<>&])/.exec(rest);
    if (!op) throw new Error(`Fórmula no soportada: ${src} (en «${rest}»)`);
    out.push({ k: "op", v: op[1]! });
    i += op[1]!.length;
  }
  return out;
}

/** Comparación de Excel: números < textos; textos sin distinguir mayúsculas; vacío = 0 o "". */
function compareValues(a: Val, b: Val): number {
  const kind = (v: Val) => (typeof v === "string" ? "s" : "n");
  const ka = a === null ? kind(b) : kind(a);
  const kb = b === null ? kind(a) : kind(b);
  if (ka !== kb) return ka === "n" ? -1 : 1;
  if (ka === "s") {
    const x = String(a ?? "").toLowerCase();
    const y = String(b ?? "").toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  const x = typeof a === "boolean" ? Number(a) : ((a as number | null) ?? 0);
  const y = typeof b === "boolean" ? Number(b) : ((b as number | null) ?? 0);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Criterio de SUMIF / SUMIFS / COUNTIFS: "<=46000", ">0", "Sí" o un valor. */
function matcher(crit: Val): (v: Val) => boolean {
  if (typeof crit === "string") {
    const m = /^(<=|>=|<>|<|>|=)?(.*)$/.exec(crit)!;
    const op = m[1] ?? "=";
    const raw = m[2]!;
    const n = raw.trim() !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : null;
    return (v) => {
      if (isError(v)) return false;
      // Como Excel: una celda vacía solo cumple "<>valor" o el criterio vacío
      if (v == null) return op === "<>" ? raw !== "" : raw === "";
      if (n != null && typeof v === "number") {
        const x = (v as number | null) ?? 0;
        return { "=": x === n, "<>": x !== n, "<": x < n, ">": x > n, "<=": x <= n, ">=": x >= n }[op]!;
      }
      if (!m[1] || op === "=") return String(v ?? "").toLowerCase() === raw.toLowerCase();
      if (op === "<>") return String(v ?? "").toLowerCase() !== raw.toLowerCase();
      if (typeof v !== "string") return false;
      const c = compareValues(v, raw);
      return { "<": c < 0, ">": c > 0, "<=": c <= 0, ">=": c >= 0 }[op as "<" | ">" | "<=" | ">="];
    };
  }
  return (v) => !isError(v) && v !== null && compareValues(v, crit) === 0;
}

export class WorkbookEvaluator {
  private cache = new Map<string, Val>();
  private visiting = new Set<string>();

  constructor(private wb: ExcelJS.Workbook) {}

  /** Valor (recalculado) de una celda, p. ej. value("Resumen", "F40"). */
  value(sheet: string, addr: string): Val {
    const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(addr);
    if (!m) throw new Error(`Dirección inválida: ${addr}`);
    return this.cell({ sheet, col: colNum(m[1]!), row: Number(m[2]) });
  }

  private cell(ref: Ref): Val {
    const key = `${ref.sheet}!${colName(ref.col)}${ref.row}`;
    if (this.cache.has(key)) return this.cache.get(key)!;
    if (this.visiting.has(key)) throw new Error(`Referencia circular en ${key}`);
    const ws = this.wb.getWorksheet(ref.sheet);
    if (!ws) throw new Error(`Hoja inexistente: ${ref.sheet}`);
    this.visiting.add(key);
    const raw = ws.getCell(ref.row, ref.col).value as unknown;
    let v: Val = null;
    if (raw instanceof Date) v = raw.getTime() / 86_400_000 + 25_569;
    else if (raw && typeof raw === "object" && "formula" in raw) v = this.evaluate((raw as { formula: string }).formula, ref.sheet);
    else if (typeof raw === "number" || typeof raw === "string" || typeof raw === "boolean") v = raw;
    else if (raw && typeof raw === "object" && "richText" in raw) v = (raw as { richText: { text: string }[] }).richText.map((t) => t.text).join("");
    else if (isError(raw)) v = err(raw.error);
    this.visiting.delete(key);
    this.cache.set(key, v);
    return v;
  }

  private cells(r: Range): Val[] {
    const out: Val[] = [];
    for (let row = Math.min(r.from.row, r.to.row); row <= Math.max(r.from.row, r.to.row); row++) {
      for (let col = Math.min(r.from.col, r.to.col); col <= Math.max(r.from.col, r.to.col); col++) out.push(this.cell({ sheet: r.sheet, col, row }));
    }
    return out;
  }

  evaluate(formula: string, sheet: string): Val {
    const toks = tokenize(formula.replace(/^=/, ""));
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v: string) => peek()?.k === "op" && (peek() as { v: string }).v === v;
    const eat = (v?: string) => {
      const t = toks[p++];
      if (!t || (v && !(t.k === "op" && t.v === v))) throw new Error(`Se esperaba «${v}» en ${formula}`);
      return t;
    };
    /** Número o error (#VALUE! para textos no numéricos). */
    const num = (v: Val): number | XlError => {
      if (isError(v)) return v;
      if (isRange(v)) return err("#VALUE!");
      if (typeof v === "number") return v;
      if (typeof v === "boolean") return v ? 1 : 0;
      if (v == null || v === "") return 0;
      const n = Number(v);
      return Number.isNaN(n) ? err("#VALUE!") : n;
    };
    const text = (v: Val): string | XlError => {
      if (isError(v)) return v;
      if (isRange(v)) return err("#VALUE!");
      if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
      return v == null ? "" : String(v);
    };
    const arith = (a: Val, b: Val, f: (x: number, y: number) => number): Val => {
      const x = num(a);
      if (isError(x)) return x;
      const y = num(b);
      if (isError(y)) return y;
      const r = f(x, y);
      return Number.isFinite(r) ? r : err("#DIV/0!");
    };
    /** Valores de los argumentos (los rangos se expanden). */
    const values = (args: Val[]) => args.flatMap((v) => (isRange(v) ? this.cells(v) : [v]));
    const numbers = (args: Val[]): number[] | XlError => {
      const out: number[] = [];
      for (const a of args) {
        if (isRange(a)) {
          for (const v of this.cells(a)) {
            if (isError(v)) return v;
            if (typeof v === "number") out.push(v);
          }
        } else {
          const n = num(a);
          if (isError(n)) return n;
          out.push(n);
        }
      }
      return out;
    };
    const firstError = (args: Val[]) => args.find((a) => isError(a)) as XlError | undefined;
    const range = (v: Val, fn: string): Range => {
      if (!isRange(v)) throw new Error(`${fn} requiere un rango en ${formula}`);
      return v;
    };
    const holidays = (v: Val | undefined) => new Set(v === undefined ? [] : values([v]).filter((x): x is number => typeof x === "number").map(Math.floor));
    const working = (serial: number, mask: string, hol: Set<number>) => mask[weekdayMon0(serial)] === "0" && !hol.has(Math.floor(serial));
    const sumIfs = (sumR: Range | null, pairs: [Range, Val][]) => {
      const crits = pairs.map(([r, c]) => ({ cells: this.cells(r), test: matcher(c) }));
      const sums = sumR ? this.cells(sumR) : null;
      let total = 0;
      let count = 0;
      const n = crits[0]!.cells.length;
      for (let i = 0; i < n; i++) {
        if (!crits.every((c) => c.test(c.cells[i] ?? null))) continue;
        count++;
        if (sums) {
          const v = sums[i];
          if (isError(v)) return v;
          if (typeof v === "number") total += v;
        }
      }
      return sums ? total : count;
    };

    const call = (name: string, args: Val[]): Val => {
      switch (name) {
        case "IFERROR":
          return isError(args[0]!) ? args[1]! : args[0]!;
        case "ISNUMBER":
          return typeof args[0] === "number";
        case "NA":
          return err("#N/A");
        case "N": {
          const v = args[0]!;
          return isError(v) ? v : typeof v === "number" ? v : typeof v === "boolean" ? Number(v) : 0;
        }
        case "HYPERLINK":
          return args[1] ?? args[0]!;
        case "IF": {
          const c = num(args[0]!);
          if (isError(c)) return c;
          return c !== 0 ? args[1]! : (args[2] ?? false);
        }
      }
      // Funciones con rangos: los errores de argumentos escalares se propagan
      switch (name) {
        case "SUMIF": {
          const [crit, critVal, sumR] = args;
          return sumIfs(range(sumR ?? crit!, name), [[range(crit!, name), critVal!]]);
        }
        case "SUMIFS": {
          const pairs: [Range, Val][] = [];
          for (let i = 1; i < args.length; i += 2) pairs.push([range(args[i]!, name), args[i + 1]!]);
          return sumIfs(range(args[0]!, name), pairs);
        }
        case "COUNTIFS": {
          const pairs: [Range, Val][] = [];
          for (let i = 0; i < args.length; i += 2) pairs.push([range(args[i]!, name), args[i + 1]!]);
          return sumIfs(null, pairs);
        }
        case "INDEX": {
          const cells = this.cells(range(args[0]!, name));
          const i = num(args[1]!);
          if (isError(i)) return i;
          return i >= 1 && i <= cells.length ? cells[i - 1]! : err("#REF!");
        }
        case "MATCH": {
          const target = args[0]!;
          if (isError(target)) return target;
          const cells = this.cells(range(args[1]!, name));
          const type = args[2] === undefined ? 1 : num(args[2]!);
          if (isError(type)) return type;
          if (type === 0) {
            const i = cells.findIndex((c) => c !== null && !isError(c) && compareValues(c, target) === 0);
            return i >= 0 ? i + 1 : err("#N/A");
          }
          let found = -1;
          cells.forEach((c, i) => {
            if (c !== null && !isError(c) && typeof c === typeof target && compareValues(c, target) <= 0) found = i;
          });
          return found >= 0 ? found + 1 : err("#N/A");
        }
        case "AND":
        case "OR": {
          const vals = values(args);
          const e = firstError(vals);
          if (e) return e;
          const bools = vals.filter((v) => v !== null && typeof v !== "string").map((v) => num(v) !== 0);
          return name === "AND" ? bools.every(Boolean) : bools.some(Boolean);
        }
      }
      const e = firstError(args);
      if (e) return e;
      switch (name) {
        case "ROUND": {
          const x = num(args[0]!), d = num(args[1]!);
          return isError(x) ? x : isError(d) ? d : excelRound(x, d);
        }
        case "ROUNDUP": {
          const x = num(args[0]!), d = num(args[1]!);
          if (isError(x)) return x;
          if (isError(d)) return d;
          const f = 10 ** d;
          const r = Math.ceil(Number((Math.abs(x) * f).toPrecision(15))) / f;
          return x < 0 ? -r : r;
        }
        case "SUM": {
          const ns = numbers(args);
          return isError(ns) ? ns : ns.reduce((s, v) => s + v, 0);
        }
        case "MIN":
        case "MAX": {
          const ns = numbers(args);
          if (isError(ns)) return ns;
          return ns.length ? (name === "MIN" ? Math.min(...ns) : Math.max(...ns)) : 0;
        }
        case "NETWORKDAYS.INTL": {
          const a = num(args[0]!), b = num(args[1]!);
          if (isError(a)) return a;
          if (isError(b)) return b;
          const mask = String(args[2] ?? "0000011");
          const hol = holidays(args[3]);
          const [lo, hi, sign] = a <= b ? [a, b, 1] : [b, a, -1];
          let n = 0;
          for (let s = Math.floor(lo); s <= Math.floor(hi); s++) if (working(s, mask, hol)) n++;
          return n * sign;
        }
        case "WORKDAY.INTL": {
          const start = num(args[0]!), days = num(args[1]!);
          if (isError(start)) return start;
          if (isError(days)) return days;
          const mask = String(args[2] ?? "0000011");
          const hol = holidays(args[3]);
          let s = Math.floor(start);
          const step = days >= 0 ? 1 : -1;
          let left = Math.abs(Math.trunc(days));
          while (left > 0) {
            s += step;
            if (working(s, mask, hol)) left--;
          }
          return s;
        }
        default:
          throw new Error(`Función no soportada: ${name}`);
      }
    };

    const primary = (): Val => {
      const t = eat();
      if (t.k === "num" || t.k === "str") return t.v;
      if (t.k === "ref") {
        const from: Ref = { sheet: t.sheet ?? sheet, col: t.col, row: t.row };
        if (isOp(":")) {
          p++;
          const t2 = eat();
          if (t2.k !== "ref") throw new Error(`Rango inválido en ${formula}`);
          return { sheet: from.sheet, from, to: { sheet: from.sheet, col: t2.col, row: t2.row } };
        }
        return this.cell(from);
      }
      if (t.k === "fn") {
        eat("(");
        const args: Val[] = [];
        if (!isOp(")")) {
          args.push(compare());
          while (isOp(",")) {
            p++;
            args.push(compare());
          }
        }
        eat(")");
        return call(t.v, args);
      }
      if (t.v === "(") {
        const v = compare();
        eat(")");
        return v;
      }
      if (t.v === "-") return arith(0, primary(), (x, y) => x - y);
      if (t.v === "+") return num(primary());
      throw new Error(`Token inesperado «${t.v}» en ${formula}`);
    };
    const term = (): Val => {
      let v = primary();
      while (isOp("*") || isOp("/")) {
        const op = (eat() as { v: string }).v;
        const r = primary();
        v = arith(v, r, op === "*" ? (x, y) => x * y : (x, y) => x / y);
      }
      return v;
    };
    const additive = (): Val => {
      let v = term();
      while (isOp("+") || isOp("-")) {
        const op = (eat() as { v: string }).v;
        const r = term();
        v = arith(v, r, op === "+" ? (x, y) => x + y : (x, y) => x - y);
      }
      return v;
    };
    const concat = (): Val => {
      let v = additive();
      while (isOp("&")) {
        p++;
        const a = text(v);
        const b = text(additive());
        v = isError(a) ? a : isError(b) ? b : a + b;
      }
      return v;
    };
    const compare = (): Val => {
      const v = concat();
      const n = peek();
      if (n?.k === "op" && ["=", "<>", "<", ">", "<=", ">="].includes(n.v)) {
        p++;
        const w = concat();
        if (isError(v)) return v;
        if (isError(w)) return w;
        if (isRange(v) || isRange(w)) return err("#VALUE!");
        const c = compareValues(v, w);
        return { "=": c === 0, "<>": c !== 0, "<": c < 0, ">": c > 0, "<=": c <= 0, ">=": c >= 0 }[n.v]!;
      }
      return v;
    };

    const out = compare();
    if (p !== toks.length) throw new Error(`Sobran símbolos en ${formula}`);
    return out;
  }

  /** Escribe en cada fórmula su resultado recalculado (lo que Excel muestra al abrir sin recalcular). */
  fillResults() {
    let formulas = 0;
    this.wb.eachSheet((ws) => {
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          const raw = cell.value as unknown;
          if (!raw || typeof raw !== "object" || !("formula" in raw)) return;
          formulas++;
          const { formula } = raw as { formula: string };
          const v = this.cell({ sheet: ws.name, col: Number(cell.col), row: Number(cell.row) });
          // Números con la precisión de 15 dígitos con la que Excel guarda los resultados
        const result = isRange(v) ? undefined : isError(v) ? { error: v.error } : v === null ? "" : typeof v === "number" ? Number(v.toPrecision(15)) : v;
          cell.value = { formula, result } as ExcelJS.CellFormulaValue;
        });
      });
    });
    return formulas;
  }

  /**
   * Recalcula todas las fórmulas y devuelve las que no coinciden con su resultado
   * en caché (números; con `strings`, también textos y errores).
   */
  audit(tolerance = 0.005, opts: { strings?: boolean } = {}) {
    const mismatches: { cell: string; formula: string; cached: unknown; computed: Val }[] = [];
    let formulas = 0;
    this.wb.eachSheet((ws) => {
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          const raw = cell.value as unknown;
          if (!raw || typeof raw !== "object" || !("formula" in raw)) return;
          formulas++;
          const { formula, result } = raw as { formula: string; result?: unknown };
          const computed = this.cell({ sheet: ws.name, col: Number(cell.col), row: Number(cell.row) });
          const where = { cell: `${ws.name}!${cell.address}`, formula, cached: result, computed };
          // NaN también es discrepancia (Math.abs(NaN − x) > tol es falso)
          if (typeof result === "number") {
            if (typeof computed !== "number" || !Number.isFinite(computed) || Math.abs(computed - result) > tolerance) mismatches.push(where);
          } else if (opts.strings && typeof result === "string") {
            if (computed !== result) mismatches.push(where);
          } else if (opts.strings && isError(result)) {
            if (!isError(computed) || computed.error !== result.error) mismatches.push(where);
          }
        });
      });
    });
    return { formulas, mismatches };
  }
}
