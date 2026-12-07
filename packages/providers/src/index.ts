export interface Provider<I, O> { name: string; run(input: I): Promise<O>; }

export const mockProvider: Provider<{ type: string }, { output: string }> = {
  name: "mock",
  async run({ type }) {
    await new Promise((r) => setTimeout(r, 300));
    return { output: `mock result for ${type}` };
  },
};
