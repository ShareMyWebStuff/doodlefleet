import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "DoodleFleet — Create your products. Launch your shop. Grow your business.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function SocialImage() {
  const artwork = await readFile(join(process.cwd(), "public/images/sunday-stems.svg"));
  const logo = await readFile(join(process.cwd(), "public/doodlefleet-logo.png"));

  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#FAF9F6", color: "#14263D", padding: 64, gap: 48, borderTop: "12px solid #FF8055" }}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {/* ImageResponse renders embedded image data directly. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/png;base64,${logo.toString("base64")}`} width={360} height={120} style={{ objectFit: "contain" }} alt="DoodleFleet" />
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 59, lineHeight: 1.12, fontWeight: 700, letterSpacing: -2 }}>
          <span>Create your products.</span>
          <span>Launch your shop.</span>
          <span style={{ color: "#007E80" }}>Grow your business.</span>
        </div>
        <div style={{ fontSize: 24, color: "#526477" }}>Your products. Your brand. Your business.</div>
      </div>
      <div style={{ display: "flex", width: 284, alignItems: "center", justifyContent: "center", background: "#14263D", borderRadius: 24, padding: 24 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/svg+xml;base64,${artwork.toString("base64")}`} width={236} height={307} alt="Illustrative Sunday Stems art print" />
      </div>
    </div>,
    size,
  );
}
