import "server-only";
import { getDatabase } from "@/lib/db";
import { createCustomerCaseService } from "./service";
export function getCustomerCaseService(){return createCustomerCaseService({database:getDatabase()});}
