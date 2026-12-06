import assert from 'node:assert/strict';
import test from 'node:test';
import { nutritionFacts } from './nutritionFacts';

test('orders rows like a package label and adds units', () => {
  const facts = nutritionFacts({ servingSize: '1 cup (240 mL)', ingredients: 'Grade A whole milk.', sodiumMilligrams: 120, proteinGrams: 8, calories: 150, saturatedFatGrams: 5, fatGrams: 8, sugarGrams: 12, carbohydrateGrams: 12 });
  assert.equal(facts?.servingSize, '1 cup (240 mL)');
  assert.equal(facts?.ingredients, 'Grade A whole milk.');
  assert.deepEqual(facts?.rows.map((row) => `${row.label}: ${row.value}`), ['Calories: 150', 'Total fat: 8 g', 'Saturated fat: 5 g', 'Sodium: 120 mg', 'Total carbohydrate: 12 g', 'Total sugars: 12 g', 'Protein: 8 g']);
  assert.equal(facts?.rows.find((row) => row.key === 'saturatedFatGrams')?.indent, true);
});

test('keeps values the label order does not know, without inventing a unit', () => {
  const facts = nutritionFacts({ calories: 90, potassiumMilligrams: '350', vitaminCPercent: 15, caffeine: 'None', empty: '', bad: null });
  assert.deepEqual(facts?.rows.map((row) => `${row.label}: ${row.value}`), ['Calories: 90', 'Potassium: 350 mg', 'Vitamin c: 15%', 'Caffeine: None']);
});

test('a value that already carries its unit is shown as written', () => {
  assert.equal(nutritionFacts({ fatGrams: '0.5g' })?.rows[0].value, '0.5g');
});

test('nothing to show returns null', () => {
  assert.equal(nutritionFacts(null), null);
  assert.equal(nutritionFacts({}), null);
  assert.equal(nutritionFacts({ calories: '' }), null);
});
