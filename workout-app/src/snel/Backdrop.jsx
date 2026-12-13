// Shared backdrop of the "Snel" overlays that sit over the day: the timer
// card (while the input is locked) and the progression chart sheet.
// Deliberately subtle: a light dark tint and a 3 px blur, so the day stays
// recognisable behind it. Fades in (opacity only); unmounting closes it.
//
// Props:
//   zIndex   stacking level (timer card 49, chart sheet 100)
//   onClick  tap handler; the timer card passes a no-op (input is locked)
const FADE = "snel-backdrop-in";

export default function SnelBackdrop({ zIndex, onClick }) {
  return (
    <>
      <style>{`@keyframes ${FADE} { from { opacity: 0 } to { opacity: 1 } }`}</style>
      <div
        aria-hidden="true"
        onClick={onClick}
        style={{
          position: "fixed", inset: 0, zIndex,
          background: "rgba(14,17,22,.25)",
          backdropFilter: "blur(3px)",
          WebkitBackdropFilter: "blur(3px)",
          animation: `${FADE} 150ms ease-out`,
        }}
      />
    </>
  );
}
