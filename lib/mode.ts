/**
 * Trading mode is resolved in one pure place. Anything other than an explicit
 * "live" is paper, so a missing or mistyped variable fails safe.
 */
export type Mode = "paper" | "live";

export function resolveMode(value: string | undefined): Mode {
  return (value || "").trim().toLowerCase() === "live" ? "live" : "paper";
}

/** A live run is only legal with a keypair to sign with. */
export function canTradeLive(mode: Mode, keypairSecret: string | undefined): boolean {
  return mode === "live" && Boolean((keypairSecret || "").trim());
}
