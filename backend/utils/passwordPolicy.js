import crypto from "crypto";

const COMMON_WEAK_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "password",
  "password1",
  "password123",
  "qwerty123",
  "11111111",
  "admin123",
  "hemo1234",
  "letmein1",
  "welcome1",
]);

/**
 * Enforce minimum length (8+), character diversity, and reject common weak passwords.
 * Returns { valid: boolean, message?: string }.
 */
export function validatePasswordStrength(password) {
  const pw = String(password || "");
  if (pw.length < 8) {
    return {
      valid: false,
      message: "Password must contain at least 8 characters.",
    };
  }
  if (COMMON_WEAK_PASSWORDS.has(pw.toLowerCase())) {
    return {
      valid: false,
      message: "This password is too common. Please choose a stronger password.",
    };
  }
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/[0-9!@#$%^&*(),.?":{}|<>]/.test(pw)) {
    return {
      valid: false,
      message:
        "Password must include uppercase, lowercase, and a number or special character.",
    };
  }
  return { valid: true };
}

/**
 * Generate a one-time temporary password that satisfies validatePasswordStrength().
 */
export function generateTemporaryPassword() {
  const randomHex = crypto.randomBytes(4).toString("hex");
  return `Hemo!${randomHex}9A`;
}
