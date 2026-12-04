import "server-only";
import { getDatabase } from "@/lib/db";
import { createBrandGuideService } from "./service";
export function getBrandGuideService(){return createBrandGuideService({database:getDatabase()});}
