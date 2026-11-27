import { useState } from 'react';
import katex from 'katex';
import { Check, Copy } from 'lucide-react';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderLatex(expr, displayMode) {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      maxExpand: 500
    });
  } catch {
    return `<code>${escapeHtml(expr)}</code>`;
  }
}

function CodeBlock({ language, code }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100 dark:border-slate-700">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-3.5 py-1.5 text-xs text-slate-400">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
          aria-label="Copy code block"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-teal-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed sm:text-sm">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Render inline formatting: inline math ($...$), inline code (`...`), bold (**...**), italic (*...*).
 */
function renderInline(text, keyPrefix = 'in') {
  const tokens = [];
  let remaining = text;
  let idx = 0;

  // Match escaped dollar (\$), inline math ($...$), inline code (`...`), bold-italic (***...***), bold (**...**), or italic (*...*)
  const pattern = /(\\\$|\$(?:\\.|[^$\n])+?\$|`[^`\n]+?`|\*\*\*(?:(?!\*\*\*).)+?\*\*\*|\*\*(?:(?!\*\*).)+?\*\*|\*(?:[^\s*\n]|[^\s*\n][^*\n]*?[^\s*\n])\*)/;

  while (remaining) {
    const match = remaining.match(pattern);
    if (!match) {
      tokens.push(remaining);
      break;
    }

    if (match.index > 0) {
      tokens.push(remaining.slice(0, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token === '\\$') {
      tokens.push('$');
    } else if (token.startsWith('$') && token.endsWith('$')) {
      const html = renderLatex(token.slice(1, -1), false);
      tokens.push(
        <span key={key} className="inline-block align-middle" dangerouslySetInnerHTML={{ __html: html }} />
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(
        <code
          key={key}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.85em] text-indigo-700 dark:bg-slate-800 dark:text-teal-300"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('***') && token.endsWith('***')) {
      tokens.push(
        <strong key={key} className="font-semibold text-slate-900 dark:text-slate-100">
          <em className="italic">{renderInline(token.slice(3, -3), `${key}-bi`)}</em>
        </strong>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(
        <strong key={key} className="font-semibold text-slate-900 dark:text-slate-100">
          {renderInline(token.slice(2, -2), `${key}-b`)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), `${key}-i`)}
        </em>
      );
    }

    remaining = remaining.slice(match.index + token.length);
  }

  return tokens;
}

export function MathMarkdown({ content }) {
  if (!content) return null;

  // First split fenced code blocks (```lang ... ```) and display math blocks ($$...$$)
  const segments = [];
  const blockRegex = /(```[^\n]*\r?\n[\s\S]*?```|\$\$[\s\S]*?\$\$)/g;
  let lastIdx = 0;
  let match;

  while ((match = blockRegex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ type: 'text', value: content.slice(lastIdx, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('```')) {
      const firstNewline = raw.indexOf('\n');
      const lang = raw.slice(3, firstNewline).trim();
      const code = raw.slice(firstNewline + 1, -3).replace(/\r\n/g, '\n').replace(/\n$/, '');
      segments.push({ type: 'code', lang, code });
    } else {
      segments.push({ type: 'math', expr: raw.slice(2, -2) });
    }
    lastIdx = blockRegex.lastIndex;
  }
  if (lastIdx < content.length) {
    segments.push({ type: 'text', value: content.slice(lastIdx) });
  }

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
      {segments.map((seg, sIdx) => {
        if (seg.type === 'code') {
          return <CodeBlock key={sIdx} language={seg.lang} code={seg.code} />;
        }
        if (seg.type === 'math') {
          return (
            <div
              key={sIdx}
              className="my-2 overflow-x-auto rounded-xl bg-slate-50 px-3 py-2 text-center dark:bg-slate-800/60"
              dangerouslySetInnerHTML={{ __html: renderLatex(seg.expr, true) }}
            />
          );
        }

        // Parse lines for headings, blockquotes, lists, and paragraphs
        const lines = seg.value.split(/\r?\n/);
        const elements = [];
        let listItems = [];
        let listOrdered = false;
        let listStart = 1;

        const flushList = (key) => {
          if (!listItems.length) return;
          const Tag = listOrdered ? 'ol' : 'ul';
          elements.push(
            <Tag
              key={key}
              {...(listOrdered && listStart !== 1 ? { start: listStart } : {})}
              className={`space-y-1 pl-5 ${listOrdered ? 'list-decimal' : 'list-disc'}`}
            >
              {listItems.map((item, i) => (
                <li key={i}>{renderInline(item, `${key}-${i}`)}</li>
              ))}
            </Tag>
          );
          listItems = [];
          listStart = 1;
        };

        lines.forEach((line, lIdx) => {
          const trimmed = line.trim();
          if (!trimmed) {
            flushList(`list-${sIdx}-${lIdx}`);
            return;
          }

          if (trimmed.startsWith('#### ')) {
            flushList(`list-${sIdx}-${lIdx}`);
            elements.push(
              <h4 key={lIdx} className="pt-1 text-sm font-semibold text-slate-900 dark:text-white">
                {renderInline(trimmed.slice(5), `h4-${sIdx}-${lIdx}`)}
              </h4>
            );
          } else if (trimmed.startsWith('### ')) {
            flushList(`list-${sIdx}-${lIdx}`);
            elements.push(
              <h3 key={lIdx} className="pt-1 text-base font-semibold text-slate-900 dark:text-white">
                {renderInline(trimmed.slice(4), `h3-${sIdx}-${lIdx}`)}
              </h3>
            );
          } else if (trimmed.startsWith('## ')) {
            flushList(`list-${sIdx}-${lIdx}`);
            elements.push(
              <h2 key={lIdx} className="pt-1 text-lg font-semibold text-slate-900 dark:text-white">
                {renderInline(trimmed.slice(3), `h2-${sIdx}-${lIdx}`)}
              </h2>
            );
          } else if (trimmed.startsWith('# ')) {
            flushList(`list-${sIdx}-${lIdx}`);
            elements.push(
              <h1 key={lIdx} className="pt-1 text-xl font-bold text-slate-900 dark:text-white">
                {renderInline(trimmed.slice(2), `h1-${sIdx}-${lIdx}`)}
              </h1>
            );
          } else if (/^[-*_]{3,}$/.test(trimmed)) {
            flushList(`list-${sIdx}-${lIdx}`);
            elements.push(<hr key={lIdx} className="my-2 border-slate-200 dark:border-slate-700" />);
          } else if (trimmed.startsWith('> ')) {
            flushList(`list-${sIdx}-${lIdx}`);
            elements.push(
              <blockquote
                key={lIdx}
                className="rounded-r-xl border-l-4 border-teal-500 bg-teal-50/70 px-3.5 py-2 text-slate-700 dark:bg-teal-950/30 dark:text-slate-200"
              >
                {renderInline(trimmed.slice(2), `bq-${sIdx}-${lIdx}`)}
              </blockquote>
            );
          } else if (/^[-*]\s+/.test(trimmed)) {
            if (listItems.length && listOrdered) flushList(`list-${sIdx}-${lIdx}`);
            listOrdered = false;
            listItems.push(trimmed.replace(/^[-*]\s+/, ''));
          } else if (/^\d+\.\s+/.test(trimmed)) {
            if (listItems.length && !listOrdered) flushList(`list-${sIdx}-${lIdx}`);
            if (!listItems.length) {
              const numMatch = trimmed.match(/^(\d+)\.\s+/);
              listStart = numMatch ? Number(numMatch[1]) : 1;
            }
            listOrdered = true;
            listItems.push(trimmed.replace(/^\d+\.\s+/, ''));
          } else {
            flushList(`list-${sIdx}-${lIdx}`);
            elements.push(<p key={lIdx}>{renderInline(trimmed, `p-${sIdx}-${lIdx}`)}</p>);
          }
        });

        flushList(`list-end-${sIdx}`);
        return <div key={sIdx} className="space-y-2">{elements}</div>;
      })}
    </div>
  );
}

