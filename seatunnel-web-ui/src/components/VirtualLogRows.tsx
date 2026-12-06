import { useLayoutEffect, useMemo, useState, type RefObject } from 'react';

export const LOG_ROW_HEIGHT = 20;
const OVERSCAN = 4;

export function splitLogLines(content: string): string[] {
  if (!content) return [];
  const lines = content.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Log lines stay one row tall. Long lines can be inspected by scrolling horizontally. */
export default function VirtualLogRows({ viewport, lines, highlight = false }: {
  viewport: RefObject<HTMLDivElement>;
  lines: readonly (string | { text: string; title?: string })[];
  highlight?: boolean;
}) {
  const [visible, setVisible] = useState({ start: 0, end: 0 });

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return undefined;
    const measure = () => {
      const start = Math.max(0, Math.floor(element.scrollTop / LOG_ROW_HEIGHT) - OVERSCAN);
      const end = Math.ceil((element.scrollTop + element.clientHeight) / LOG_ROW_HEIGHT) + OVERSCAN;
      setVisible((previous) => previous.start === start && previous.end === end ? previous : { start, end });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    element.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', measure);
    };
  }, [viewport, lines.length]);

  const widest = useMemo(() => lines.reduce<string>((longest, row) => {
    const text = typeof row === 'string' ? row : row.text;
    return text.length > longest.length ? text : longest;
  }, ''), [lines]);
  const start = Math.min(visible.start, Math.max(0, lines.length - 1));

  return <div className="relative w-max min-w-full" style={{ height: lines.length * LOG_ROW_HEIGHT }}>
    <div aria-hidden className="invisible h-0 whitespace-pre">{widest}</div>
    {lines.slice(start, Math.max(start + 1, visible.end)).map((row, index) => (
      <div
        data-log-line
        key={start + index}
        className={`absolute inset-x-0 whitespace-pre ${highlight ? 'bg-cyan-950/80 text-cyan-100' : ''}`}
        style={{ top: (start + index) * LOG_ROW_HEIGHT, height: LOG_ROW_HEIGHT, lineHeight: `${LOG_ROW_HEIGHT}px` }}
        title={typeof row === 'string' ? undefined : row.title}
      >{(typeof row === 'string' ? row : row.text) || ' '}</div>
    ))}
  </div>;
}
