import "server-only";
import { getDatabase } from "@/lib/db";
import { createContentCalendarService } from "./service";
export function getContentCalendarService(){return createContentCalendarService({database:getDatabase()});}
