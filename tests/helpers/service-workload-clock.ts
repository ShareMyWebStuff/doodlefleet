const holder = globalThis as typeof globalThis & { __doodlefleetServiceWorkloadClock?: () => Date };
export function setServiceWorkloadFixtureClock(now: () => Date) { holder.__doodlefleetServiceWorkloadClock = now; }
export function serviceWorkloadFixtureClock() { return holder.__doodlefleetServiceWorkloadClock; }
