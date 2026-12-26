/**
 * The birth chart in the North Indian style: a square with twelve houses. Houses are fixed, house 1
 * is the upper middle, and they go on to the left. The logo and the PDF use the same lines.
 */
import type { ChartDrawing } from "@arthaveda/core";

export const CHART = 360;
const at = (part: number) => Math.round(part * CHART * 10) / 10;

export function ChartLines({ width = 1.5 }: { width?: number }) {
  const [half, all] = [CHART / 2, CHART];
  return (
    <path
      d={`M0 0H${all}V${all}H0ZM0 0L${all} ${all}M${all} 0L0 ${all}M${half} 0L0 ${half}L${half} ${all}L${all} ${half}Z`}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinejoin="miter"
    />
  );
}

/** Corners of each house, in quarters of the square. */
export const HOUSES: readonly string[] = [
  "2 0 1 1 2 2 3 1",
  "0 0 2 0 1 1",
  "0 0 1 1 0 2",
  "0 2 1 1 2 2 1 3",
  "0 2 1 3 0 4",
  "0 4 1 3 2 4",
  "2 4 1 3 2 2 3 3",
  "2 4 3 3 4 4",
  "4 4 3 3 4 2",
  "4 2 3 3 2 2 3 1",
  "4 2 3 1 4 0",
  "4 0 3 1 2 0",
].map(
  (corners) =>
    `M${corners
      .split(" ")
      .map((n) => (Number(n) * CHART) / 4)
      .join(" ")}Z`,
);

/** Where the planets and the number of the sign stand in each house. As in the PDF. */
const SPOTS: readonly (readonly [number, number, number, number])[] = [
  [0.5, 0.22, 0.5, 0.435],
  [0.25, 0.085, 0.25, 0.205],
  [0.09, 0.25, 0.205, 0.25],
  [0.22, 0.5, 0.435, 0.5],
  [0.09, 0.75, 0.205, 0.75],
  [0.25, 0.915, 0.25, 0.795],
  [0.5, 0.78, 0.5, 0.565],
  [0.75, 0.915, 0.75, 0.795],
  [0.91, 0.75, 0.795, 0.75],
  [0.78, 0.5, 0.565, 0.5],
  [0.91, 0.25, 0.795, 0.25],
  [0.75, 0.085, 0.75, 0.205],
];

/** Houses at the left and right edge are narrow, the four in the middle are wide. */
function rowsOf(house: number, planets: readonly string[]): readonly string[] {
  const isSide = [2, 4, 8, 10].includes(house);
  const most = isSide ? (planets.length > 4 ? 2 : 1) : [0, 3, 6, 9].includes(house) ? 3 : 4;
  const rows: string[] = [];
  for (let from = 0; from < planets.length; from += most) {
    rows.push(planets.slice(from, from + most).join(" "));
  }
  return rows;
}

export function BirthChart({
  chart,
  planets,
  label,
}: {
  chart: ChartDrawing;
  /** The short names of the planets in the language of the report. */
  planets: Readonly<Record<string, string>>;
  label: string;
}) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`-1 -1 ${CHART + 2} ${CHART + 2}`}
      className="block h-auto w-full max-w-md text-primary"
    >
      <ChartLines />
      {SPOTS.map(([x, y, signX, signY], house) => {
        const rows = rowsOf(
          house,
          chart.houses[house]!.map((planet) => planets[planet]!),
        );
        const size = rows.length > 3 ? 14 : rows.length > 2 ? 16 : 18;
        const gap = size * 1.25;
        return (
          <g key={house} textAnchor="middle" dominantBaseline="central">
            <text x={at(signX)} y={at(signY)} fontSize={15} className="fill-muted-foreground">
              {((chart.firstSign - 1 + house) % 12) + 1}
            </text>
            {rows.map((row, line) => (
              <text
                key={row}
                x={at(x)}
                y={at(y) + (line - (rows.length - 1) / 2) * gap}
                fontSize={size}
                fontWeight={600}
                className="fill-foreground"
              >
                {row}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}

/** The chart in small. Decorative: the name always stands beside it. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 440 440"
      className="block shrink-0 bg-primary text-primary-foreground"
    >
      <g transform="translate(40 40)">
        <ChartLines width={21} />
      </g>
    </svg>
  );
}
