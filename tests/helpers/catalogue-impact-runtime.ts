import type { createCatalogueImpactService } from "../../lib/catalogue-impact/service";
let fixture: ReturnType<typeof createCatalogueImpactService> | null = null;
export function setFixtureCatalogueImpactService(service: ReturnType<typeof createCatalogueImpactService>) { fixture = service; }
export function getCatalogueImpactService() { if (!fixture) throw new Error("The isolated impact service has not been configured."); return fixture; }
