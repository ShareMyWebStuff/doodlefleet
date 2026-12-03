import assert from "node:assert/strict";
import test from "node:test";
import { LaunchChecklistValidationError, launchDate, launchListingUrl, launchMoney, launchReference } from "../lib/launch-checklists/policy";

test("PP030 records an explicit zero spend while refusing missing money and placeholder external evidence", () => {
  assert.equal(launchMoney(0), 0); assert.equal(launchMoney(3000), 3000);
  for (const value of [undefined, null, "3000", -1, 30.5]) assert.throws(() => launchMoney(value), LaunchChecklistValidationError);
  for (const value of ["TBD", "pending", "placeholder", "N/A", "unknown", "000000", "test", "demo"]) assert.throws(() => launchReference(value, "trackingReference"), LaunchChecklistValidationError);
  assert.equal(launchReference("RM927584016GB", "trackingReference"), "RM927584016GB");
});

test("PP030 buyer checks bind to the exact Etsy listing and retain a valid calendar date", () => {
  assert.equal(launchListingUrl("https://www.etsy.com/listing/910001/kingfisher?private=discarded#review", "910001"), "https://www.etsy.com/listing/910001/kingfisher");
  for (const url of ["https://www.etsy.com/listing/910002", "https://www.etsy.com/listing/9100010", "https://example.test/listing/910001", "https://etsy.com.evil.test/listing/910001", "https://private:secret@www.etsy.com/listing/910001", "http://www.etsy.com/listing/910001"]) assert.throws(() => launchListingUrl(url, "910001"), LaunchChecklistValidationError);
  assert.equal(launchDate("2026-12-03", "issuedAt"), "2026-12-03");
  for (const date of ["2026-02-30", "2026-13-01", "03/12/2026", "2026-12-03T06:00:00Z"]) assert.throws(() => launchDate(date, "issuedAt"), LaunchChecklistValidationError);
});
