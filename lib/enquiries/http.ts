import "server-only";

import { EnquiryRateLimitError, EnquiryValidationError } from "@/lib/enquiries/service";

const maximumBytes = 16_384;

class EnquiryRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function json(body: unknown, status: number, headers?: HeadersInit) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function enquiryUnavailableResponse() {
  return json({ error: "We could not save your enquiry just now. Please try again shortly." }, 503);
}

async function readBody(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new EnquiryRequestError(415, "Please send the enquiry as JSON.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new EnquiryRequestError(400, "Please complete the enquiry form.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBytes) {
        await reader.cancel();
        throw new EnquiryRequestError(413, "Your enquiry is too long. Please shorten it and try again.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } catch {
    throw new EnquiryRequestError(400, "We could not read the enquiry. Please check the form and try again.");
  }
}

export function createEnquiryPostHandler(options: {
  origin: string;
  submit: (input: unknown, headers: Headers) => Promise<void>;
}) {
  return async (request: Request): Promise<Response> => {
    try {
      if (request.headers.get("origin") !== options.origin) {
        throw new EnquiryRequestError(403, "Please send this enquiry from the DoodleFleet website.");
      }
      const input = await readBody(request);
      await options.submit(input, request.headers);
      return json({ success: true }, 201);
    } catch (error) {
      if (error instanceof EnquiryValidationError) {
        return json({ error: error.message, fieldErrors: error.fieldErrors }, 400);
      }
      if (error instanceof EnquiryRateLimitError) {
        return json({ error: error.message, retryAfter: error.retryAfter }, 429, { "Retry-After": String(error.retryAfter) });
      }
      if (error instanceof EnquiryRequestError) return json({ error: error.message }, error.status);
      // Contact information, database errors and submitted text never reach logs
      // or responses. Failure is never reported as a saved enquiry.
      return enquiryUnavailableResponse();
    }
  };
}
