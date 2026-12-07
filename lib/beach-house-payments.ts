export const beachHousePayments = [
  { key: "january", id: "2027-01-15", label: "January", roomCents: 50000, href: "https://cash.app/f/POOL?id=0c9zfc2r", reminderOffsets: [14, 7, 1, 0] },
  { key: "april", id: "2027-04-12", label: "April", roomCents: 46200, href: "https://cash.app/f/POOL?id=nyi1n898", reminderOffsets: [14, 7, 0] },
] as const;

const dayMs = 86400000;
const timestamp = (date: string) => Date.parse(date + "T00:00:00Z");

export function easternDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return [part("year"), part("month"), part("day")].join("-");
}

export function beachDateLabel(date: string) {
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(timestamp(date));
}

export function beachWeeksRemaining(today: string, deadline: string) {
  return Math.max(0, Math.ceil((timestamp(deadline) - timestamp(today)) / (7 * dayMs)));
}

export function dueReminders(today: string) {
  return beachHousePayments.flatMap((payment) => {
    const days = (timestamp(payment.id) - timestamp(today)) / dayMs;
    return payment.reminderOffsets.some((offset) => offset === days) ? [{ payment, days }] : [];
  });
}

export function beachWeeklyInstallments(balance: number, deadline: string, today: string, registered: string) {
  const start = [registered, today].sort()[1];
  const count = Math.min(balance, Math.max(1, beachWeeksRemaining(start, deadline)));
  if (!count) return [];
  const base = Math.floor(balance / count);
  const extra = balance % count;
  const last = Math.max(timestamp(deadline), timestamp(start));
  return Array.from({ length: count }, (_, index) => ({
    date: new Date(last - (count - index - 1) * 7 * dayMs).toISOString().slice(0, 10),
    cents: base + Number(index < extra),
  }));
}
