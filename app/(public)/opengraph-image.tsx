import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

export const alt = "PeppyPress — Create your products. Launch your shop. Grow your business.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function SocialImage() {
  const artwork = await readFile(join(process.cwd(), "public/images/sunday-stems.svg"));
  const icon = await readFile(join(process.cwd(), "public/peppypress-icon.png"));

  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#241642", color: "#F5F1FF", padding: 64, gap: 48 }}>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 34, fontWeight: 700 }}>
          {/* ImageResponse renders embedded image data directly. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`data:image/png;base64,${icon.toString("base64")}`} width={52} height={52} alt="" />
          PeppyPress
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 59, lineHeight: 1.12, fontWeight: 700, letterSpacing: -2 }}>
          <span>Create your products.</span>
          <span>Launch your shop.</span>
          <span style={{ color: "#B8F2DA" }}>Grow your business.</span>
        </div>
        <div style={{ fontSize: 24, color: "#D6CBE7" }}>Your products. Your brand. Your business.</div>
      </div>
      <div style={{ display: "flex", width: 284, alignItems: "center", justifyContent: "center", background: "#F5F1FF", borderRadius: 24, padding: 24 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/svg+xml;base64,${artwork.toString("base64")}`} width={236} height={307} alt="Illustrative Sunday Stems art print" />
      </div>
    </div>,
    size,
  );
}
