import assert from "node:assert/strict";
import test from "node:test";
import { wordingChanges } from "../components/seo-review/diff";

test("PP047 wording comparison identifies an inserted buyer phrase without marking retained accented copy as changed", () => {
  const before = "Kingfisher print for \u00c9lodie", after = "Kingfisher wall art print for \u00c9lodie";
  const result = wordingChanges(before, after);
  assert.equal(result.before.map((part) => part.text).join(""), before);
  assert.equal(result.after.map((part) => part.text).join(""), after);
  assert.equal(result.before.filter((part) => part.changed).map((part) => part.text).join(""), "");
  assert.match(result.after.filter((part) => part.changed).map((part) => part.text).join(""), /wall art/u);
});

test("PP047 long description comparison retains every character and still identifies the changed passage", () => {
  const prefix = "Accurate catalogue wording. ".repeat(300), before = prefix + "Frame included.", after = prefix + "Unframed print.";
  const result = wordingChanges(before, after);
  assert.equal(result.before.map((part) => part.text).join(""), before);
  assert.equal(result.after.map((part) => part.text).join(""), after);
  assert.match(result.before.filter((part) => part.changed).map((part) => part.text).join(""), /Frame included/u);
  assert.match(result.after.filter((part) => part.changed).map((part) => part.text).join(""), /Unframed print/u);
});
