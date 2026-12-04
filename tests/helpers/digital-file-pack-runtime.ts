import type { createDigitalFilePackService } from "../../lib/digital-file-packs/service";
import type { createDigitalOrderService } from "../../lib/digital-file-packs/delivery";
let packs: ReturnType<typeof createDigitalFilePackService> | null = null;
let orders: ReturnType<typeof createDigitalOrderService> | null = null;
export function setFixtureDigitalFilePackServices(value: NonNullable<typeof packs>, delivery: NonNullable<typeof orders>) { packs = value; orders = delivery; }
export function getDigitalFilePackService() { if (!packs) throw new Error("Digital file-pack fixture is not configured."); return packs; }
export function getDigitalOrderService() { if (!orders) throw new Error("Digital order fixture is not configured."); return orders; }
