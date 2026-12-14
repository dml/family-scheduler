import path from 'node:path';
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { buildSheetModel, chunkQuestions, FAMILY_COLOR, type SheetBlock, type SheetModel } from '../domain/sheetModel';
import type { WeekData } from '../domain/types';

/**
 * The printed weekly sheet: landscape A4, 5 mm margins, no points.
 * Page 1: hour-grid calendar · questions of the day · long-task Gantt. Page 2+: answer boxes.
 * Mirrors the approved mockup; geometry is in PDF points (1 pt = 1/72 in).
 */

const FONT_DIR = path.join(process.cwd(), 'assets', 'fonts');
let fontsRegistered = false;
function registerFonts() {
  if (fontsRegistered) return;
  Font.register({
    family: 'Inter',
    fonts: [
      { src: path.join(FONT_DIR, 'Inter_400Regular.ttf'), fontWeight: 400 },
      { src: path.join(FONT_DIR, 'Inter_600SemiBold.ttf'), fontWeight: 600 },
      { src: path.join(FONT_DIR, 'Inter_700Bold.ttf'), fontWeight: 700 },
    ],
  });
  Font.register({ family: 'SpaceGrotesk', src: path.join(FONT_DIR, 'SpaceGrotesk_700Bold.ttf'), fontWeight: 700 });
  Font.registerHyphenationCallback((word) => [word]);
  fontsRegistered = true;
}

// ---- geometry ---------------------------------------------------------------
const PAGE_W = 841.89;
const PAGE_H = 595.28;
const MARGIN = 14.17; // 5 mm
const CONTENT_W = PAGE_W - 2 * MARGIN;
const CONTENT_H = PAGE_H - 2 * MARGIN;
const AXIS_W = 33;
const BORDER = 0.75;
const COL_W = (CONTENT_W - 2 * BORDER - AXIS_W) / 7;
const HEADER_H = 30;
const GAP = 6;
const DAY_HEAD_H = 18;
const STRIP_H = 16;
const QUESTIONS_ROW_H = 44;
const GANTT_ROW_H = 20;

const INK = '#111827';
const MUTED = '#4b5563';
const RULE = '#b8bfc9';
const HOUR_RULE = '#e3e6ea';
const HEAD_BG = '#f3f4f6';
const WEEKEND_HEAD_BG = '#e8ebf0';
const WEEKEND_BG = '#f6f7f9';
const LESSON_BG = '#eceff3';

/** Mixes a hex color with white: a print-safe tint (no transparency). */
export function tint(hex: string, amount = 0.1): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(255 - (255 - c) * amount);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => mix(c).toString(16).padStart(2, '0')).join('')}`;
}

const s = StyleSheet.create({
  page: { padding: MARGIN, fontFamily: 'Inter', fontSize: 9, color: '#1f2937', backgroundColor: '#ffffff' },
  header: { height: HEADER_H, flexDirection: 'row', alignItems: 'flex-end', paddingBottom: 4, marginBottom: GAP },
  name: { fontFamily: 'SpaceGrotesk', fontWeight: 700, fontSize: 21, lineHeight: 1, color: INK, marginRight: 12 },
  weekLabel: { fontSize: 9.75, fontWeight: 600, letterSpacing: 0.6, color: MUTED, marginBottom: 3 },
  box: { borderWidth: BORDER, borderColor: RULE, borderRadius: 6, overflow: 'hidden' },
  strip: { height: STRIP_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, backgroundColor: HEAD_BG, borderBottomWidth: BORDER, borderBottomColor: RULE },
  stripTitle: { fontSize: 9, fontWeight: 700, letterSpacing: 0.5, marginRight: 8 },
  stripNote: { fontSize: 9, color: MUTED },
  dayHeadRow: { height: DAY_HEAD_H, flexDirection: 'row', backgroundColor: HEAD_BG, borderBottomWidth: 1.1, borderBottomColor: RULE },
  dayHead: { width: COL_W, borderLeftWidth: BORDER, borderLeftColor: RULE, paddingHorizontal: 6, justifyContent: 'center' },
  dayHeadText: { fontSize: 9.75, fontWeight: 700, color: INK },
  dayHeadDate: { fontWeight: 400, color: MUTED },
});

function bodyHeight(ganttRows: number): number {
  const ganttH = STRIP_H + Math.max(ganttRows, 1) * GANTT_ROW_H + 3 + 2 * BORDER;
  const questionsH = STRIP_H + QUESTIONS_ROW_H + 2 * BORDER;
  const calendarChrome = DAY_HEAD_H + 1.1 + 2 * BORDER;
  return CONTENT_H - (HEADER_H + GAP) - calendarChrome - GAP - questionsH - GAP - ganttH;
}

function blockStyle(kind: SheetBlock['kind'], accent: string) {
  if (kind === 'lesson') return { borderWidth: BORDER, borderColor: RULE, borderStyle: 'solid' as const, backgroundColor: LESSON_BG };
  if (kind === 'event') return { borderWidth: 1.1, borderColor: accent, borderStyle: 'solid' as const, backgroundColor: tint(accent) };
  return { borderWidth: 1.1, borderColor: '#374151', borderStyle: 'dashed' as const, backgroundColor: '#ffffff' };
}

function Header({ model, suffix }: { model: SheetModel; suffix?: string }) {
  return (
    <View style={[s.header, { borderBottomWidth: 1.5, borderBottomColor: model.person.color }]}>
      <Text style={s.name}>{model.person.name}</Text>
      <Text style={s.weekLabel}>{(suffix ? `${model.title} · ${suffix}` : model.title).toUpperCase()}</Text>
    </View>
  );
}

function Calendar({ model, bodyH }: { model: SheetModel; bodyH: number }) {
  const accent = model.person.color;
  return (
    <View style={s.box}>
      <View style={s.dayHeadRow}>
        <View style={{ width: AXIS_W }} />
        {model.days.map((d) => (
          <View key={d.date} style={[s.dayHead, { backgroundColor: d.weekend ? WEEKEND_HEAD_BG : HEAD_BG }]}>
            <Text style={s.dayHeadText}>
              {d.short} <Text style={s.dayHeadDate}>{d.ddmm}</Text>
            </Text>
          </View>
        ))}
      </View>
      <View style={{ position: 'relative', height: bodyH }}>
        {model.days.map((d, i) => (
          <View
            key={`bg-${d.date}`}
            style={{ position: 'absolute', top: 0, bottom: 0, left: AXIS_W + i * COL_W, width: COL_W, borderLeftWidth: BORDER, borderLeftColor: RULE, backgroundColor: d.weekend ? WEEKEND_BG : '#ffffff' }}
          />
        ))}
        {model.hours.map((h) => (
          <View key={`line-${h.label}`} style={{ position: 'absolute', left: AXIS_W, right: 0, top: h.frac * bodyH, borderTopWidth: BORDER, borderTopColor: HOUR_RULE }} />
        ))}
        {model.hours.map((h) => (
          <Text key={`hour-${h.label}`} style={{ position: 'absolute', top: h.frac * bodyH + 1.5, left: 0, width: AXIS_W - 4, textAlign: 'right', fontSize: 9, color: MUTED }}>
            {h.label}
          </Text>
        ))}
        {model.days.flatMap((d, i) =>
          d.blocks.map((b, j) => {
            const top = b.startFrac * bodyH + 0.5;
            const height = Math.max((b.endFrac - b.startFrac) * bodyH - 1.1, 13);
            const twoLine = b.twoLine && height >= 21;
            const label = twoLine ? b.timeLabel : b.startLabel;
            return (
              <View
                key={`b-${d.date}-${j}`}
                style={{ position: 'absolute', top, height, left: AXIS_W + i * COL_W + 2.25, width: COL_W - 4.5, borderRadius: 2.5, paddingHorizontal: 3, paddingVertical: 0, justifyContent: 'center', overflow: 'hidden', ...blockStyle(b.kind, b.family ? FAMILY_COLOR : accent) }}
              >
                {twoLine ? (
                  <>
                    <Text style={{ fontSize: 9, fontWeight: 700, color: INK, lineHeight: 1.05, maxLines: 1 }}>
                      {label}
                    </Text>
                    <Text style={{ fontSize: 9, color: INK, lineHeight: 1.05, maxLines: 1, textOverflow: 'ellipsis' }}>
                      {b.title}
                    </Text>
                  </>
                ) : (
                  <Text style={{ fontSize: 9, color: INK, lineHeight: 1, maxLines: 1, textOverflow: 'ellipsis' }}>
                    {label ? <Text style={{ fontWeight: 700 }}>{label} </Text> : null}
                    {b.title}
                  </Text>
                )}
              </View>
            );
          }),
        )}
      </View>
    </View>
  );
}

function Questions({ model }: { model: SheetModel }) {
  const accent = model.person.color;
  return (
    <View style={[s.box, { marginTop: GAP }]}>
      <View style={s.strip}>
        <Text style={[s.stripTitle, { color: accent }]}>PYTANIA DNIA</Text>
        <Text style={s.stripNote}>dowiedz się w ciągu dnia, a odpowiedź zapisz na stronie 2</Text>
      </View>
      <View style={{ flexDirection: 'row', height: QUESTIONS_ROW_H }}>
        <View style={{ width: AXIS_W }} />
        {model.days.map((d) => (
          <View key={d.date} style={{ width: COL_W, borderLeftWidth: BORDER, borderLeftColor: RULE, backgroundColor: d.weekend ? WEEKEND_BG : '#ffffff', padding: 4 }}>
            {d.questions.map((q) => (
              <Text key={q.id} style={{ fontSize: 9, lineHeight: 1.15, maxLines: 4, textOverflow: 'ellipsis' }}>
                <Text style={{ fontWeight: 700, color: accent }}>{q.label} </Text>
                {q.text}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

function Gantt({ model }: { model: SheetModel }) {
  const accent = model.person.color;
  const rows = Math.max(model.gantt.length, 1);
  const radius = (before: boolean, after: boolean) => ({
    borderTopLeftRadius: before ? 0 : 4,
    borderBottomLeftRadius: before ? 0 : 4,
    borderTopRightRadius: after ? 0 : 4,
    borderBottomRightRadius: after ? 0 : 4,
  });
  return (
    <View style={[s.box, { marginTop: GAP }]}>
      <View style={s.strip}>
        <Text style={[s.stripTitle, { color: accent }]}>DŁUŻSZE ZADANIA</Text>
        <Text style={s.stripNote}>
          od kiedy do kiedy · ← → zadanie trwa dłużej niż ten tydzień{model.ganttOverflow ? ` · +${model.ganttOverflow} więcej w aplikacji` : ''}
        </Text>
      </View>
      <View style={{ position: 'relative', height: rows * GANTT_ROW_H + 3 }}>
        {model.days.map((d, i) => (
          <View key={d.date} style={{ position: 'absolute', top: 0, bottom: 0, left: AXIS_W + i * COL_W, width: COL_W, borderLeftWidth: BORDER, borderLeftColor: RULE, backgroundColor: d.weekend ? WEEKEND_BG : '#ffffff' }} />
        ))}
        {model.gantt.map((g, r) => (
          <View
            key={g.id}
            style={{
              position: 'absolute',
              top: r * GANTT_ROW_H + 3,
              height: GANTT_ROW_H - 4,
              left: AXIS_W + g.fromCol * COL_W + 3,
              width: (g.toCol - g.fromCol + 1) * COL_W - 6,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 6,
              borderWidth: 1.1,
              borderColor: g.family ? FAMILY_COLOR : accent,
              backgroundColor: tint(g.family ? FAMILY_COLOR : accent),
              overflow: 'hidden',
              ...radius(g.continuesBefore, g.continuesAfter),
            }}
          >
            {g.continuesBefore ? <Text style={{ color: accent, marginRight: 4 }}>←</Text> : null}
            <Text style={{ fontWeight: 700, color: INK, marginRight: 5, maxLines: 1 }}>
              {g.title}
            </Text>
            <Text style={{ color: '#374151', flexGrow: 1, maxLines: 1 }}>
              {g.span}
            </Text>
            {g.continuesAfter ? <Text style={{ color: accent }}>→</Text> : null}
          </View>
        ))}
      </View>
    </View>
  );
}

function AnswerPage({ model, questions, pageIndex, pageCount }: { model: SheetModel; questions: SheetModel['questions']; pageIndex: number; pageCount: number }) {
  const accent = model.person.color;
  const cardH = (CONTENT_H - HEADER_H - GAP - 3 * 9) / 3;
  const cardW = (CONTENT_W - 10) / 2;
  const isLast = pageIndex === pageCount - 1;
  const line = { height: 17, borderBottomWidth: BORDER, borderBottomColor: '#9ca3af' };
  return (
    <Page size="A4" orientation="landscape" style={s.page}>
      <Header model={model} suffix={pageCount > 1 ? `odpowiedzi ${pageIndex + 1}/${pageCount}` : 'odpowiedzi'} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
        {questions.map((q) => (
          <View key={q.id} style={[s.box, { width: cardW, height: cardH, padding: 9, marginBottom: 9 }]}>
            <Text style={{ fontSize: 9, fontWeight: 600, color: MUTED }}>
              <Text style={{ fontWeight: 700, color: accent }}>{q.label}</Text> · {q.dayLabel}
            </Text>
            <Text style={{ fontSize: 9.75, fontWeight: 600, color: INK, marginTop: 4, maxLines: 2 }}>
              {q.text}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 6 }}>
              <Text style={{ fontSize: 9, color: MUTED, marginRight: 6 }}>Kto odpowiedział:</Text>
              <View style={[line, { flexGrow: 1 }]} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 4 }}>
              <Text style={{ fontSize: 9, color: MUTED, marginRight: 6 }}>Odpowiedź:</Text>
              <View style={[line, { flexGrow: 1 }]} />
            </View>
            <View style={[line, { marginTop: 4 }]} />
            <View style={[line, { marginTop: 4 }]} />
          </View>
        ))}
        {isLast ? (
          <View style={[s.box, { width: cardW, height: cardH, padding: 9, marginBottom: 9 }]}>
            <Text style={{ fontSize: 9, fontWeight: 700, letterSpacing: 0.5, color: accent }}>NOTATKI</Text>
            {[0, 1, 2, 3, 4].map((i) => (
              <View key={i} style={{ height: 19, borderBottomWidth: BORDER, borderBottomColor: '#d1d5db' }} />
            ))}
          </View>
        ) : null}
      </View>
    </Page>
  );
}

export function WeeklySheetDocument({ weeks }: { weeks: WeekData[] }) {
  registerFonts();
  return (
    <Document title="Family Scheduler – plan tygodnia" author="Family Scheduler" language="pl">
      {weeks.flatMap((week) => {
        const model = buildSheetModel(week);
        const bodyH = bodyHeight(model.gantt.length);
        const pages = chunkQuestions(model.questions);
        return [
          <Page key={`${week.person.id}-p1`} size="A4" orientation="landscape" style={s.page}>
            <Header model={model} />
            <Calendar model={model} bodyH={bodyH} />
            <Questions model={model} />
            <Gantt model={model} />
          </Page>,
          ...pages.map((qs, i) => <AnswerPage key={`${week.person.id}-a${i}`} model={model} questions={qs} pageIndex={i} pageCount={pages.length} />),
        ];
      })}
    </Document>
  );
}

/** Renders one or more people's weeks into a single PDF. */
export async function renderWeeklySheet(weeks: WeekData[]): Promise<Buffer> {
  return renderToBuffer(<WeeklySheetDocument weeks={weeks} />);
}
