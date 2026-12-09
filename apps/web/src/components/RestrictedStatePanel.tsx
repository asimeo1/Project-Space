import Link from "next/link";
import type { RestrictedAccountStateKind } from "../lib/auth-api";
import { RESTRICTED_ACCOUNT_STATES } from "../lib/restricted-states";

export function RestrictedStatePanel({ state }: { state: RestrictedAccountStateKind }) {
  const copy = RESTRICTED_ACCOUNT_STATES[state];
  const alertClass =
    copy.tone === "error"
      ? "retro-alert retro-alert-error"
      : copy.tone === "warning"
        ? "retro-alert retro-alert-warning"
        : "retro-alert retro-alert-info";

  return (
    <section className={alertClass} role="alert" data-restricted-state={state}>
      <h2 style={{ margin: "0 0 6px", fontSize: "13px" }}>{copy.heading}</h2>
      <p style={{ margin: "0 0 6px" }}>{copy.summary}</p>
      <p style={{ margin: 0 }}>{copy.guidance}</p>
      {copy.actionHref && copy.actionLabel ? (
        <p style={{ margin: "8px 0 0" }}>
          <Link href={copy.actionHref}>{copy.actionLabel}</Link>
        </p>
      ) : null}
    </section>
  );
}
