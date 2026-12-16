export function moveWeek(monday, weeks) {
  const date = new Date(monday + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + weeks * 7);
  return date.toISOString().slice(0, 10);
}

function reduce(numerator, denominator) {
  let left = numerator;
  let right = denominator;
  while (right !== 0n) [left, right] = [right, left % right];
  return {
    numerator: (numerator / left).toString(),
    denominator: (denominator / left).toString(),
  };
}

export function readAmount(input) {
  const text = input.trim();
  if (!text) return null;
  if (text.length <= 24) {
    const decimal = /^(\d+)(?:\.(\d+))?$/.exec(text);
    if (decimal) {
      const digits = decimal[2] ?? '';
      return reduce(BigInt(decimal[1] + digits), 10n ** BigInt(digits.length));
    }
    const fraction = /^(?:(\d+)\s+)?(\d+)\/(\d+)$/.exec(text);
    if (fraction) {
      const part = BigInt(fraction[2]);
      const whole = BigInt(fraction[1] ?? '0');
      const divisor = BigInt(fraction[3]);
      if (divisor > 0n && (!fraction[1] || part < divisor)) {
        return reduce(whole * divisor + part, divisor);
      }
    }
  }
  throw new Error('Use a whole number, decimal, or fraction such as 1 1/2.');
}

export function showAmount(amount) {
  if (!amount) return 'As needed';
  const numerator = BigInt(amount.numerator);
  const denominator = BigInt(amount.denominator);
  const whole = numerator / denominator;
  const remainder = numerator % denominator;
  if (!remainder) return whole.toString();
  return [
    whole ? whole.toString() : '',
    remainder.toString() + '/' + denominator.toString(),
  ]
    .filter(Boolean)
    .join(' ');
}
