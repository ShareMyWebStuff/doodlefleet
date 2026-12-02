import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { inspectSupplierPhoto } from "../lib/suppliers/photos";
import { mockupSha } from "./helpers/mockup-fixtures";
import { supplierSamplePhoto } from "./helpers/supplier-fixtures";

test("PP-021 sample-photo inspection uses real decoded pixels, oriented JPEG dimensions and exact retained bytes", async () => {
  const png = await supplierSamplePhoto(); const hash = mockupSha(png); const metadata = await inspectSupplierPhoto(png); assert.equal(metadata.width, 800); assert.equal(metadata.height, 600); assert.equal(metadata.contentType, "image/png"); assert.equal(metadata.sha256, hash); assert.equal(metadata.byteSize, png.length); assert.equal(mockupSha(png), hash);
  const jpeg = await sharp({ create: { width: 120, height: 80, channels: 3, background: "#b99163" } }).jpeg().withMetadata({ orientation: 6 }).toBuffer(); const rotated = await inspectSupplierPhoto(jpeg); assert.equal(rotated.width, 80); assert.equal(rotated.height, 120); assert.equal(rotated.orientation, 6); assert.equal(rotated.sha256, mockupSha(jpeg));
});

test("PP-021 sample-photo inspection rejects unsupported, truncated and over-limit files before retaining evidence", async () => {
  for (const bytes of [Buffer.from("a text file claiming to be a sample photograph"), Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70]), Buffer.alloc(10 * 1024 * 1024 + 1)]) await assert.rejects(inspectSupplierPhoto(bytes));
});
