import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/lib/auth";
import { authErrorResponse } from "@/lib/auth/session";

async function handler(request: Request) {
  try {
    return await getAuth().handler(request);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export const { GET, POST } = toNextJsHandler(handler);
