export type CalendarScheme = 'diaspora' | 'israel';
export type CalendarLabel = {
  kind: 'shabbat' | 'holiday';
  phase: 'day' | 'evening';
  key: string;
  label: string;
};

type Calendar = {
  status: 'ready' | 'unavailable';
  scheme: CalendarScheme;
  byDate: Record<string, CalendarLabel[]>;
};

type HebrewDate = { month: string; day: number };
type Observance = { key: string; name: string; day?: number };
const dayMs = 86_400_000;

function getHebrewFormatter() {
  return new Intl.DateTimeFormat('en-US-u-ca-hebrew-nu-latn', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
  });
}

function hebrewDate(formatter: Intl.DateTimeFormat, epoch: number): HebrewDate {
  const parts = formatter.formatToParts(epoch);
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  if (!month || !Number.isInteger(day) || day < 1 || day > 30)
    throw new Error('The runtime did not return a Hebrew calendar date.');
  return { month, day };
}

// This is an explicit major-observance display policy, not a zmanim or
// halachic rules engine. Minor and modern observances remain out of scope.
function observances(
  dates: HebrewDate[],
  index: number,
  scheme: CalendarScheme,
): Observance[] {
  const { month, day } = dates[index];
  const israel = scheme === 'israel';
  switch (month) {
    case 'Tishri':
    case 'Tishrei':
      if (day <= 2)
        return [{ key: 'rosh-hashanah', name: 'Rosh Hashanah', day }];
      if (day === 10) return [{ key: 'yom-kippur', name: 'Yom Kippur' }];
      if (day >= 15 && day <= 21)
        return [{ key: 'sukkot', name: 'Sukkot', day: day - 14 }];
      if (day === 22) {
        const labels = [{ key: 'shemini-atzeret', name: 'Shemini Atzeret' }];
        if (israel)
          labels.push({ key: 'simchat-torah', name: 'Simchat Torah' });
        return labels;
      }
      if (day === 23 && !israel)
        return [{ key: 'simchat-torah', name: 'Simchat Torah' }];
      break;
    case 'Kislev':
    case 'Tevet':
      // Kislev can have 29 or 30 days, so count civil days since 25 Kislev.
      for (let since = 0; since < 8; since++) {
        const candidate = dates[index - since];
        if (candidate?.month === 'Kislev' && candidate.day === 25)
          return [{ key: 'hanukkah', name: 'Hanukkah', day: since + 1 }];
      }
      break;
    case 'Adar':
    case 'Adar II':
    case 'Adar 2':
      if (day === 14) return [{ key: 'purim', name: 'Purim' }];
      break;
    case 'Nisan':
    case 'Nissan':
      if (day >= 15 && day <= (israel ? 21 : 22))
        return [{ key: 'pesach', name: 'Pesach', day: day - 14 }];
      break;
    case 'Sivan':
      if (day === 6 || (!israel && day === 7))
        return [
          {
            key: 'shavuot',
            name: 'Shavuot',
            day: israel ? undefined : day - 5,
          },
        ];
      break;
  }
  return [];
}

/** Work from household-local civil date keys, never server/browser time zone. */
export function calendarForWeek(
  monday: string,
  scheme: CalendarScheme = 'diaspora',
  formatterFactory = getHebrewFormatter,
): Calendar {
  const first = Date.parse(monday + 'T12:00:00.000Z');
  const byDate: Calendar['byDate'] = {};
  const civilDates = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(first + offset * dayMs);
    const key = date.toISOString().slice(0, 10);
    const weekday = date.getUTCDay();
    byDate[key] =
      weekday === 5
        ? [
            {
              kind: 'shabbat',
              phase: 'evening',
              key: 'shabbat',
              label: 'Shabbat begins',
            },
          ]
        : weekday === 6
          ? [
              {
                kind: 'shabbat',
                phase: 'day',
                key: 'shabbat',
                label: 'Shabbat',
              },
            ]
          : [];
    return key;
  });
  try {
    const formatter = formatterFactory();
    if (formatter.resolvedOptions().calendar !== 'hebrew')
      throw new Error('This runtime does not support the Hebrew calendar.');
    // Seven lookback days for Hanukkah, plus the next Monday for Sunday evening.
    const dates = Array.from({ length: 15 }, (_, index) =>
      hebrewDate(formatter, first + (index - 7) * dayMs),
    );
    const days = Array.from({ length: 8 }, (_, index) =>
      observances(dates, index + 7, scheme),
    );
    for (const [index, date] of civilDates.entries()) {
      const current = days[index];
      for (const event of current)
        byDate[date].push({
          kind: 'holiday',
          phase: 'day',
          key: event.key,
          label: event.day ? `${event.name} (day ${event.day})` : event.name,
        });
      for (const event of days[index + 1])
        if (!current.some(({ key }) => key === event.key))
          byDate[date].push({
            kind: 'holiday',
            phase: 'evening',
            key: event.key,
            label: `${event.name} begins`,
          });
    }
    return { status: 'ready', scheme, byDate };
  } catch {
    return { status: 'unavailable', scheme, byDate };
  }
}
