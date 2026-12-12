// svgo config for the day icons (redesign "Snel", day tiles + day banner).
// Sources: docs/redesign-snel/reference/dagiconen/ (generator output, kept
// untouched). Run from workout-app/ (no dependency added):
//   SVGO_PRECISION=0 npx svgo@4 --config scripts/svgo-dagiconen.config.mjs \
//     -f docs/redesign-snel/reference/dagiconen/illustraties -o src/assets/dagiconen/illustraties
//   SVGO_PRECISION=1 npx svgo@4 --config scripts/svgo-dagiconen.config.mjs \
//     -f docs/redesign-snel/reference/dagiconen/silhouetten -o src/assets/dagiconen/silhouetten
// Precision 0 for the illustrations: their viewBoxes are 825-2048 units wide
// and shown at 150-215 px, so one unit is about 0.1 px. The silhouettes
// (viewBox 24, shown at 30 px) keep one decimal.
// preserveAspectRatio="none" is removed: the generator wrote it, and it
// would stretch an illustration in a box with a different aspect ratio.
const p = Number(process.env.SVGO_PRECISION ?? 0);

export default {
  multipass: true,
  floatPrecision: p,
  plugins: [
    {
      name: 'preset-default',
      params: { overrides: { convertPathData: { floatPrecision: p }, cleanupNumericValues: { floatPrecision: p } } },
    },
    'removeDimensions',
    { name: 'removeAttrs', params: { attrs: ['xmlns:c2pa', 'class', 'style', 'preserveAspectRatio'] } },
  ],
};
