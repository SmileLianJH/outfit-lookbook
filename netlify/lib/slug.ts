import { randomBytes } from "node:crypto";

export function createShareSlug() {
  return randomBytes(12).toString("base64url");
}
