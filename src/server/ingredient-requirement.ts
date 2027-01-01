export type ExactAmount = { numerator: string; denominator: string };

export function reducedAmount(
  numerator: bigint,
  denominator: bigint,
): ExactAmount {
  if (numerator < 0n || denominator <= 0n)
    throw new RangeError('Invalid shopping amount');
  let a = numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  return {
    numerator: String(numerator / a),
    denominator: String(denominator / a),
  };
}

type Unit = { name: string; numerator: bigint; denominator: bigint };
const units = new Map<string, Unit>();

function unit(names: string[], name: string, numerator = 1n, denominator = 1n) {
  for (const alias of names) units.set(alias, { name, numerator, denominator });
}
unit(['cup', 'cups'], 'cup');
unit(['tbsp', 'tablespoon', 'tablespoons'], 'cup', 1n, 16n);
unit(['tsp', 'teaspoon', 'teaspoons'], 'cup', 1n, 48n);
unit(['g', 'gram', 'grams'], 'g');
unit(['kg', 'kilogram', 'kilograms'], 'g', 1000n);
// Pounds are unequivocally weight; leave ounces ambiguous and imperial
// weights separate from metric weights in the first pass.
unit(['lb', 'lbs', 'pound', 'pounds'], 'lb');
unit(['mg', 'milligram', 'milligrams'], 'g', 1n, 1000n);
unit(['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'], 'ml');
unit(['l', 'liter', 'liters', 'litre', 'litres'], 'ml', 1000n);
unit(['each'], 'each');

const fractions: Record<string, [bigint, bigint]> = {
  '¼': [1n, 4n],
  '½': [1n, 2n],
  '¾': [3n, 4n],
  '⅓': [1n, 3n],
  '⅔': [2n, 3n],
  '⅛': [1n, 8n],
  '⅜': [3n, 8n],
  '⅝': [5n, 8n],
  '⅞': [7n, 8n],
  '⅕': [1n, 5n],
  '⅖': [2n, 5n],
  '⅗': [3n, 5n],
  '⅘': [4n, 5n],
  '⅙': [1n, 6n],
  '⅚': [5n, 6n],
};

// Only common, clearly countable foods lose their plural. Preparation,
// variety, and forms from the rest of the name stay part of the identity.
const countWords = new Map(
  [
    ['egg', 'eggs'],
    ['onion', 'onions'],
    ['tomato', 'tomatoes'],
    ['potato', 'potatoes'],
    ['carrot', 'carrots'],
    ['pepper', 'peppers'],
    ['lemon', 'lemons'],
    ['lime', 'limes'],
    ['orange', 'oranges'],
    ['avocado', 'avocados'],
    ['apple', 'apples'],
    ['banana', 'bananas'],
    ['cucumber', 'cucumbers'],
    ['mushroom', 'mushrooms'],
    ['zucchini', 'zucchinis'],
    ['shallot', 'shallots'],
    ['scallion', 'scallions'],
    ['radish', 'radishes'],
    ['celery stalk', 'celery stalks'],
    ['garlic clove', 'garlic cloves'],
    ['chicken breast', 'chicken breasts'],
    ['chicken thigh', 'chicken thighs'],
    ['chicken drumstick', 'chicken drumsticks'],
  ].flatMap(([single, plural]) => [
    [single, single],
    [plural, single],
  ]),
);

for (const alias of [
  'clove garlic',
  'cloves garlic',
  'clove of garlic',
  'cloves of garlic',
])
  countWords.set(alias, 'garlic clove');

function normalize(text: string) {
  return text.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function foodName(text: string): { name: string; countable: boolean } | null {
  const normalized = normalize(text);
  if (
    !/^[\p{L}\p{M}][\p{L}\p{M}'’ -]{0,159}$/u.test(normalized) ||
    /\b(?:or|and|to taste|as needed|plus|about|optional|divided|packages?|packs?|packets?|bags?|bottles?|jars?|cans?|cartons?|boxes|box|containers?|tubes?|gr|oz|ounces?|lbs?|pounds?|pinch(?:es)?|dash(?:es)?|handfuls?|bunch(?:es)?)\b/u.test(
      normalized,
    )
  )
    return null;
  for (const [ending, single] of countWords) {
    if (normalized === ending || normalized.endsWith(' ' + ending)) {
      return {
        name: normalized.slice(0, normalized.length - ending.length) + single,
        countable: true,
      };
    }
  }
  return { name: normalized, countable: false };
}

function readQuantity(
  rawText: string,
): { quantity: ExactAmount; tail: string } | null {
  // No approximation or range syntax; quantity must precede a name/unit.
  const text = normalize(rawText);
  if (text.length > 360) return null;
  const unicode = text.match(/^(\d{1,9})?\s*([¼½¾⅓⅔⅛⅜⅝⅞⅕⅖⅗⅘⅙⅚])\s+(.+)$/u);
  if (unicode) {
    const [n, d] = fractions[unicode[2]];
    return {
      quantity: reducedAmount(BigInt(unicode[1] ?? '0') * d + n, d),
      tail: unicode[3],
    };
  }
  const fraction = text.match(
    /^(?:(\d{1,9}) )?(\d{1,9})\s*[\/⁄]\s*(\d{1,9}) (.+)$/u,
  );
  if (fraction) {
    const d = BigInt(fraction[3]),
      n = BigInt(fraction[2]);
    if (d === 0n || (fraction[1] && n >= d)) return null;
    return {
      quantity: reducedAmount(BigInt(fraction[1] ?? '0') * d + n, d),
      tail: fraction[4],
    };
  }
  const decimal = text.match(/^(\d{1,9})(?:\.(\d{1,9}))? (.+)$/u);
  if (!decimal) return null;
  const places = decimal[2] ?? '';
  return {
    quantity: reducedAmount(
      BigInt(decimal[1] + places),
      10n ** BigInt(places.length),
    ),
    tail: decimal[3],
  };
}

type Parsed = {
  name: string;
  countable: boolean;
  quantity: ExactAmount;
  unit: Unit;
};

function parse(rawText: string): Parsed | null {
  const led = readQuantity(rawText);
  if (!led) return null;
  const [first, ...words] = led.tail.split(' ');
  const knownUnit = units.get(first.replace(/\.$/u, ''));
  const foodText = knownUnit
    ? (words[0] === 'of' ? words.slice(1) : words).join(' ')
    : led.tail;
  // Chopping one whole onion does not change the count, but prep on measured
  // ingredients is not discarded (e.g. a cup of chopped vs whole nuts).
  const food =
    foodName(foodText) ??
    (!knownUnit
      ? foodName(
          foodText.replace(/, (?:chopped|diced|sliced|minced|peeled)$/u, ''),
        )
      : null);
  if (!food || (!knownUnit && !food.countable)) return null;
  return {
    ...food,
    quantity: led.quantity,
    unit: knownUnit ?? units.get('each')!,
  };
}

function canonical(amount: ExactAmount, unit: Unit): ExactAmount {
  return reducedAmount(
    BigInt(amount.numerator) * unit.numerator,
    BigInt(amount.denominator) * unit.denominator,
  );
}

/** Totals are added up in cups; show small ones in spoons, not "1/48 cup". */
export function readableVolume(amount: ExactAmount, unit: string | null) {
  const n = BigInt(amount.numerator);
  const d = BigInt(amount.denominator);
  if (unit !== 'cup' || n * 4n >= d) return { amount, unit };
  // Whole or half tablespoons only; anything finer reads better in teaspoons.
  return n * 16n >= d && (n * 32n) % d === 0n
    ? { amount: reducedAmount(n * 16n, d), unit: 'tbsp' }
    : { amount: reducedAmount(n * 48n, d), unit: 'tsp' };
}

export function normalizeRequirement(input: {
  rawText: string;
  name: string | null;
  amount: ExactAmount | null;
  unitCode: string | null;
  originalUnit: string | null;
}): { key: string; name: string; amount: ExactAmount; unit: string } | null {
  const raw = parse(input.rawText);
  const explicitName = input.name ? foodName(input.name) : null;
  const statedUnit = input.unitCode ?? input.originalUnit;
  const explicitUnit = statedUnit ? units.get(normalize(statedUnit)) : null;
  if (statedUnit && !explicitUnit) return null;
  if (input.name && !explicitName) {
    if (!input.amount || !explicitUnit) return null;
    // Legacy explicitly named identities such as "5-spice powder" need no
    // raw-text inference, but do not match inferred ingredient groups.
    const name = normalize(input.name);
    return {
      key: `explicit:${explicitUnit.name}:${name}`,
      name,
      amount: canonical(input.amount, explicitUnit),
      unit: explicitUnit.name,
    };
  }
  const name = explicitName ?? raw ?? foodName(input.rawText);
  const amount = input.amount ?? raw?.quantity;
  const unit =
    explicitUnit ??
    raw?.unit ??
    (name?.countable && input.amount ? units.get('each') : null);
  if (!name || !amount || !unit) return null;

  // Complete explicit fields govern. When borrowing any raw field, decline
  // inconsistent text rather than combining a quantity with the wrong unit.
  if (raw && !(explicitName && input.amount && explicitUnit)) {
    if (explicitName && explicitName.name !== raw.name) return null;
    if (
      explicitUnit &&
      !input.amount &&
      (explicitUnit.name !== raw.unit.name ||
        explicitUnit.numerator !== raw.unit.numerator ||
        explicitUnit.denominator !== raw.unit.denominator)
    )
      return null;
    if (
      input.amount &&
      !explicitUnit &&
      (input.amount.numerator !== raw.quantity.numerator ||
        input.amount.denominator !== raw.quantity.denominator)
    )
      return null;
    if (input.amount && explicitUnit && !explicitName) {
      const fromRaw = canonical(raw.quantity, raw.unit);
      const fromStructure = canonical(input.amount, explicitUnit);
      if (
        raw.unit.name !== explicitUnit.name ||
        fromRaw.numerator !== fromStructure.numerator ||
        fromRaw.denominator !== fromStructure.denominator
      )
        return null;
    }
  }

  return {
    key: `${unit.name}:${name.name}`,
    name: name.name,
    amount: canonical(amount, unit),
    unit: unit.name,
  };
}
