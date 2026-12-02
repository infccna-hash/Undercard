import { ImageResponse } from "next/og";
import { name } from "@/lib/format";
import { loadReplay } from "./data";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Undercard fight replay";

/** The card a shared replay shows in WhatsApp, X and friends: two names, the result, the brand. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const r = await loadReplay((await params).id);
  const a = r ? name(r.a) : "Undercard";
  const b = r ? name(r.b) : "";
  const winner = r?.fight.winner_id === r?.a.id ? "a" : r?.fight.winner_id === r?.b.id ? "b" : null;
  const reason = r?.fight.end_reason === "knockout" ? "K.O.!" : r?.fight.end_reason === "decision" ? "DECISION" : r ? "FINAL" : "";
  const side = (label: string, color: string, won: boolean) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1 }}>
      <div style={{ display: "flex", fontSize: 64, fontWeight: 900, color: "#000", background: color, border: "8px solid #000", borderRadius: 28, padding: "18px 36px", boxShadow: "12px 12px 0 #000", maxWidth: 480, overflow: "hidden" }}>
        {label.slice(0, 16)}
      </div>
      <div style={{ display: "flex", marginTop: 28, fontSize: 40, fontWeight: 900, color: won ? "#12a150" : "#4f566b" }}>{won ? "WINNER" : " "}</div>
    </div>
  );
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#eef3fa", padding: 56, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div style={{ display: "flex", width: 72, height: 72, alignItems: "center", justifyContent: "center", background: "#ff3341", color: "#fff", fontSize: 48, fontWeight: 900, border: "6px solid #000", borderRadius: 16 }}>U</div>
          <div style={{ display: "flex", fontSize: 52, fontWeight: 900, letterSpacing: 2 }}>UNDERCARD</div>
          <div style={{ display: "flex", marginLeft: "auto", fontSize: 72, fontWeight: 900, color: "#ff3341" }}>{reason}</div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", gap: 24, marginTop: 24 }}>
          {side(a, "#d6ebff", winner === "a")}
          <div style={{ display: "flex", width: 140, height: 140, alignItems: "center", justifyContent: "center", borderRadius: 999, background: "#ffd21f", border: "8px solid #000", fontSize: 56, fontWeight: 900 }}>VS</div>
          {side(b, "#ffe0e3", winner === "b")}
        </div>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: "#000" }}>Watch the replay. Then come down the stairs.</div>
      </div>
    ),
    size,
  );
}
