import { describe, expect, it } from "vitest";
import { Pax8ApiError, codeFromStatus, redactSecrets, toPax8Error } from "../utils/errors.js";

describe("Pax8 errors", () => {
  it("maps HTTP statuses onto stable codes", () => {
    expect(codeFromStatus(401)).toBe("auth");
    expect(codeFromStatus(403)).toBe("auth");
    expect(codeFromStatus(404)).toBe("not_found");
    expect(codeFromStatus(429)).toBe("rate_limited");
    expect(codeFromStatus(422)).toBe("validation");
    expect(codeFromStatus(500)).toBe("upstream");
  });

  it("redacts tokens and client secrets from messages", () => {
    const raw =
      'Pax8 authentication failed: {"error":"access_denied","client_secret":"super-secret","access_token":"eyJabc.def"} Bearer eyJabc.def';
    const clean = redactSecrets(raw);
    expect(clean).not.toContain("super-secret");
    expect(clean).not.toContain("eyJabc");
    expect(clean).toContain("[redacted]");
  });

  it("keeps typed errors stable through toPax8Error", () => {
    const error = new Pax8ApiError("rate_limited", "slow down", {
      status: 429,
      retryAfter: "2",
    });
    expect(toPax8Error(error).toJSON()).toEqual({
      code: "rate_limited",
      message: "slow down",
      status: 429,
      retryAfter: "2",
    });
  });
});
