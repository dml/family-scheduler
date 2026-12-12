/**
 * Renders the sample week (matches the approved mockup) to out/sample-week.pdf.
 * Use it to check PDF layout changes without Google or a login: `npm run pdf:sample`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sampleWeek } from '../src/lib/domain/sample';
import { renderWeeklySheet } from '../src/lib/pdf/WeeklySheet';

const out = path.join(process.cwd(), 'out', 'sample-week.pdf');
await mkdir(path.dirname(out), { recursive: true });
const pdf = await renderWeeklySheet([sampleWeek()]);
await writeFile(out, pdf);
console.log(`Wrote ${out} (${(pdf.length / 1024).toFixed(0)} KB)`);
