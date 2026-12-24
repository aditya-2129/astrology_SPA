/**
 * Held in the memory of the open page only, to carry recovery codes from the screen that made
 * them to the screen that shows them once. A reload loses it, which is the point.
 */
export interface Handover {
  /** Step 4 of first setup: the codes are still to be created. */
  readonly enrolment: boolean;
  readonly codes?: readonly string[];
}

let held: Handover | null = null;

export const handOver = (value: Handover) => {
  held = value;
};
export const peekHandover = () => held;
export const dropHandover = () => {
  held = null;
};
