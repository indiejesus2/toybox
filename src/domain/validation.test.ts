import { describe, expect, it } from "vitest";
import { ValidationError, cleanOptionalText, cleanText, cleanUrl } from "@/domain/validation";

describe("validation", () => {
  it("cleanText trims and rejects whitespace-only", () => {
    expect(cleanText("  Maya ", "Name", { min: 1, max: 100 })).toBe("Maya");
    expect(() => cleanText("   ", "Name", { min: 1, max: 100 })).toThrow(ValidationError);
  });
  it("cleanText rejects over-long", () => {
    expect(() => cleanText("a".repeat(201), "Name", { min: 1, max: 200 })).toThrow(
      "Name must be between 1 and 200 characters",
    );
  });
  it("cleanText rejects non-strings", () => {
    expect(() => cleanText(5, "Name", { min: 1, max: 10 })).toThrow(ValidationError);
  });
  it("cleanOptionalText maps empty to null", () => {
    expect(cleanOptionalText("  ", "Note", 10)).toBeNull();
    expect(cleanOptionalText(null, "Note", 10)).toBeNull();
    expect(cleanOptionalText(" hi ", "Note", 10)).toBe("hi");
    expect(() => cleanOptionalText("a".repeat(11), "Note", 10)).toThrow(ValidationError);
    expect(() => cleanOptionalText(3, "Note", 10)).toThrow(ValidationError);
  });
  it("cleanUrl rejects non-http links", () => {
    for (const bad of ["javascript:alert(1)", "ftp://x.com/a", "not a url"]) {
      expect(() => cleanUrl(bad)).toThrow("Links must start with http:// or https://");
    }
    expect(cleanUrl("")).toBeNull();
    expect(cleanUrl("  ")).toBeNull();
  });
  it("cleanUrl pulls the link out of share-sheet text", () => {
    expect(cleanUrl("Cool Toy https://www.amazon.com/dp/B07XYZ1234")).toEqual({
      url: "https://www.amazon.com/dp/B07XYZ1234",
      urlKey: "amazon:B07XYZ1234",
    });
    expect(cleanUrl("Check this out: https://a.co/d/xyz. And http://second.example/b")).toEqual({
      url: "https://a.co/d/xyz",
      urlKey: "a.co/d/xyz",
    });
    expect(cleanUrl("Amazon.com : Wooden Train\nhttps://www.target.com/p/x")?.url).toBe("https://www.target.com/p/x");
  });
  it("cleanUrl adds https:// to a bare host and path", () => {
    expect(cleanUrl("target.com/p/x")).toEqual({ url: "https://target.com/p/x", urlKey: "target.com/p/x" });
    expect(cleanUrl(" www.lego.com ")).toEqual({ url: "https://www.lego.com", urlKey: "lego.com" });
    expect(cleanUrl("shop.example:8080/toy?id=1")?.url).toBe("https://shop.example:8080/toy?id=1");
  });
  it("cleanUrl still rejects things that aren't web links", () => {
    for (const bad of ["javascript:alert(1)", "ftp://x.com/a", "not a url", "mailto:a@b.com", "nodot", "two words.com"]) {
      expect(() => cleanUrl(bad)).toThrow("Links must start with http:// or https://");
    }
  });
  it("cleanUrl returns url and urlKey, rejects too long", () => {
    expect(cleanUrl(" https://www.target.com/p/x/ ")).toEqual({
      url: "https://www.target.com/p/x/",
      urlKey: "target.com/p/x",
    });
    expect(() => cleanUrl("https://x.com/" + "a".repeat(2000))).toThrow(
      "Links must be 2000 characters or fewer",
    );
  });
});
