/**
 * Turns the nutrition record a store saved for a product into label rows in the
 * order shoppers know from a package. Values are shown only as provided: nothing
 * is calculated, and anything the label order does not know is kept at the end.
 */
export type NutritionRow = { key: string; label: string; value: string; indent?: boolean; strong?: boolean };
export type NutritionFacts = { servingSize: string | null; servingsPerContainer: string | null; ingredients: string | null; rows: NutritionRow[] };

const LABEL_ORDER: Array<{ key: string; label: string; indent?: boolean; strong?: boolean }> = [
  { key: 'calories', label: 'Calories', strong: true },
  { key: 'fatGrams', label: 'Total fat' },
  { key: 'saturatedFatGrams', label: 'Saturated fat', indent: true },
  { key: 'transFatGrams', label: 'Trans fat', indent: true },
  { key: 'cholesterolMilligrams', label: 'Cholesterol' },
  { key: 'sodiumMilligrams', label: 'Sodium' },
  { key: 'carbohydrateGrams', label: 'Total carbohydrate' },
  { key: 'fiberGrams', label: 'Dietary fiber', indent: true },
  { key: 'sugarGrams', label: 'Total sugars', indent: true },
  { key: 'addedSugarGrams', label: 'Added sugars', indent: true },
  { key: 'proteinGrams', label: 'Protein' },
];
const UNIT_SUFFIXES: Array<[RegExp, string]> = [[/Milligrams$/, 'mg'], [/Micrograms$/, 'mcg'], [/Grams$/, 'g'], [/Percent$/, '%']];
const TEXT_KEYS = new Set(['servingSize', 'servingsPerContainer', 'ingredients']);

function text(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return null;
}

function withUnit(key: string, value: unknown): string | null {
  const shown = text(value);
  if (shown === null) return null;
  if (typeof value !== 'number' && !/^-?\d+(\.\d+)?$/.test(shown)) return shown;
  const unit = UNIT_SUFFIXES.find(([pattern]) => pattern.test(key))?.[1];
  return unit ? `${shown}${unit === '%' ? '' : ' '}${unit}` : shown;
}

function fallbackLabel(key: string): string {
  const base = UNIT_SUFFIXES.reduce((name, [pattern]) => name.replace(pattern, ''), key);
  const words = base.replace(/([A-Z])/g, ' $1').replaceAll('_', ' ').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function nutritionFacts(nutrition: Record<string, unknown> | null | undefined): NutritionFacts | null {
  if (!nutrition || typeof nutrition !== 'object') return null;
  const rows: NutritionRow[] = [];
  for (const entry of LABEL_ORDER) {
    const value = withUnit(entry.key, nutrition[entry.key]);
    if (value !== null) rows.push({ ...entry, value });
  }
  const known = new Set(LABEL_ORDER.map((entry) => entry.key));
  for (const [key, raw] of Object.entries(nutrition)) {
    if (known.has(key) || TEXT_KEYS.has(key)) continue;
    const value = withUnit(key, raw);
    if (value !== null) rows.push({ key, label: fallbackLabel(key), value });
  }
  const facts = { servingSize: text(nutrition.servingSize), servingsPerContainer: text(nutrition.servingsPerContainer), ingredients: text(nutrition.ingredients), rows };
  return rows.length || facts.servingSize || facts.ingredients ? facts : null;
}
