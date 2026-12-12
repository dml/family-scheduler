import { describe, expect, it } from 'vitest';
import { localDateTime, shiftWeek, weekDates, weekIdOf, weekRangeLabel } from '@/lib/domain/week';

describe('ISO weeks', () => {
  it('finds the week of a date', () => {
    expect(weekIdOf('2026-12-14')).toBe('2026-W51');
    expect(weekIdOf('2026-12-20')).toBe('2026-W51');
    expect(weekIdOf('2026-01-01')).toBe('2026-W01');
    expect(weekIdOf('2027-01-01')).toBe('2026-W53');
    expect(weekIdOf('2025-12-29')).toBe('2026-W01');
  });

  it('lists Monday to Sunday', () => {
    expect(weekDates('2026-W51')).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
    expect(weekDates('2026-W01')[0]).toBe('2025-12-29');
  });

  it('moves between weeks across years', () => {
    expect(shiftWeek('2026-W53', 1)).toBe('2027-W01');
    expect(shiftWeek('2027-W01', -1)).toBe('2026-W53');
  });

  it('labels ranges in Polish', () => {
    expect(weekRangeLabel(weekDates('2026-W51'))).toBe('14–20 grudnia 2026');
    expect(weekRangeLabel(weekDates('2026-W53'))).toBe('28 grudnia 2026 – 3 stycznia 2027');
  });

  it('converts Google instants to Warsaw local time', () => {
    expect(localDateTime('2026-12-14T15:00:00Z', 'Europe/Warsaw')).toEqual({ date: '2026-12-14', time: '16:00' });
    expect(localDateTime('2026-07-01T22:30:00Z', 'Europe/Warsaw')).toEqual({ date: '2026-07-02', time: '00:30' });
  });
});
