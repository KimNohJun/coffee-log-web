const dayInMilliseconds = 86_400_000;

function calendarDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;

  // Compare date-only values at UTC midnight so time zones and 23-hour days do not affect the count.
  const date = new Date(value + "T00:00:00Z");
  const time = date.getTime();
  return Number.isFinite(time) && date.toISOString().slice(0, 10) === value ? time : NaN;
}

export function roastDay(roastDate, brewDate) {
  const days = (calendarDay(brewDate) - calendarDay(roastDate)) / dayInMilliseconds;
  return days >= 0 ? days : null;
}

export function today() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}
