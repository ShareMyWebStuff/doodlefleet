import assert from "node:assert/strict";
import test from "node:test";
import { googleFeedAccountIssues, googleFeedItemIssues, publicFeedUrl, GOOGLE_FEED_RULESET_VERSION, GOOGLE_FEED_RULE_SOURCES, type GoogleFeedRuleItem } from "../lib/product-feeds/rules";

const domain = "https://cosyhouseprints.example.com/";
const item: GoogleFeedRuleItem = { id: "pv-fixture-stable-variant", title: "Kingfisher botanical print", description: "Original botanical artwork printed to order.", link: domain + "products/kingfisher", imageLink: domain + "images/approved-hero.png", priceMinor: 2400, currency: "GBP", availability: "in_stock", identifierExists: false, imageWidth: 1200, imageHeight: 900, imageBytes: 10000 };
test("PP053 records versioned primary Google rules and separates domain checkout eligibility from organic Etsy links", () => {
  assert.equal(GOOGLE_FEED_RULESET_VERSION, "google-merchant-2026-12-04"); assert.ok(GOOGLE_FEED_RULE_SOURCES.every((source) => /\/(?:support\.google\.com|developers\.google\.com)\//u.test(source.url)));
  const checks = { accountId: "merchant-account", dataSourceId: "owning-source", domain, accountVerified: true, domainVerified: true, checkoutVerified: true, checkoutUrl: domain + "checkout", checkoutFinalUrl: "https://www.etsy.com/listing/910001" };
  assert.ok(googleFeedAccountIssues(checks).some((issue) => issue.field === "checkout" && issue.message.includes("Etsy")));
  assert.deepEqual(googleFeedAccountIssues({ ...checks, checkoutFinalUrl: domain + "checkout" }), []);
});
test("PP053 public product and display-image references reject private, signed and local URLs without fetching them", () => {
  for (const url of ["http://cosyhouseprints.example.com/image.png", "https://localhost/image.png", "https://127.0.0.1/image.png", domain + "api/workspaces/fixture/artwork/1", domain + "image.png?X-Amz-Signature=secret", domain + "image.png?access_token=secret"]) assert.equal(publicFeedUrl(url), null);
  assert.ok(publicFeedUrl(item.imageLink)); assert.deepEqual(googleFeedItemIssues(item, { domain, at: new Date("2026-12-04") }), []);
  const errors = googleFeedItemIssues({ ...item, imageLink: "", link: "https://www.etsy.com/listing/910001", priceMinor: 0 }, { domain });
  assert.ok(errors.some((issue) => issue.field === "imageLink")); assert.ok(errors.some((issue) => issue.field === "link")); assert.ok(errors.some((issue) => issue.field === "price"));
});
test("PP053 future image requirements are advisory before their effective date and blocking afterwards", () => {
  const small = { ...item, imageWidth: 499, imageHeight: 499 }, before = googleFeedItemIssues(small, { domain, at: new Date("2027-01-30T23:59:59.999Z") }).find((issue) => issue.code === "image_500_requirement"), after = googleFeedItemIssues(small, { domain, at: new Date("2027-01-31T00:00:00.000Z") }).find((issue) => issue.code === "image_500_requirement");
  assert.equal(before?.severity, "advisory"); assert.equal(after?.severity, "blocking"); assert.equal(after.effectiveFrom, "2027-01-31T00:00:00Z");
});
