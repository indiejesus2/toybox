import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-next-path";

const origin = "http://localhost:3000";

describe("safeNextPath", () => {
  it("accepts same-origin paths", () => {
    expect(safeNextPath("/families/x", origin)).toBe("/families/x");
    expect(safeNextPath("/families/x?a=1", origin)).toBe("/families/x?a=1");
  });

  it.each([
    "//evil.com",
    "/..//evil.com",
    "/.//evil.com",
    "/a/..//evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    null,
  ])("rejects %j", (value) => {
    expect(safeNextPath(value, origin)).toBe("/families");
  });
});
