import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE = "prov_unlocked";
const SECRET = (process.env.SESSION_SECRET || "provenance-dev-secret-change-me").trim();

export function signUnlock(mint: string, signature: string): string {
  const payload = mint + "." + signature;
  const mac = createHmac("sha256", SECRET).update(payload).digest("base64url");
  return payload + "." + mac;
}

export function verifyUnlockValue(value: string | undefined, mint: string): boolean {
  if (!value) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [m, sig, mac] = parts;
  if (m !== mint) return false;
  const expected = createHmac("sha256", SECRET).update(m + "." + sig).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function hasUnlocked(mint: string | null): Promise<boolean> {
  if (!mint) return false;
  if ((process.env.REPORT_PRICE_LAMPORTS ?? "5000000") === "0") return true;
  const jar = await cookies();
  return verifyUnlockValue(jar.get(COOKIE)?.value, mint);
}

export const UNLOCK_COOKIE = COOKIE;
