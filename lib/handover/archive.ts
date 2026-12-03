import "server-only";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
export const HANDOVER_MAX_BYTES=128*1024*1024;
export const handoverChecksum=(bytes:Buffer|string)=>createHash("sha256").update(bytes).digest("hex");
/** USTAR paths are generated internally, never derived from upload filenames. */
export function handoverArchive(files:{path:string;bytes:Buffer}[]){
 const chunks:Buffer[]=[];let total=0;
 for(const file of files){if(!/^[a-zA-Z0-9_/-]+\.(?:json|png|jpg)$/u.test(file.path)||file.path.length>99||file.path.startsWith("/")||file.path.includes("//"))throw new Error("Use a generated handover archive path.");total+=file.bytes.length;if(total>HANDOVER_MAX_BYTES)throw new Error("The selected handover exceeds the 128 MiB package input limit.");const header=Buffer.alloc(512);header.write(file.path,0,100,"ascii");header.write("0000600\0",100,8,"ascii");header.write("0000000\0",108,8,"ascii");header.write("0000000\0",116,8,"ascii");header.write(file.bytes.length.toString(8).padStart(11,"0")+"\0",124,12,"ascii");header.write("00000000000\0",136,12,"ascii");header.fill(32,148,156);header.write("0",156,1,"ascii");header.write("ustar\0",257,6,"ascii");header.write("00",263,2,"ascii");const checksum=header.reduce((sum,value)=>sum+value,0);header.write(checksum.toString(8).padStart(6,"0")+"\0 ",148,8,"ascii");chunks.push(header,file.bytes,Buffer.alloc((512-file.bytes.length%512)%512));}
 chunks.push(Buffer.alloc(1024));return gzipSync(Buffer.concat(chunks),{level:6});
}
