import { memo, useEffect, useRef, useState } from "react";
import { monotonePath, timerChartGeometry } from "./timerChart.js";

const HEIGHT = 82;

// Mini progression chart under a row of the "Snel" timer card: weight and
// estimated 1RM. Display only: no taps, no tooltip, no animation. `points`
// comes from timerChartPoints(), captured at start/restart; with memo, the
// countdown's re-renders of the card don't reach this component.
export const SnelTimerChart = memo(function SnelTimerChart({ theme, name, points }) {
  const ref = useRef(null);
  // Real px width, so the text keeps its size on every phone. The height is
  // fixed, so the measurement never moves the card. 304 = a 390px phone.
  const [width, setWidth] = useState(304);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setWidth(w);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);

  const g = timerChartGeometry(points, width, HEIGHT);
  const week = (p) => p.yw % 100;
  const first = points[0], last = points[points.length - 1];
  const label = { fontFamily: theme.fontHead, fontWeight: 600, fontSize: 13 };
  const tick = { ...label, fontSize: 11 };
  const line = (pts, color) => (
    <>
      <path d={monotonePath(pts)} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3" fill={color} />)}
    </>
  );
  return (
    <div ref={ref} style={{ width: "100%", height: HEIGHT, overflow: "hidden" }}>
      <svg
        width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`}
        role="img"
        aria-label={`Progressie ${name}, week ${week(first)} tot ${week(last)}: gewicht ${first.M} naar ${last.M} kg`}
        style={{ display: "block" }}
      >
        <line x1={g.x0} y1={g.baseline} x2={g.x1} y2={g.baseline} stroke={theme.line} />
        <g data-line="weight">{line(g.weight, theme.accent)}</g>
        {g.oneRm.length > 0 && <g data-line="1rm">{line(g.oneRm, theme.oneRm)}</g>}
        <text x={g.firstLabel.x} y={g.firstLabel.y + 4} textAnchor="end" fill={theme.accent} style={label}>{g.firstLabel.text}</text>
        <text x={g.lastLabel.x} y={g.lastLabel.y + 4} fill={theme.accent} style={label}>{g.lastLabel.text}</text>
        {g.oneRmLabel && <text x={g.oneRmLabel.x} y={g.oneRmLabel.y + 4} fill={theme.oneRm} style={label}>{g.oneRmLabel.text}</text>}
        <text x={g.x0} y={HEIGHT - 2} fill={theme.muted} style={tick}>W{week(first)}</text>
        <text x={g.x1} y={HEIGHT - 2} textAnchor="end" fill={theme.muted} style={tick}>W{week(last)}</text>
      </svg>
    </div>
  );
});
