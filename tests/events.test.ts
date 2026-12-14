import { describe, expect, it } from 'vitest';
import { occurrences, overlaps, withoutCopies } from '@/lib/domain/events';

const at = (date: string, start: string, end: string) => ({ title: 't', date, start, end });

describe('overlaps', () => {
  it('detects shared time but not touching edges', () => {
    expect(overlaps(at('2026-12-16', '16:00', '17:00'), at('2026-12-16', '16:30', '18:00'))).toBe(true);
    expect(overlaps(at('2026-12-16', '16:00', '17:00'), at('2026-12-16', '17:00', '18:00'))).toBe(false);
    expect(overlaps(at('2026-12-16', '9:00', '10:00'), at('2026-12-16', '09:30', '09:45'))).toBe(true);
    expect(overlaps(at('2026-12-16', '16:00', '17:00'), at('2026-12-17', '16:00', '17:00'))).toBe(false);
  });

  it('treats all-day events as whole days, endDate inclusive', () => {
    const trip = { title: 'Urlop', date: '2026-12-19', allDay: true, endDate: '2026-12-21' };
    expect(overlaps(trip, at('2026-12-21', '23:00', '23:30'))).toBe(true);
    expect(overlaps(trip, at('2026-12-22', '00:00', '01:00'))).toBe(false);
    expect(overlaps(trip, at('2026-12-18', '22:00', '23:59'))).toBe(false);
  });
});

describe('withoutCopies', () => {
  it('drops guest copies of events kept from the family calendar', () => {
    const fam = [{ id: 'f', uid: 'u1', title: 'Skate', date: '2026-12-16' }];
    const own = [
      { id: 'a', uid: 'u1', title: 'Skate', date: '2026-12-16' },
      { id: 'b', uid: 'u2', title: 'Basen', date: '2026-12-16' },
      { id: 'c', title: 'no uid', date: '2026-12-16' },
    ];
    expect(withoutCopies(own, fam).map((e) => e.id)).toEqual(['b', 'c']);
  });
});

describe('occurrences', () => {
  const skate = { title: 'Skatepark', date: '2026-12-15', start: '15:30', end: '17:30' }; // Tuesday

  it('expands a weekly series on the chosen weekdays, starting on the first match', () => {
    const dates = occurrences({ ...skate, repeat: { weekdays: [1, 3], until: '2026-12-28' } }).map((o) => o.date);
    expect(dates).toEqual(['2026-12-16', '2026-12-21', '2026-12-23', '2026-12-28']);
  });

  it('returns a single event unchanged and refuses bad ranges', () => {
    expect(occurrences(skate)).toEqual([skate]);
    expect(() => occurrences({ ...skate, repeat: { weekdays: [1], until: '2028-01-01' } })).toThrow(/year/);
    expect(() => occurrences({ ...skate, repeat: { weekdays: [1], until: '2026-12-20' } })).toThrow(/No repeat weekday/);
  });
});
