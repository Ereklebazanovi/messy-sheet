/** "1 row", "2 rows" */
export const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
