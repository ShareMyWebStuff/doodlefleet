import assert from "node:assert/strict";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { handoverArchive,handoverChecksum } from "../lib/handover/archive";
import { handoverFingerprint } from "../lib/handover/data";

test("PP043 private USTAR packages preserve exact selected bytes and deterministic file order",()=>{
 const original=Buffer.from([0,255,10,13,34,125,128]),metadata=Buffer.from('{"version":"one"}\n'),files=[{path:"catalogue.json",bytes:metadata},{path:"artwork/123.png",bytes:original}],first=handoverArchive(files),second=handoverArchive(files);
 assert.deepEqual(first,second);const tar=gunzipSync(first);let offset=0;const restored=new Map<string,Buffer>();
 while(tar[offset]){const header=tar.subarray(offset,offset+512),path=header.subarray(0,100).toString("ascii").replace(/\0.*$/u,""),size=parseInt(header.subarray(124,136).toString("ascii").replace(/\0.*$/u,""),8);restored.set(path,tar.subarray(offset+512,offset+512+size));offset+=512+Math.ceil(size/512)*512;}
 assert.equal(restored.size,2);assert.deepEqual(restored.get("artwork/123.png"),original);assert.equal(handoverChecksum(restored.get("artwork/123.png")!),handoverChecksum(original));assert.deepEqual(files[1].bytes,original);
});
test("PP043 archive paths reject traversal and original user filenames",()=>{
 for(const path of ["../private.json","artwork/../../other.png","/absolute.png","artwork//duplicate.png","artwork/name with spaces.png","artwork/name\u0000.png"])assert.throws(()=>handoverArchive([{path,bytes:Buffer.from("fixture")}]),/generated handover archive path/u);
});
test("PP043 closure fingerprints survive PostgreSQL JSONB object order without changing array semantics",()=>{
 const original=[{kind:"task",id:"one",ownerId:"merchant",disposition:"Transfer to merchant"}],jsonb=[{id:"one",kind:"task",disposition:"Transfer to merchant",ownerId:"merchant"}];
 assert.equal(handoverFingerprint(original),handoverFingerprint(jsonb));assert.notEqual(handoverFingerprint([{id:"one"},{id:"two"}]),handoverFingerprint([{id:"two"},{id:"one"}]));
});
