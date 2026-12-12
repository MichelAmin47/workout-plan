// Day banner (redesign "Snel"), directly under the day strip, for the
// selected day. Display only: no tap action, no gesture. Spec:
// docs/redesign-snel/redesign-snel.md, "Day banner".
//
// Props:
//   theme   redesign tokens (SNEL / SNEL_ARCHIVE)
//   day     the selected day (week.days[selectedDay])
//   phase   week.phase, the same value the header's phase pill shows
//   color   the day colour: dayColorOnDark(kleur) for training days,
//           theme.accent for every other day (same as the blocks, PR 2)
//   art     dayArtFor(day) from ./dayArt.js, or null
//
// The illustration is an <img> of the selected day only, loaded lazily
// and decoded async, so it never blocks the first paint. A day without
// art gets the same banner without a picture (see the spec's decisions:
// banner without art).

export default function SnelDayBanner({ theme, day, phase, color, art }) {
  const place = art?.place;
  const fade = place?.fade ? `linear-gradient(90deg, transparent 0, #000 ${place.fade}%)` : null;
  return (
    <div
      data-day-banner
      style={{
        position: "relative", height: 150, boxSizing: "border-box", overflow: "hidden",
        borderRadius: 18,
        background: `linear-gradient(120deg, color-mix(in srgb, ${color} 22%, ${theme.card}), ${theme.card} 70%)`,
        border: `1px solid color-mix(in srgb, ${color} 40%, ${theme.cardBorder})`,
      }}
    >
      {art && (
        <img
          key={art.illustration}
          src={art.illustration}
          alt=""
          aria-hidden="true"
          decoding="async"
          loading="lazy"
          draggable="false"
          data-day-banner-art
          style={{
            position: "absolute", right: place.right, bottom: place.bottom,
            width: place.width, height: place.height, objectFit: "contain",
            pointerEvents: "none", userSelect: "none",
            ...(fade ? { WebkitMaskImage: fade, maskImage: fade } : {}),
          }}
        />
      )}
      <div style={{ position: "absolute", top: 16, left: 16, maxWidth: 200, zIndex: 1 }}>
        <div style={{ fontFamily: theme.fontHead, fontWeight: 600, fontSize: 13, lineHeight: "16px", letterSpacing: 2, textTransform: "uppercase", color, whiteSpace: "nowrap" }}>
          {day.dag_label} · {phase}
        </div>
        <div data-day-banner-title style={{ marginTop: 4, fontFamily: theme.fontHead, fontWeight: 700, fontStyle: "italic", fontSize: 34, lineHeight: 0.95, textTransform: "uppercase", color: theme.text, textShadow: "0 2px 12px rgba(0,0,0,.6)", whiteSpace: "pre-line" }}>
          {/* Line break after "&", as in the mockup: in Barlow Condensed
              "Benen & Billen" fits on one line within 200 px and would run
              into the illustration. */}
          {(day.naam || "").replace(" & ", " &\n")}
        </div>
      </div>
    </div>
  );
}
