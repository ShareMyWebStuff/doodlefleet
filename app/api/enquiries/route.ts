import { getDatabase } from "@/lib/db";
import { enquiryConfiguration } from "@/lib/enquiries/config";
import { createEnquiryPostHandler, enquiryUnavailableResponse } from "@/lib/enquiries/http";
import { createEnquiryService } from "@/lib/enquiries/service";

export async function POST(request: Request) {
  try {
    const configuration = enquiryConfiguration();
    const service = createEnquiryService(getDatabase(), configuration);
    return createEnquiryPostHandler({ origin: configuration.origin, submit: service.submit })(request);
  } catch {
    return enquiryUnavailableResponse();
  }
}
