import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { isSafeUrl, parseMarkdownBlocks } from '../utils/markdown';

interface MarkdownPreviewProps {
  content: string;
  onToggleChecklist: (lineIndex: number) => void;
  fontSize?: number;
  lowOpacity?: boolean;
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex =
    /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|\[([^\]]+)\]\(([^)]+)\))/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${tokenIdx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key}
          className="rounded px-1.5 py-0.5 text-[0.86em] font-mono bg-slate-900/8 text-slate-900 dark:bg-slate-100/12 dark:text-slate-100"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key} className="font-semibold text-slate-950 dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      parts.push(
        <del key={key} className="text-slate-500 dark:text-slate-400">
          {token.slice(2, -2)}
        </del>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (match[2] && match[3]) {
      const label = match[2];
      const href = match[3].trim();
      if (isSafeUrl(href)) {
        parts.push(
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-blue-600 dark:text-blue-400 underline decoration-blue-500/40 underline-offset-2 hover:decoration-blue-500 transition-colors"
          >
            {label}
          </a>
        );
      } else {
        parts.push(label);
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts;
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-3.5 rounded-lg border border-slate-300/60 dark:border-slate-700/70 bg-slate-900/5 dark:bg-slate-950/60 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-300/40 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3.5 overflow-x-auto text-[13px] leading-relaxed font-mono text-slate-800 dark:text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  content,
  onToggleChecklist,
  fontSize = 15,
  lowOpacity = false,
}) => {
  const blocks = parseMarkdownBlocks(content);

  if (!content.trim()) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 text-slate-500 dark:text-slate-400">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Nothing to preview yet
        </p>
        <p className="text-xs mt-1 max-w-xs">
          Switch to Write or Split view to start typing Markdown notes or interactive checklists.
        </p>
      </div>
    );
  }

  return (
    <div
      style={{ fontSize: `${fontSize}px` }}
      className={`max-w-[70ch] leading-[1.68] text-slate-800 dark:text-slate-100 space-y-3.5 ${
        lowOpacity ? 'glass-legible-text' : ''
      }`}
    >
      {blocks.map((block) => {
        switch (block.type) {
          case 'heading': {
            if (block.level === 1) {
              return (
                <h1
                  key={block.lineIndex}
                  className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white pt-1 pb-1"
                >
                  {renderInline(block.text, `h1-${block.lineIndex}`)}
                </h1>
              );
            }
            if (block.level === 2) {
              return (
                <h2
                  key={block.lineIndex}
                  className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-50 pt-2"
                >
                  {renderInline(block.text, `h2-${block.lineIndex}`)}
                </h2>
              );
            }
            return (
              <h3
                key={block.lineIndex}
                className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 pt-1.5"
              >
                {renderInline(block.text, `h3-${block.lineIndex}`)}
              </h3>
            );
          }

          case 'code':
            return (
              <CodeBlock key={block.lineIndex} language={block.language} code={block.code} />
            );

          case 'hr':
            return (
              <hr
                key={block.lineIndex}
                className="my-4 border-t border-slate-300/60 dark:border-slate-700/70"
              />
            );

          case 'blockquote':
            return (
              <blockquote
                key={block.lineIndex}
                className="my-3 rounded-lg border border-slate-300/60 dark:border-slate-700/70 bg-slate-900/[0.03] dark:bg-slate-100/[0.04] px-4 py-3 text-[0.94em] text-slate-700 dark:text-slate-300"
              >
                {block.lines.map((line, idx) => (
                  <p key={idx} className={idx > 0 ? 'mt-1.5' : ''}>
                    {renderInline(line, `bq-${block.lineIndex}-${idx}`)}
                  </p>
                ))}
              </blockquote>
            );

          case 'checklist':
            return (
              <ul key={block.lineIndex} className="space-y-1.5 my-2">
                {block.items.map((item) => (
                  <li
                    key={item.lineIndex}
                    style={{ paddingLeft: `${item.indent * 20}px` }}
                    className="flex items-start gap-2.5 group"
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={item.checked}
                      aria-label={item.checked ? `Mark "${item.text}" incomplete` : `Mark "${item.text}" complete`}
                      onClick={() => onToggleChecklist(item.lineIndex)}
                      className={`mt-1 w-4 h-4 rounded-[5px] shrink-0 flex items-center justify-center border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
                        item.checked
                          ? 'bg-blue-600 dark:bg-blue-500 border-blue-600 dark:border-blue-500 text-white'
                          : 'border-slate-400/80 dark:border-slate-500 bg-transparent hover:border-blue-500 dark:hover:border-blue-400'
                      }`}
                    >
                      {item.checked && <Check className="w-3 h-3 stroke-[2.75]" />}
                    </button>
                    <span
                      onClick={() => onToggleChecklist(item.lineIndex)}
                      className={`cursor-pointer select-text transition-colors ${
                        item.checked
                          ? 'line-through text-slate-500 dark:text-slate-400'
                          : 'text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {renderInline(item.text, `chk-${item.lineIndex}`)}
                    </span>
                  </li>
                ))}
              </ul>
            );

          case 'ul':
            return (
              <ul key={block.lineIndex} className="list-disc pl-5 space-y-1.5 my-2 marker:text-slate-400 dark:marker:text-slate-500">
                {block.items.map((item) => (
                  <li key={item.lineIndex} style={{ marginLeft: `${item.indent * 16}px` }}>
                    {renderInline(item.text, `ul-${item.lineIndex}`)}
                  </li>
                ))}
              </ul>
            );

          case 'ol':
            return (
              <ol key={block.lineIndex} className="list-decimal pl-5 space-y-1.5 my-2 marker:text-slate-500 dark:marker:text-slate-400 marker:font-mono marker:text-xs">
                {block.items.map((item) => (
                  <li key={item.lineIndex}>
                    {renderInline(item.text, `ol-${item.lineIndex}`)}
                  </li>
                ))}
              </ol>
            );

          case 'paragraph':
            return (
              <p key={block.lineIndex} className="whitespace-pre-wrap">
                {renderInline(block.text, `p-${block.lineIndex}`)}
              </p>
            );
        }
      })}
    </div>
  );
};
