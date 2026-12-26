/** Black on white in every look: a camera needs it. The only place with colours of its own. */
import type { QrCode as Grid } from "@arthaveda/accounts/contract";

export function QrCode({ qr, label }: { qr: Grid; label: string }) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      shapeRendering="crispEdges"
      className="w-full border border-border"
    >
      <rect width="100%" height="100%" fill="#ffffff" />
      <path d={qr.path} fill="#000000" />
    </svg>
  );
}
