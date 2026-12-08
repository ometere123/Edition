import { ImageResponse } from "next/og";

export function editionSocialImage(edition) {
  const title = edition?.title.slice(0, 100) ?? "Trade your worldview.";
  const deck =
    edition?.deck.slice(0, 165) ?? "Read a perspective. Make your own call.";
  return new ImageResponse(
    <div
      style={{
        background: "#351b31",
        color: "#fff3e6",
        width: "100%",
        height: "100%",
        padding: 66,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div
        style={{
          fontSize: 34,
          letterSpacing: 3,
          color: "#f0bb94",
          display: "flex",
        }}
      >
        EDITION{edition ? " / " + edition.category.toUpperCase() : ""}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div
          style={{
            fontSize: title.length > 65 ? 52 : 67,
            lineHeight: 1.04,
            fontWeight: 700,
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontSize: 29,
            lineHeight: 1.3,
            color: "#fae9dc",
            display: "flex",
          }}
        >
          {deck}
          {edition?.deck.length > 165 ? "…" : ""}
        </div>
      </div>
      <div style={{ fontSize: 25, display: "flex", color: "#f0bb94" }}>
        {edition
          ? edition.questions.length +
            " forecast questions · Compare with live markets"
          : "Make an independent forecast"}
      </div>
    </div>,
    { width: 1200, height: 630 },
  );
}
