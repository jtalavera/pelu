import { Children, type ReactNode } from "react";

export type SectionIconName = "user" | "camera" | "clock" | "calendar" | "coffee" | "tablet" | "phone";

const PATHS: Record<SectionIconName, ReactNode> = {
  user: (
    <>
      <circle cx="12" cy="8" r="3.8" />
      <path d="M4.5 20c.8-4 3.8-6 7.5-6s6.7 2 7.5 6" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l1.6-2.2h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5.5l3.5 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  coffee: (
    <>
      <path d="M5 9h11v5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14V9z" />
      <path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16" />
      <path d="M8 3.5v2M11.5 3.5v2" />
    </>
  ),
  tablet: (
    <>
      <rect x="3.5" y="4.5" width="17" height="14" rx="2.5" />
      <path d="M10.5 15.5h3M8 21h8" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.5" />
      <path d="M11 18h2" />
    </>
  ),
};

type Props = {
  icon: SectionIconName;
  title: string;
  /** One line under the title (a node, so a screen can tag it with a test id). */
  description?: ReactNode;
  /** A switch or a button, on the right of the header. */
  right?: ReactNode;
  /** A card with a switch is outlined in the primary color while it is on. */
  on?: boolean;
  testId?: string;
  /** What goes under the header, below a divider. Nothing (or only empty nodes) → no divider. */
  children?: ReactNode;
};

/**
 * HU-103: the one card every tab of «Editar profesional» (Datos, Horario y descanso, Acceso) is made of:
 * icon · title with a one-line explanation · switch or button on the right, and the fields under a divider.
 */
export function ProfessionalSectionCard({ icon, title, description, right, on, testId, children }: Props) {
  const hasBody = Children.toArray(children).length > 0;
  return (
    <section
      data-testid={testId}
      data-on={on === undefined ? undefined : on ? "true" : "false"}
      className={`flex min-w-0 flex-col gap-3 rounded-2xl border-[1.5px] bg-surface px-4 py-3 ${
        on ? "border-primary" : "border-line"
      }`}
    >
      <div className="flex min-h-11 items-center gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-lt text-primary">
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            {PATHS[icon]}
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 text-[15.5px] font-extrabold leading-snug text-ink">{title}</h3>
          {description ? <p className="m-0 mt-px break-words text-[13px] leading-snug text-ink-2">{description}</p> : null}
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </div>
      {hasBody ? <div className="flex flex-col gap-3 border-t border-line pt-3">{children}</div> : null}
    </section>
  );
}
