// What the browser has and the test environment does not.
globalThis.matchMedia ??= (() => ({ matches: false })) as unknown as typeof matchMedia;
