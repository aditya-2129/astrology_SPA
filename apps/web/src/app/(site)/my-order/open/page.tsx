import { OpenOrder } from "@/components/checkout/open-order";
import { pageTitle } from "@/text";

export const generateMetadata = () => pageTitle("openOrder");

/**
 * Intentionally ignores query parameters so a one-use reference is never accepted via URL.
 */
export default function OpenOrderPage() {
  return <OpenOrder />;
}
