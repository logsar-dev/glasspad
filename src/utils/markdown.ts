export interface ChecklistStats {
  total: number;
  completed: number;
}

const CHECKLIST_REGEX = /^(\s*[-*+]\s+\[)([ xX])(\]\s*)(.*)$/;

export function countChecklists(content: string): ChecklistStats {
  const lines = content.split('\n');
  let total = 0;
  let completed = 0;
  let inCodeBlock = false;

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const match = line.match(CHECKLIST_REGEX);
    if (match) {
      total += 1;
      if (match[2].toLowerCase() === 'x') {
        completed += 1;
      }
    }
  }

  return { total, completed };
}

export function toggleChecklistAtLine(content: string, lineIndex: number): string {
  const lines = content.split('\n');
  if (lineIndex < 0 || lineIndex >= lines.length) return content;

  const line = lines[lineIndex];
  const match = line.match(CHECKLIST_REGEX);
  if (!match) return content;

  const nextMark = match[2].toLowerCase() === 'x' ? ' ' : 'x';
  lines[lineIndex] = `${match[1]}${nextMark}${match[3]}${match[4]}`;
  return lines.join('\n');
}

export function countWords(content: string): number {
  const cleaned = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_~`>\-\[\]()]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function getPlainTextPreview(content: string): string {
  const lines = content
    .split('\n')
    .map((line) =>
      line
        .replace(/^#+\s+/, '')
        .replace(/^[-*+]\s+\[[ xX]\]\s+/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/^\d+\.\s+/, '')
        .replace(/^>\s+/, '')
        .replace(/[`*_~]/g, '')
        .trim()
    )
    .filter((line) => line.length > 0 && !line.startsWith('```'));

  return lines[0] || 'Empty note';
}

export function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffSec = Math.max(0, Math.floor(diffMs / 1000));

  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(new Date(timestamp));
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string; lineIndex: number }
  | { type: 'code'; language: string; code: string; lineIndex: number }
  | { type: 'hr'; lineIndex: number }
  | { type: 'blockquote'; lines: string[]; lineIndex: number }
  | {
      type: 'checklist';
      items: { lineIndex: number; checked: boolean; text: string; indent: number }[];
      lineIndex: number;
    }
  | {
      type: 'ul';
      items: { lineIndex: number; text: string; indent: number }[];
      lineIndex: number;
    }
  | {
      type: 'ol';
      items: { lineIndex: number; text: string; number: number }[];
      lineIndex: number;
    }
  | { type: 'paragraph'; text: string; lineIndex: number };

export function parseMarkdownBlocks(content: string): MarkdownBlock[] {
  const lines = content.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const startLine = i;
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({
        type: 'code',
        language,
        code: codeLines.join('\n'),
        lineIndex: startLine,
      });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr', lineIndex: i });
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3,
        text: headingMatch[2].trim(),
        lineIndex: i,
      });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const startLine = i;
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines, lineIndex: startLine });
      continue;
    }

    // Checklist block
    if (CHECKLIST_REGEX.test(line)) {
      const startLine = i;
      const items: { lineIndex: number; checked: boolean; text: string; indent: number }[] = [];
      while (i < lines.length && CHECKLIST_REGEX.test(lines[i])) {
        const m = lines[i].match(CHECKLIST_REGEX)!;
        const leadingSpaces = lines[i].match(/^(\s*)/)?.[1].length ?? 0;
        items.push({
          lineIndex: i,
          checked: m[2].toLowerCase() === 'x',
          text: m[4],
          indent: Math.min(2, Math.floor(leadingSpaces / 2)),
        });
        i += 1;
      }
      blocks.push({ type: 'checklist', items, lineIndex: startLine });
      continue;
    }

    // Unordered list
    const ulRegex = /^(\s*)[-*+]\s+(.+)$/;
    if (ulRegex.test(line)) {
      const startLine = i;
      const items: { lineIndex: number; text: string; indent: number }[] = [];
      while (i < lines.length && ulRegex.test(lines[i]) && !CHECKLIST_REGEX.test(lines[i])) {
        const m = lines[i].match(ulRegex)!;
        items.push({
          lineIndex: i,
          text: m[2],
          indent: Math.min(2, Math.floor(m[1].length / 2)),
        });
        i += 1;
      }
      blocks.push({ type: 'ul', items, lineIndex: startLine });
      continue;
    }

    // Ordered list
    const olRegex = /^\s*(\d+)\.\s+(.+)$/;
    if (olRegex.test(line)) {
      const startLine = i;
      const items: { lineIndex: number; text: string; number: number }[] = [];
      while (i < lines.length && olRegex.test(lines[i])) {
        const m = lines[i].match(olRegex)!;
        items.push({
          lineIndex: i,
          number: parseInt(m[1], 10),
          text: m[2],
        });
        i += 1;
      }
      blocks.push({ type: 'ol', items, lineIndex: startLine });
      continue;
    }

    // Paragraph (combine contiguous regular lines)
    const startLine = i;
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith('>') &&
      !CHECKLIST_REGEX.test(lines[i]) &&
      !ulRegex.test(lines[i]) &&
      !olRegex.test(lines[i]) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({
      type: 'paragraph',
      text: paraLines.join('\n'),
      lineIndex: startLine,
    });
  }

  return blocks;
}

export function isSafeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, 'https://example.com');
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}
