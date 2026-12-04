const holder = globalThis as typeof globalThis & { __peppypressServiceWorkloadClock?: () => Date };
export function setServiceWorkloadFixtureClock(now: () => Date) { holder.__peppypressServiceWorkloadClock = now; }
export function serviceWorkloadFixtureClock() { return holder.__peppypressServiceWorkloadClock; }
