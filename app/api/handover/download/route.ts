import { handoverDownload } from "@/lib/handover/http";
export async function GET(request: Request) { return handoverDownload(request); }
