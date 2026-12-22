/** A small line of values over time, with a soft fill below. Decorative: the text beside it says the same. */
const WIDTH = 320;
const PAD = 4;

export function TrendLine({ points, min, max, height = 60, dots = false }: {
  points: { at: string; y: number }[];
  min: number;
  max: number;
  height?: number;
  dots?: boolean;
}) {
  const times = points.map((p) => Date.parse(p.at));
  const [first, last] = [Math.min(...times), Math.max(...times)];
  const place = points.map((p, i) => ({
    x: PAD + ((times[i] - first) / (last - first || 1)) * (WIDTH - 2 * PAD),
    y: height - PAD - ((p.y - min) / (max - min || 1)) * (height - 2 * PAD),
  }));
  const line = place.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  return (
    <svg aria-hidden viewBox={`0 0 ${WIDTH} ${height}`} className="block w-full overflow-visible">
      <polygon points={`${place[0].x},${height} ${line} ${place[place.length - 1].x},${height}`} fill="var(--drawing-brood)" />
      <line x1={0} x2={WIDTH} y1={height} y2={height} stroke="var(--border)" />
      <polyline points={line} fill="none" stroke="var(--drawing-line)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {dots && place.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={4} fill="var(--drawing-line)" stroke="var(--card)" strokeWidth={2} />)}
    </svg>
  );
}
