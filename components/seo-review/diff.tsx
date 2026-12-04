import { Fragment } from "react";

export type WordPart = { text: string; changed: boolean };
export function wordingChanges(before: string, after: string): { before: WordPart[]; after: WordPart[] } {
  const a = before.match(/\s+|[^\s]+/gu) ?? [], b = after.match(/\s+|[^\s]+/gu) ?? [];
  if (a.length > 400 || b.length > 400) {
    let start = 0, end = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    while (end < a.length - start && end < b.length - start && a[a.length - end - 1] === b[b.length - end - 1]) end++;
    const parts = (tokens: string[]) => [{ text: tokens.slice(0, start).join(""), changed: false }, { text: tokens.slice(start, tokens.length - end).join(""), changed: true }, { text: end ? tokens.slice(-end).join("") : "", changed: false }];
    return { before: parts(a), after: parts(b) };
  }
  const width = b.length + 1, matrix = new Uint16Array((a.length + 1) * width);
  for (let x = a.length - 1; x >= 0; x--) for (let y = b.length - 1; y >= 0; y--) matrix[x * width + y] = a[x] === b[y] ? matrix[(x + 1) * width + y + 1] + 1 : Math.max(matrix[(x + 1) * width + y], matrix[x * width + y + 1]);
  const oldParts: WordPart[] = [], newParts: WordPart[] = []; let x = 0, y = 0;
  while (x < a.length || y < b.length) {
    if (x < a.length && y < b.length && a[x] === b[y]) { oldParts.push({ text: a[x++], changed: false }); newParts.push({ text: b[y++], changed: false }); }
    else if (x < a.length && (y >= b.length || matrix[(x + 1) * width + y] >= matrix[x * width + y + 1])) oldParts.push({ text: a[x++], changed: true });
    else newParts.push({ text: b[y++], changed: true });
  }
  return { before: oldParts, after: newParts };
}
export function WordingDiff({ before, after }: { before: string; after: string }) {
  const parts = wordingChanges(before, after);
  return <div className="mt-4 grid min-w-0 gap-4 md:grid-cols-2"><div className="min-w-0 rounded-lg border p-4"><h4 className="font-semibold">Current saved wording</h4><p className="mt-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{parts.before.length ? parts.before.map((part, index) => part.changed ? <del key={index} className="rounded bg-destructive/10 decoration-2">{part.text}</del> : <Fragment key={index}>{part.text}</Fragment>) : "Blank"}</p></div><div className="min-w-0 rounded-lg border p-4"><h4 className="font-semibold">Proposed wording</h4><p className="mt-3 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{parts.after.length ? parts.after.map((part, index) => part.changed ? <ins key={index} className="rounded bg-primary/10 underline decoration-2">{part.text}</ins> : <Fragment key={index}>{part.text}</Fragment>) : "Blank"}</p></div></div>;
}
export function TagDiff({ before, after }: { before: string[]; after: string[] }) {
  const added = after.filter((tag) => !before.includes(tag)), removed = before.filter((tag) => !after.includes(tag));
  return <div className="mt-4 grid min-w-0 gap-4 md:grid-cols-2"><div className="min-w-0 rounded-lg border p-4"><h4 className="font-semibold">Current saved tags</h4><p className="mt-3 text-sm [overflow-wrap:anywhere]">{before.join(", ") || "No tags"}</p><p className="mt-3 text-sm [overflow-wrap:anywhere]"><strong>Tags removed:</strong> {removed.join(", ") || "None"}</p></div><div className="min-w-0 rounded-lg border p-4"><h4 className="font-semibold">Proposed tags</h4><p className="mt-3 text-sm [overflow-wrap:anywhere]">{after.join(", ") || "No tags"}</p><p className="mt-3 text-sm [overflow-wrap:anywhere]"><strong>Tags added:</strong> {added.join(", ") || "None"}</p></div></div>;
}
