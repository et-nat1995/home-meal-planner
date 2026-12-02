import type { Ingredient } from '../../lib/shopping.mjs';

export type Recipe = {
  id: string;
  title: string;
  description: string;
  time: string;
  color: string;
  ingredients: Ingredient[];
  steps: string[];
};
export const recipes: Recipe[] = [
  {
    id: 'lemon',
    title: 'Lemon herb chicken',
    description: 'Bright, simple, and always a favorite.',
    time: '35 min',
    color: 'lemon',
    ingredients: [
      { name: 'chicken', amount: 2, unit: 'lb' },
      { name: 'lemon', amount: 2, unit: '' },
      { name: 'garlic', amount: 3, unit: 'cloves' },
    ],
    steps: [
      'Season the chicken with lemon, garlic, and herbs.',
      'Roast until cooked through and serve warm.',
    ],
  },
  {
    id: 'pasta',
    title: 'Cozy tomato pasta',
    description: 'A little comfort for a busy evening.',
    time: '25 min',
    color: 'tomato',
    ingredients: [
      { name: 'pasta', amount: 1, unit: 'lb' },
      { name: 'tomatoes', amount: 2, unit: 'cans' },
      { name: 'garlic', amount: 2, unit: 'cloves' },
    ],
    steps: [
      'Cook pasta according to the package.',
      'Simmer tomatoes and garlic, then toss with pasta.',
    ],
  },
  {
    id: 'salmon',
    title: 'Sheet pan salmon',
    description: 'Dinner and vegetables, all in one.',
    time: '30 min',
    color: 'salmon',
    ingredients: [
      { name: 'salmon', amount: 1.5, unit: 'lb' },
      { name: 'lemon', amount: 1, unit: '' },
      { name: 'broccoli', amount: 2, unit: 'heads' },
    ],
    steps: [
      'Arrange salmon and broccoli on a sheet pan.',
      'Season and roast until the salmon is cooked.',
    ],
  },
];
export const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday'];
