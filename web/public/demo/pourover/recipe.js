// 15 g of coffee and 250 g of water for one cup, in three pours
const SPLIT = [['Bloom', 0, 0.12], ['First pour', 45, 0.44], ['Last pour', 90, 0.44], ['Let it drain', 135, 0]];
export const TOTAL = 180;

export function recipe(cups) {
  const water = 250 * cups;
  return SPLIT.map(([name, at, part]) => ({ name, at, grams: Math.round(water * part) }));
}
export const stepAt = (plan, second) => plan.findLastIndex((s) => second >= s.at);
