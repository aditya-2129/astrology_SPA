/** What someone agrees to, above the box to tick. */
import type { Notice } from "@arthaveda/checkout/contract";

export function PrivacyNotice({ notice }: { notice: Omit<Notice, "version" | "agreement"> }) {
  return (
    <section
      aria-labelledby="notice-title"
      className="flex flex-col gap-3 border border-border p-4 sm:p-5"
    >
      <h2 id="notice-title" className="type-section">
        {notice.title}
      </h2>
      {notice.draft ? <p className="font-semibold text-warning">{notice.draft}</p> : null}
      {notice.sections.map(({ heading, text }) => (
        <div key={heading}>
          <h3 className="font-semibold">{heading}</h3>
          <p>{text}</p>
        </div>
      ))}
    </section>
  );
}
