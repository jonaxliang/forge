export function formatManagementTimestamp(value: string, timeZone?: string) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value.slice(0, 16).replace("T", " ");
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric"
  }).formatToParts(date);
  const partByType = Object.fromEntries(
    parts.map((part) => [part.type, part.value])
  );

  return `${partByType.year}-${partByType.month}-${partByType.day} ${partByType.hour}:${partByType.minute}`;
}
