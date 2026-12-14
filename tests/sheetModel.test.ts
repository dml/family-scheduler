import { describe, expect, it } from 'vitest';
import { sampleWeek } from '@/lib/domain/sample';
import { buildSheetModel, chunkQuestions } from '@/lib/domain/sheetModel';

describe('weekly sheet model', () => {
  const model = buildSheetModel(sampleWeek());

  it('titles the week', () => {
    expect(model.title).toBe('Tydzień 51 · 14–20 grudnia 2026');
    expect(model.days[0].short).toBe('Pon');
  });

  it('labels the web view in English (the printed sheet stays Polish)', () => {
    const en = buildSheetModel(sampleWeek(), { lang: 'en' });
    expect(en.title).toBe('Week 51 · 14–20 December 2026');
    expect([en.days[0].short, en.days[6].long]).toEqual(['Mon', 'Sunday']);
    expect(en.gantt.every((g) => !g.span.startsWith('od '))).toBe(true);
  });

  it('places lessons, events and to-dos as time blocks with visible breaks', () => {
    const monday = model.days[0];
    const lessons = monday.blocks.filter((b) => b.kind === 'lesson');
    expect(lessons.map((b) => b.title)).toEqual(['Polski', 'Matematyka', 'Angielski', 'WF', 'Przyroda', 'Plastyka']);
    // 10-minute break between lesson 1 and 2 stays a gap
    expect(lessons[1].startFrac).toBeGreaterThan(lessons[0].endFrac);
    expect(monday.blocks.some((b) => b.kind === 'event' && b.title === 'Basen')).toBe(true);
    expect(monday.blocks.some((b) => b.kind === 'todo' && b.title === 'Pościel łóżko')).toBe(true);
  });

  it('shows start–end on long blocks and start only on short ones', () => {
    const basen = model.days[0].blocks.find((b) => b.title === 'Basen')!;
    expect(basen.twoLine).toBe(true);
    expect(basen.timeLabel).toBe('16:00–17:00');
    const bed = model.days[0].blocks.find((b) => b.title === 'Pościel łóżko')!;
    expect(bed.twoLine).toBe(false);
    expect(bed.timeLabel).toBe('7:00');
  });

  it('clamps items outside the time range', () => {
    const week = sampleWeek();
    week.events.push({ id: 'late', title: 'Późno', date: week.dates[0], start: '21:00', end: '22:00' });
    const late = buildSheetModel(week).days[0].blocks.find((b) => b.title === 'Późno')!;
    expect(late.clipped).toBe(true);
    expect(late.endFrac).toBeLessThanOrEqual(1);
  });

  it('numbers questions P1… in date order', () => {
    expect(model.questions.map((q) => q.label)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5']);
    expect(model.days[0].questions[0].label).toBe('P1');
  });

  it('builds Gantt rows that continue across weeks', () => {
    const present = model.gantt.find((g) => g.title === 'Przygotuj prezent dla babci')!;
    expect(present).toMatchObject({ fromCol: 0, toCol: 6, continuesBefore: true, continuesAfter: true, span: 'od 10.12 do 23.12' });
    const role = model.gantt.find((g) => g.title === 'Naucz się roli do jasełek')!;
    expect(role).toMatchObject({ fromCol: 0, toCol: 2, continuesBefore: false, continuesAfter: false });
    expect(model.gantt[0].title).toBe('Naucz się roli do jasełek'); // nearest due date first
  });

  it('never prints points', () => {
    expect(JSON.stringify(model)).not.toMatch(/pkt|points/);
  });

  it('chunks answer pages by five', () => {
    expect(chunkQuestions([1, 2, 3, 4, 5, 6, 7]).map((p) => p.length)).toEqual([5, 2]);
    expect(chunkQuestions([])).toEqual([[]]);
  });
});
