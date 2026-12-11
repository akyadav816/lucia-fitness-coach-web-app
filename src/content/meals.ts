/**
 * Starter Indian home-food library.
 *
 * DRAFT CONTENT: calorie and protein values are approximate and must be
 * reviewed by a qualified dietitian before public release.
 */
import type { DietType, Region } from '../models/profile';

export type Slot = 'earlyMorning' | 'breakfast' | 'midMorning' | 'lunch' | 'evening' | 'dinner';
export const SLOTS: Slot[] = ['earlyMorning', 'breakfast', 'midMorning', 'lunch', 'evening', 'dinner'];

export const slotInfo: Record<Slot, { label: string; time: string; share: number }> = {
  earlyMorning: { label: 'Early morning', time: '07:00', share: 0.05 },
  breakfast: { label: 'Breakfast', time: '08:30', share: 0.25 },
  midMorning: { label: 'Mid-morning', time: '11:00', share: 0.08 },
  lunch: { label: 'Lunch', time: '13:30', share: 0.3 },
  evening: { label: 'Evening snack', time: '17:00', share: 0.1 },
  dinner: { label: 'Dinner', time: '20:00', share: 0.22 },
};

/** Lowest diet that may eat this dish (vegan < veg < egg < nonVeg). */
export type MinDiet = 'vegan' | 'veg' | 'egg' | 'nonVeg';
const DIET_RANK: Record<MinDiet, number> = { vegan: 0, veg: 1, egg: 2, nonVeg: 3 };

export type Dish = {
  name: string;
  slot: Slot;
  minDiet: MinDiet;
  basePortion: string;
  baseKcal: number;
  proteinG: number;
  regions: Region[]; // empty = pan-Indian
  tip: string;
};

export function allowedFor(d: Dish, diet: DietType): boolean {
  switch (diet) {
    case 'vegan':
      return d.minDiet === 'vegan';
    case 'veg':
      return DIET_RANK[d.minDiet] <= DIET_RANK.veg;
    case 'eggetarian':
      return DIET_RANK[d.minDiet] <= DIET_RANK.egg;
    case 'nonVeg':
      return true;
  }
}

export const fitsRegion = (d: Dish, r: Region) => d.regions.length === 0 || d.regions.includes(r);

const dish = (
  name: string,
  slot: Slot,
  minDiet: MinDiet,
  basePortion: string,
  baseKcal: number,
  proteinG: number,
  opts: { regions?: Region[]; tip?: string } = {},
): Dish => ({ name, slot, minDiet, basePortion, baseKcal, proteinG, regions: opts.regions ?? [], tip: opts.tip ?? '' });

const N: Region[] = ['north'];
const S: Region[] = ['south'];
const W: Region[] = ['west'];
const E: Region[] = ['east'];

export const dishes: Dish[] = [
  // Early morning
  dish('Warm water with lemon + 5 soaked almonds', 'earlyMorning', 'veg', '1 glass + 5', 40, 1),
  dish('Jeera water + 2 walnuts', 'earlyMorning', 'vegan', '1 glass + 2', 60, 2),
  dish('Methi seed water + 1 date', 'earlyMorning', 'vegan', '1 glass + 1', 30, 0),
  // Breakfast
  dish('Vegetable poha with peanuts', 'breakfast', 'vegan', '1 bowl', 300, 8, { regions: [...W, ...N], tip: 'Add a squeeze of lemon for iron absorption' }),
  dish('Moong dal chilla with mint chutney', 'breakfast', 'vegan', '2 chillas', 320, 16, { regions: N, tip: 'High-protein start to the day' }),
  dish('Besan chilla with curd', 'breakfast', 'veg', '2 chillas + ½ cup curd', 340, 15),
  dish('Vegetable upma', 'breakfast', 'vegan', '1 bowl', 280, 7, { regions: S }),
  dish('Idli with sambar', 'breakfast', 'vegan', '3 idli + 1 bowl sambar', 320, 11, { regions: S }),
  dish('Ragi dosa with chutney', 'breakfast', 'vegan', '2 dosa', 300, 8, { regions: S }),
  dish('Paneer bhurji with 1 multigrain roti', 'breakfast', 'veg', '½ cup + 1 roti', 360, 20, { regions: N }),
  dish('Masala omelette (2 eggs) with 1 toast', 'breakfast', 'egg', '2 eggs + 1 slice', 320, 16),
  dish('Thepla with curd', 'breakfast', 'veg', '2 thepla + ½ cup curd', 340, 11, { regions: W }),
  dish('Chura (flattened rice) with curd and banana', 'breakfast', 'veg', '1 bowl', 320, 9, { regions: E }),
  // Mid-morning
  dish('Guava', 'midMorning', 'vegan', '1 medium', 70, 2),
  dish('Apple with 10 peanuts', 'midMorning', 'vegan', '1 apple', 120, 4),
  dish('Buttermilk (chaas)', 'midMorning', 'veg', '1 glass', 60, 3),
  dish('Papaya bowl', 'midMorning', 'vegan', '1 cup', 60, 1),
  // Lunch
  dish('Dal, 2 roti, sabzi, salad', 'lunch', 'vegan', '1 bowl dal + 2 roti + 1 bowl sabzi', 480, 18, { regions: N, tip: 'Fill half the plate with sabzi and salad' }),
  dish('Rajma, ¾ cup rice, salad', 'lunch', 'vegan', '1 bowl rajma + ¾ cup rice', 500, 18, { regions: N }),
  dish('Sambar rice with poriyal and curd', 'lunch', 'veg', '1 cup rice + sambar + poriyal', 500, 16, { regions: S }),
  dish('Chicken curry, 2 roti, salad', 'lunch', 'nonVeg', '1 bowl curry + 2 roti', 520, 32, { tip: 'Go easy on the gravy oil' }),
  dish('Fish curry, ¾ cup rice, sabzi', 'lunch', 'nonVeg', '1 piece fish + ¾ cup rice', 500, 30, { regions: [...E, ...S] }),
  dish('Egg curry, 2 roti, salad', 'lunch', 'egg', '2 eggs + 2 roti', 480, 22),
  dish('Dal, bhakri, sabzi, salad', 'lunch', 'vegan', '1 bowl dal + 2 bhakri', 480, 17, { regions: W }),
  dish('Chole with 2 roti and raita', 'lunch', 'veg', '1 bowl chole + 2 roti', 520, 19, { regions: N }),
  // Evening
  dish('Roasted makhana', 'evening', 'vegan', '1 cup', 100, 3, { tip: 'Swap for namkeen or biscuits' }),
  dish('Roasted chana', 'evening', 'vegan', '½ cup', 140, 8),
  dish('Sprouts chaat', 'evening', 'vegan', '1 bowl', 150, 9),
  dish('Masala chai (less sugar) + 2 marie biscuits', 'evening', 'veg', '1 cup', 130, 3),
  dish('Boiled eggs with pepper', 'evening', 'egg', '2 eggs', 140, 12),
  dish('Sundal (chickpea)', 'evening', 'vegan', '1 bowl', 150, 8, { regions: S }),
  // Dinner
  dish('Paneer tikka with sautéed veggies', 'dinner', 'veg', '100 g paneer + veggies', 380, 22, { tip: 'Finish dinner 2–3 hours before bed' }),
  dish('Moong dal khichdi with curd', 'dinner', 'veg', '1 bowl + ½ cup curd', 380, 15),
  dish('Grilled chicken with salad and 1 roti', 'dinner', 'nonVeg', '120 g chicken + 1 roti', 400, 35),
  dish('Tofu bhurji with 1 roti', 'dinner', 'vegan', '½ cup tofu + 1 roti', 340, 18),
  dish('Vegetable dalia', 'dinner', 'vegan', '1 bowl', 320, 10),
  dish('Egg bhurji with 1 roti and salad', 'dinner', 'egg', '2 eggs + 1 roti', 360, 18),
  dish('Dosa with sambar', 'dinner', 'vegan', '2 plain dosa + sambar', 380, 11, { regions: S }),
  dish('Fish tikka with sautéed veggies', 'dinner', 'nonVeg', '150 g fish + veggies', 360, 32, { regions: [...E, ...W] }),
];

/**
 * Vrat (fasting-day) dishes: no grains, onion or garlic; sendha namak.
 * Used on "vrat" fasting days instead of the normal meals.
 * DRAFT CONTENT: reviewed by the dietitian with the rest of this file.
 */
export const vratDishes: Dish[] = [
  dish('Warm water + 5 soaked almonds', 'earlyMorning', 'vegan', '1 glass + 5', 40, 1),
  dish('Sabudana khichdi with peanuts', 'breakfast', 'vegan', '1 bowl', 350, 6, { tip: 'Go easy on the ghee; peanuts add protein' }),
  dish('Fruit bowl with curd and 5 almonds', 'breakfast', 'veg', '1 bowl + ½ cup curd', 280, 9),
  dish('Rajgira (amaranth) porridge with milk', 'breakfast', 'veg', '1 bowl', 300, 10),
  dish('Coconut water', 'midMorning', 'vegan', '1 glass', 60, 1),
  dish('Apple', 'midMorning', 'vegan', '1 medium', 80, 0),
  dish('Kuttu roti with aloo-tamatar sabzi', 'lunch', 'vegan', '2 roti + 1 bowl sabzi', 450, 10, { tip: 'Sendha namak; add a cucumber salad' }),
  dish('Samak rice with lauki sabzi and curd', 'lunch', 'veg', '1 cup rice + sabzi + ½ cup curd', 440, 11),
  dish('Rajgira roti with paneer sabzi', 'lunch', 'veg', '2 roti + ½ cup paneer', 480, 20),
  dish('Roasted makhana', 'evening', 'vegan', '1 cup', 100, 3),
  dish('Fruit chaat with lemon', 'evening', 'vegan', '1 bowl', 100, 1),
  dish('Buttermilk with sendha namak', 'evening', 'veg', '1 glass', 60, 3),
  dish('Kuttu cheela with paneer filling', 'dinner', 'veg', '2 cheela', 360, 16),
  dish('Lauki-paneer sabzi with 1 rajgira roti', 'dinner', 'veg', '1 bowl + 1 roti', 380, 18),
  dish('Sweet potato chaat with peanuts', 'dinner', 'vegan', '1 bowl', 320, 7),
];
