const holder = globalThis as typeof globalThis & { __doodlefleetPortfolioCacheInvalidations?: number };
export function invalidatePortfolioPublicCache() { holder.__doodlefleetPortfolioCacheInvalidations = (holder.__doodlefleetPortfolioCacheInvalidations ?? 0) + 1; }
export function portfolioCacheInvalidations() { return holder.__doodlefleetPortfolioCacheInvalidations ?? 0; }
export function resetPortfolioCacheInvalidations() { holder.__doodlefleetPortfolioCacheInvalidations = 0; }
