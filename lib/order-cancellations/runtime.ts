import "server-only";
import { getDatabase } from "@/lib/db";
import { createOrderCancellationService } from "./service";
export function getOrderCancellationService(){return createOrderCancellationService({database:getDatabase()});}
