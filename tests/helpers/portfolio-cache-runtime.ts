const holder = globalThis as typeof globalThis & { __peppypressPortfolioCacheInvalidations?: number };
export function invalidatePortfolioPublicCache() { holder.__peppypressPortfolioCacheInvalidations = (holder.__peppypressPortfolioCacheInvalidations ?? 0) + 1; }
export function portfolioCacheInvalidations() { return holder.__peppypressPortfolioCacheInvalidations ?? 0; }
export function resetPortfolioCacheInvalidations() { holder.__peppypressPortfolioCacheInvalidations = 0; }
