// Day art for the redesign ("Snel"): the silhouette on the day tile and the
// illustration in the day banner. The one place that decides which day
// gets which picture. Spec: docs/redesign-snel/redesign-snel.md, item 3
// and "Day banner".
//
// Adding a picture (e.g. boksen): put the optimised files in
// src/assets/dagiconen/{silhouetten,illustraties}/ (see
// scripts/svgo-dagiconen.config.mjs), add one entry to DAY_ART and one line
// to ART_BY_TYPE (or ART_BY_NAME for a training day).
//
// Silhouettes (1.5-6 KB each, 19 KB together) are inlined into the JS
// bundle as data URLs (?inline), so the day strip never waits on a request.
// Illustrations are separate hashed files in dist/assets (?url; vite.config.js
// never inlines them), precached by the service worker; the banner loads only
// the selected day's one.

import borstSil from "../assets/dagiconen/silhouetten/borst.svg?inline";
import rugSil from "../assets/dagiconen/silhouetten/rug.svg?inline";
import schoudersSil from "../assets/dagiconen/silhouetten/schouders.svg?inline";
import benenSil from "../assets/dagiconen/silhouetten/benen.svg?inline";
import powerHourSil from "../assets/dagiconen/silhouetten/power-hour.svg?inline";
import zwemmenSil from "../assets/dagiconen/silhouetten/zwemmen.svg?inline";
import borstIll from "../assets/dagiconen/illustraties/borst.svg?url";
import rugIll from "../assets/dagiconen/illustraties/rug.svg?url";
import schoudersIll from "../assets/dagiconen/illustraties/schouders.svg?url";
import benenIll from "../assets/dagiconen/illustraties/benen.svg?url";
import powerHourIll from "../assets/dagiconen/illustraties/power-hour.svg?url";
import zwemmenIll from "../assets/dagiconen/illustraties/zwemmen.svg?url";

// Banner placement in px, relative to the banner's bottom-right corner
// (right / bottom may be negative: part of the picture falls outside the
// banner, which clips it). fade = where the left-edge fade-in ends, in % of
// the picture's width (0 = no fade). Tuned against banner-mockup.png in a
// 366 x 150 banner (390 px screen).
export const DAY_ART = {
  borst: { silhouette: borstSil, illustration: borstIll, place: { right: 2, bottom: -8, width: 200, height: 150, fade: 28 } },
  rug: { silhouette: rugSil, illustration: rugIll, place: { right: 4, bottom: -6, width: 196, height: 150, fade: 14 } },
  schouders: { silhouette: schoudersSil, illustration: schoudersIll, place: { right: -62, bottom: -12, width: 215, height: 172, fade: 0 } },
  benen: { silhouette: benenSil, illustration: benenIll, place: { right: 24, bottom: -110, width: 150, height: 260, fade: 28 } },
  "power-hour": { silhouette: powerHourSil, illustration: powerHourIll, place: { right: 14, bottom: 0, width: 150, height: 150, fade: 0 } },
  zwemmen: { silhouette: zwemmenSil, illustration: zwemmenIll, place: { right: 14, bottom: 0, width: 150, height: 150, fade: 0 } },
};

// Training days by muscle group (schema_days.spiergroep_naam → day.naam).
const ART_BY_NAME = {
  "Borst & Triceps": "borst",
  "Rug & Biceps": "rug",
  "Schouders": "schouders",
  "Benen & Billen": "benen",
};

// Special-activity days by type. boksen has no picture yet: it keeps its
// line icon and gets a banner without a picture.
const ART_BY_TYPE = {
  power_hour: "power-hour",
  zwemmen: "zwemmen",
};

// The art for a day, or null (rest days, boksen, a training day whose name
// matches none of the four muscle groups: they keep their line icon).
export function dayArtFor(day) {
  if (!day) return null;
  const key = day.type === "training" ? ART_BY_NAME[day.naam] : ART_BY_TYPE[day.type];
  return key ? DAY_ART[key] : null;
}
