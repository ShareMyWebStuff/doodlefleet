import "server-only";
import { getDatabase } from "@/lib/db";
import { createSocialPostService } from "./service";
export function getSocialPostService(){return createSocialPostService({database:getDatabase()});}
