import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";

/** Independent reader of the downloaded ZIP central directory. Tests compare
 * retained file bytes rather than relying on the package generator's manifest. */
export function readSocialPostingZip(bytes: Buffer): Map<string, Buffer> {
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65_557) && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0, "The manual posting pack is a ZIP archive.");
  const count = bytes.readUInt16LE(end + 10), files = new Map<string, Buffer>(); let offset = bytes.readUInt32LE(end + 16);
  for (let index = 0; index < count; index++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50);
    const method = bytes.readUInt16LE(offset + 10), compressed = bytes.readUInt32LE(offset + 20), size = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28), extraLength = bytes.readUInt16LE(offset + 30), commentLength = bytes.readUInt16LE(offset + 32), localOffset = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    assert.ok(!files.has(name), "The posting pack contains each file once.");
    assert.equal(bytes.readUInt32LE(localOffset), 0x04034b50);
    const dataStart = localOffset + 30 + bytes.readUInt16LE(localOffset + 26) + bytes.readUInt16LE(localOffset + 28), encoded = bytes.subarray(dataStart, dataStart + compressed);
    const decoded = method === 0 ? Buffer.from(encoded) : method === 8 ? inflateRawSync(encoded) : null;
    assert.ok(decoded, "The posting ZIP uses an interoperable storage method."); assert.equal(decoded.length, size);
    files.set(name, decoded); offset += 46 + nameLength + extraLength + commentLength;
  }
  assert.equal(files.size, count); return files;
}
