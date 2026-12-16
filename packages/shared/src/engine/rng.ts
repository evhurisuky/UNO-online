export type RandomGenerator = () => number;

export const createSeededRng = (seed: number): RandomGenerator => {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
};
