import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recipe, stepAt } from './recipe.js';

test('two cups use half a litre of water', () => assert.equal(recipe(2).reduce((n, s) => n + s.grams, 0), 500));
test('the first pour starts after the bloom', () => assert.equal(stepAt(recipe(2), 45), 1));
