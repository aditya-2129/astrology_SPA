"use client";

/** Press a house and read what it stands for. */
import { useState } from "react";
import { fill } from "@/lib/fill";
import type { Texts } from "@/text/en";
import { CHART, HOUSES } from "./chart";

/** Where the name of each house stands, in quarters of the square. */
const NAMES: readonly (readonly [number, number])[] = [
  [2, 0.95],
  [1, 0.42],
  [0.42, 1.03],
  [1, 2.03],
  [0.42, 3.03],
  [1, 3.68],
  [2, 3.03],
  [3, 3.68],
  [3.58, 3.03],
  [3, 2.03],
  [3.58, 1.03],
  [3, 0.42],
];

export function HouseChart({ first = 2, texts }: { first?: number; texts: Texts["houses"] }) {
  const [open, setOpen] = useState(first);
  const words = (house: number) => texts[`h${house}` as "h1"];
  const [name, about] = words(open);
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      <svg
        role="group"
        aria-label={texts.label}
        viewBox={`-3 -3 ${CHART + 6} ${CHART + 6}`}
        className="block h-auto w-full text-primary"
      >
        {HOUSES.map((shape, index) => {
          const house = index + 1;
          const isOpen = house === open;
          const [x, y] = NAMES[index]!;
          return (
            <g
              key={shape}
              role="button"
              tabIndex={0}
              aria-pressed={isOpen}
              aria-label={fill(texts.house, { n: house, name: words(house)[0] })}
              className="group cursor-pointer outline-none"
              onClick={() => setOpen(house)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                setOpen(house);
              }}
            >
              <path
                d={shape}
                strokeWidth={1.5}
                className={`stroke-primary group-focus-visible:stroke-[5] ${isOpen ? "fill-primary" : "fill-background group-hover:fill-chosen"}`}
              />
              <text
                x={(x * CHART) / 4}
                y={(y * CHART) / 4}
                dominantBaseline="central"
                textAnchor="middle"
                fontSize={16}
                fontWeight={600}
                className={`pointer-events-none ${isOpen ? "fill-primary-foreground" : "fill-foreground"}`}
              >
                {words(house)[0]}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="type-small">{texts.press}</p>
      <div aria-live="polite" className="min-h-28">
        <p className="font-heading type-sub">{fill(texts.house, { n: open, name })}</p>
        <p>{about}</p>
      </div>
    </div>
  );
}
