import { cleanName, cleanOptionalText } from "@/domain/validation";

/**
 * Trims and length-checks the profile fields people type (name 1–100, phone 0–30; blank phone → null).
 * Control characters in the name become spaces. Throws ValidationError.
 */
export function cleanProfile<T extends { name?: unknown; phone?: unknown }>(data: T): T {
  return {
    ...data,
    ...("name" in data ? { name: cleanName(data.name, "Name", { min: 1, max: 100 }) } : {}),
    ...("phone" in data ? { phone: cleanOptionalText(data.phone, "Phone", 30) } : {}),
  };
}
