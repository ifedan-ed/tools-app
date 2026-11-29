// Inline math in an answer ($…$ or \(…\)) as plain text. An equation inside
// a line can't be a web view (only display math, on its own line, is drawn
// by KaTeX in a RichBlock), so the common TeX a clinical answer uses is
// turned into Unicode: x^2 → x², CO_2 → CO₂, \times → ×, \le → ≤, \pm → ±,
// \approx → ≈, \frac{a}{b} → a⁄b, \sqrt{x} → √x, Greek letters, \mathrm{kg}
// → kg. Anything it can't turn gives null, and the answer shows the TeX as
// written, in a code span.

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ",
  iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", upsilon: "υ",
  phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};

const SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", lt: "<", gt: ">", neq: "≠", ne: "≠",
  approx: "≈", sim: "∼", simeq: "≃", equiv: "≡", propto: "∝", infty: "∞", to: "→", rightarrow: "→", leftarrow: "←",
  Rightarrow: "⇒", uparrow: "↑", downarrow: "↓", degree: "°", circ: "°", partial: "∂", sum: "∑", int: "∫", prod: "∏",
  ldots: "…", cdots: "⋯", dots: "…", prime: "′", "%": "%", "$": "$", "#": "#", "&": "&", "{": "{", "}": "}",
  ",": " ", ";": " ", ":": " ", "!": "", quad: " ", qquad: "  ", " ": " ",
};

const SUPERSCRIPT: Record<string, string> = {
  "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
  "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ", x: "ˣ", y: "ʸ", T: "ᵀ", "°": "°", "∘": "°",
};

const SUBSCRIPT: Record<string, string> = {
  "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
  "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎", a: "ₐ", e: "ₑ", o: "ₒ", x: "ₓ", i: "ᵢ", r: "ᵣ", u: "ᵤ", v: "ᵥ",
  h: "ₕ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", p: "ₚ", s: "ₛ", t: "ₜ", j: "ⱼ",
};

// Commands whose argument is plain text.
const TEXT = new Set(["text", "mathrm", "mathit", "mathbf", "textrm", "textit", "textbf", "operatorname", "mbox", "mathsf"]);

class Unconvertible extends Error {}

/** The argument at `i`: a {group} or a single character (or \command). Returns [text, next index]. */
function argument(src: string, i: number): [string, number] {
  while (src[i] === " ") i++;
  if (src[i] === "{") {
    let depth = 0;
    for (let j = i; j < src.length; j++) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}") { depth--; if (depth === 0) return [src.slice(i + 1, j), j + 1]; }
    }
    throw new Unconvertible("unbalanced braces");
  }
  if (src[i] === "\\") {
    const m = /^\\([A-Za-z]+|.)/.exec(src.slice(i));
    if (!m) throw new Unconvertible("lone backslash");
    return [m[0], i + m[0].length];
  }
  if (i >= src.length) throw new Unconvertible("missing argument");
  return [src[i], i + 1];
}

function scripted(text: string, table: Record<string, string>): string {
  const plain = convert(text);
  let out = "";
  for (const ch of plain) {
    const mapped = table[ch];
    if (mapped === undefined) throw new Unconvertible(`no script form for ${ch}`);
    out += mapped;
  }
  return out;
}

function convert(src: string): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      const m = /^\\([A-Za-z]+|.)/.exec(src.slice(i));
      if (!m) throw new Unconvertible("lone backslash");
      const name = m[1];
      i += m[0].length;
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const [a, afterA] = argument(src, i);
        const [b, afterB] = argument(src, afterA);
        out += `${convert(a)}⁄${convert(b)}`;
        i = afterB;
      } else if (name === "sqrt") {
        const [x, after] = argument(src, i);
        const inner = convert(x);
        out += inner.length > 1 ? `√(${inner})` : `√${inner}`;
        i = after;
      } else if (TEXT.has(name)) {
        const [x, after] = argument(src, i);
        out += x.replace(/\\,|\\ /g, " ");
        i = after;
      } else if (name === "left" || name === "right") {
        // \left( … \right): the bracket itself.
        const m2 = /^\s*(\\[{}|]|[()[\]|.])/.exec(src.slice(i));
        if (!m2) throw new Unconvertible("bad delimiter");
        const d = m2[1].replace("\\", "");
        out += d === "." ? "" : d;
        i += m2[0].length;
      } else if (GREEK[name] !== undefined) out += GREEK[name];
      else if (SYMBOLS[name] !== undefined) out += SYMBOLS[name];
      else throw new Unconvertible(`unknown \\${name}`);
    } else if (ch === "^" || ch === "_") {
      const [x, after] = argument(src, i + 1);
      out += scripted(x, ch === "^" ? SUPERSCRIPT : SUBSCRIPT);
      i = after;
    } else if (ch === "{" || ch === "}") {
      i++;
    } else if (ch === "~") {
      out += " ";
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

/** The TeX as Unicode text, or null when it holds something this can't turn. */
export function inlineMathToUnicode(tex: string): string | null {
  try {
    const text = convert(String(tex || "").trim()).replace(/[ \t]+/g, " ").trim();
    return text || null;
  } catch {
    return null;
  }
}
