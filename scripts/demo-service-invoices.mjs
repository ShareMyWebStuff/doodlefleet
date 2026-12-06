import { register } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Records fixture invoice/payment evidence only; no provider is called and no
 * buyer payment, marketplace payout, refund or supplier order is created. */
export async function main(args = process.argv.slice(2)) {
  if (args.length > 1 || args.some((argument) => argument !== "--smoke")) { console.error("Usage: npm run demo:service-invoices -- [--smoke]"); process.exitCode = 1; return; }
  if (resolve(process.cwd()) !== resolve(fileURLToPath(new URL("..", import.meta.url)))) { console.error("Run the fixture from the DoodleFleet repository root."); process.exitCode = 1; return; }
  register(new URL("../tests/helpers/service-invoice-runtime-loader.mjs", import.meta.url));
  let fixture;
  try {
    const { createServiceInvoiceFixture, executeServiceInvoiceJourney } = await import("../tests/helpers/service-invoice-journey.ts");
    console.log("Preparing verified fixture merchant/coordinator, the accepted GBP60 package and three completed revisions in disposable PostgreSQL.");
    fixture = await createServiceInvoiceFixture();
    const { report } = await executeServiceInvoiceJourney(fixture);
    console.log(JSON.stringify(report, null, 2));
    console.log("GBP75 issued after the merchant authorised the GBP15 extra. GBP10 credit and GBP40 recorded payment leave GBP25 outstanding for both parties after refresh. No money moved.");
  } catch {
    console.error("The isolated service invoice fixture failed. Run the focused service-invoices integration test for field-specific diagnostics; private notes, invitation links and credentials are not printed here."); process.exitCode = 1;
  } finally { await fixture?.close(); console.log("Disposable invoice database, captured mail and test sessions removed."); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main().catch(() => { console.error("Invoice fixture cleanup did not complete. Inspect the temporary local PostgreSQL process."); process.exitCode = 1; });
