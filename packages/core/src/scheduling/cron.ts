const fieldRanges: ReadonlyArray<readonly [number, number]> = [
  [0, 59], // minute
  [0, 23], // hour
  [1, 31], // day of month
  [1, 12], // month
  [0, 6] // day of week (0 = Sunday)
];

export function isValidCronExpression(expression: string): boolean {
  const fields = expression.trim().split(/\s+/);

  if (fields.length !== 5) {
    return false;
  }

  return fields.every((field, index) => {
    const [min, max] = fieldRanges[index];
    return parseCronField(field, min, max) !== null;
  });
}

export function matchesCronExpression(expression: string, date: Date): boolean {
  const fields = expression.trim().split(/\s+/);

  if (fields.length !== 5) {
    return false;
  }

  const values = [
    date.getMinutes(),
    date.getHours(),
    date.getDate(),
    date.getMonth() + 1,
    date.getDay()
  ];

  for (let index = 0; index < 5; index += 1) {
    const [min, max] = fieldRanges[index];
    const allowed = parseCronField(fields[index], min, max);

    if (!allowed || !allowed.has(values[index])) {
      return false;
    }
  }

  return true;
}

function parseCronField(
  field: string,
  min: number,
  max: number
): Set<number> | null {
  const result = new Set<number>();
  const parts = field.split(",");

  for (const part of parts) {
    if (!part) {
      return null;
    }

    const [rangePart, stepPart, ...extra] = part.split("/");
    if (extra.length > 0) {
      return null;
    }

    const step = stepPart === undefined ? 1 : parsePositiveInt(stepPart);
    if (step === null || step <= 0) {
      return null;
    }

    let start: number;
    let end: number;

    if (rangePart === "*") {
      start = min;
      end = max;
    } else if (rangePart.includes("-")) {
      const [rawStart, rawEnd, ...extraRange] = rangePart.split("-");
      if (extraRange.length > 0) {
        return null;
      }
      const parsedStart = parseNonNegativeInt(rawStart);
      const parsedEnd = parseNonNegativeInt(rawEnd);

      if (
        parsedStart === null ||
        parsedEnd === null ||
        parsedStart < min ||
        parsedEnd > max ||
        parsedStart > parsedEnd
      ) {
        return null;
      }

      start = parsedStart;
      end = parsedEnd;
    } else {
      const parsedSingle = parseNonNegativeInt(rangePart);

      if (parsedSingle === null || parsedSingle < min || parsedSingle > max) {
        return null;
      }

      start = parsedSingle;
      end = stepPart === undefined ? parsedSingle : max;
    }

    for (let value = start; value <= end; value += step) {
      result.add(value);
    }
  }

  return result.size > 0 ? result : null;
}

function parseNonNegativeInt(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null;
  }

  return Number.parseInt(value, 10);
}

function parsePositiveInt(value: string): number | null {
  const parsed = parseNonNegativeInt(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}
