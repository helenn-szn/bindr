const tokenPattern = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?|`(?:\\[\s\S]|[^`\\])*`?|\b(?:const|let|var|function|return|if|else|for|of|in|while|break|continue|switch|case|default|try|catch|finally|throw|new|async|await|class|extends|import|export|typeof|instanceof)\b|\b(?:true|false|null|undefined|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b|\b[A-Za-z_$][\w$]*(?=[ \t]*\()/gi;

const markupPattern = /<!--[\s\S]*?(?:-->|$)|<\/?[\w:-]+|"[^"]*"|'[^']*'|\b[\w:-]+(?=\s*=)/g;

export function codeTokens(source: string, language = "js") {
  const parts: { text: string; color?: string; offset: number }[] = [];
  const pattern = language === "svg" ? markupPattern : /^(js|javascript|json)$/i.test(language) ? tokenPattern : null;
  if (!pattern) return [{ text: source, offset: 0 }];
  let end = 0;
  for (const match of source.matchAll(pattern)) {
    const token = match[0];
    const start = match.index;
    const color = token.startsWith("//") || token.startsWith("/*") || token.startsWith("<!--") ? "comment"
      : /^["'`]/.test(token) ? "string"
      : /^(?:function|if|for|while|switch|catch|return|throw|await)$/.test(token) ? "keyword"
      : /^\d|^(?:true|false|null|undefined)$/.test(token) || /^[ \t]*\(/.test(source.slice(start + token.length)) || (language === "svg" && !token.startsWith("<")) ? "value"
      : "keyword";
    if (start > end) parts.push({ text: source.slice(end, start), offset: end });
    parts.push({ text: token, color, offset: start });
    end = start + token.length;
  }
  if (end < source.length) parts.push({ text: source.slice(end), offset: end });
  return parts;
}

export function JavaScriptTokens({ source, language }: { source: string; language?: string }) {
  return <>{codeTokens(source, language).map(({ text, color, offset }) => color ? <span key={offset} className={`js-${color}`}>{text}</span> : text)}</>;
}
