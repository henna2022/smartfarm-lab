/** Display tokens only; CodeCell remains responsible for editing and validation. */
export function ConfigSyntax({ text }: { text: string }) {
  return text.split(/(\/\/[^\n]*|#[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b[A-Za-z_$][\w$]*(?=\s*:)|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g).map((part, i) => {
    const className = /^(?:\/\/|#)/.test(part)
      ? "text-dark-label-assistive"
      : /^(?:["']|[A-Za-z_$])/.test(part) && /^(?:"[^"\n]*"|'[^'\n]*'|[A-Za-z_$][\w$]*)$/.test(part)
        ? "text-dark-accent"
        : /^-?\d/.test(part) ? "text-dark-accent-light" : undefined;
    return <span key={i} className={className}>{part}</span>;
  });
}
