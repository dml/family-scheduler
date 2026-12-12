import type { Item, Template } from './types';

/** Expands recurring templates into dated duty items for a week (instances get stable ids). */
export function expandTemplates(templates: Template[], dates: string[], existing: Item[]): Item[] {
  const out: Item[] = [];
  dates.forEach((date, i) => {
    for (const t of templates.filter((t) => t.weekdays.includes(i + 1))) {
      const id = `tpl:${t.id}:${date}`;
      const saved = existing.find((it) => it.id === id);
      out.push(saved ?? { id, kind: 'duty', title: t.title, date, start: t.start, end: t.end, templateId: t.id, done: false });
    }
  });
  return out;
}
