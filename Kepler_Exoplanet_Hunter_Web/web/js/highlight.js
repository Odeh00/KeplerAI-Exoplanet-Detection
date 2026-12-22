/* Kepler Exoplanet Hunter - tiny syntax highlighter for the Code tab.
   highlightLines(code, lang) returns an array of HTML strings, one per line,
   with <span class="tok-?"> around comments, strings, keywords, numbers, and names. */

(function () {
  const PY_KW = "def|class|return|if|elif|else|for|while|in|not|and|or|is|import|from|as|with|try|except|finally|raise|lambda|yield|pass|break|continue|None|True|False|global|nonlocal|assert|del";
  const PY_BI = "print|len|range|enumerate|zip|set|dict|list|tuple|int|float|str|bool|open|sum|max|min|abs|sorted|round|isinstance|super|next|any|all|map|filter|object|type|self";
  const JS_KW = "const|let|var|function|return|if|else|for|while|do|of|in|new|class|extends|this|typeof|instanceof|try|catch|finally|throw|switch|case|break|continue|default|null|undefined|true|false|async|await";
  const JS_BI = "window|document|Math|console|Array|Object|Number|String|JSON|Promise|Map|Set|Date|navigator|history|location|requestAnimationFrame";

  const IDENT = [/[A-Za-z_$][\w$]*/y, null];

  const RULES = {
    py: [
      [/#[^\n]*/y, "c"],
      [/[rRbBuUfF]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?''')/y, "s"],
      [/[rRbBuUfF]{0,2}(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/y, "s"],
      [/@[A-Za-z_][\w.]*/y, "a"],
      [new RegExp(`\\b(?:${PY_KW})\\b`, "y"), "k"],
      [new RegExp(`\\b(?:${PY_BI})\\b`, "y"), "b"],
      [/\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y, "n"],
      [/[A-Za-z_]\w*(?=\s*\()/y, "f"],
      IDENT,
    ],
    js: [
      [/\/\/[^\n]*/y, "c"],
      [/\/\*[\s\S]*?\*\//y, "c"],
      [/`(?:\\[\s\S]|[^`\\])*`/y, "s"],
      [/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/y, "s"],
      [new RegExp(`\\b(?:${JS_KW})\\b`, "y"), "k"],
      [new RegExp(`\\b(?:${JS_BI})\\b`, "y"), "b"],
      [/\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y, "n"],
      [/[A-Za-z_$][\w$]*(?=\s*\()/y, "f"],
      IDENT,
    ],
    css: [
      [/\/\*[\s\S]*?\*\//y, "c"],
      [/"[^"\n]*"|'[^'\n]*'/y, "s"],
      [/@[\w-]+/y, "k"],
      [/#[0-9a-fA-F]{3,8}\b/y, "n"],
      [/--[\w-]+/y, "b"],
      [/[a-z-]+(?=\s*:\s*[^\s{;][^{;]*;)/y, "a"],
      [/-?\d*\.?\d+(?:px|%|em|rem|vh|vw|s|ms|deg|fr)?\b/y, "n"],
      [/[A-Za-z_-][\w-]*/y, null],
    ],
    html: [
      [/<!--[\s\S]*?-->/y, "c"],
      [/<\/?[A-Za-z][\w-]*/y, "t"],
      [/\s[A-Za-z_:][\w:.-]*(?==)/y, "a"],
      [/"[^"\n]*"|'[^'\n]*'/y, "s"],
      [/[A-Za-z_][\w-]*/y, null],
    ],
    md: [
      [/^#{1,6}[^\n]*/my, "k"],
      [/`[^`\n]+`/y, "s"],
      [/```[\s\S]*?```/y, "s"],
      [/[A-Za-z_][\w-]*/y, null],
    ],
  };

  const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  function tokenize(code, lang) {
    const rules = RULES[lang] || [];
    const out = [];
    let i = 0, plain = "";
    const flush = () => { if (plain) { out.push([null, plain]); plain = ""; } };
    while (i < code.length) {
      let matched = false;
      for (const [re, type] of rules) {
        re.lastIndex = i;
        const m = re.exec(code);
        if (m && m.index === i && m[0].length > 0) {
          if (type) { flush(); out.push([type, m[0]]); } else { plain += m[0]; }
          i += m[0].length;
          matched = true;
          break;
        }
      }
      if (!matched) { plain += code[i]; i++; }
    }
    flush();
    return out;
  }

  window.highlightLines = function (code, lang) {
    const lines = [""];
    for (const [type, text] of tokenize(code, lang)) {
      const parts = text.split("\n");
      parts.forEach((part, idx) => {
        if (idx > 0) lines.push("");
        if (part) lines[lines.length - 1] += type ? `<span class="tok-${type}">${esc(part)}</span>` : esc(part);
      });
    }
    return lines;
  };
})();
