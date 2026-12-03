import { describe, expect, it } from "vitest";
import { ValidationError } from "@/domain/validation";
import { fitWithin, optionalPhoto, PHOTO_MESSAGE, requiredPhoto } from "@/domain/photos";

describe("fitWithin", () => {
  it("scales the longest side down to the limit, keeping the shape", () => {
    expect(fitWithin(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it("never enlarges", () => {
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("keeps at least one pixel on the short side", () => {
    expect(fitWithin(10000, 1, 1600)).toEqual({ width: 1600, height: 1 });
  });
});

describe("optionalPhoto", () => {
  it("returns a chosen file", () => {
    const file = new File([new Uint8Array([1, 2, 3])], "a.jpg", { type: "image/jpeg" });
    expect(optionalPhoto(file)).toBe(file);
  });

  it("treats a missing field or an empty file input as no photo", () => {
    expect(optionalPhoto(null)).toBeNull();
    expect(optionalPhoto(new File([], ""))).toBeNull();
  });

  it("rejects a text value with the photo message", () => {
    expect(() => optionalPhoto("not a file")).toThrow(new ValidationError(PHOTO_MESSAGE));
  });
});

describe("requiredPhoto", () => {
  it("rejects a missing or empty photo with the photo message", () => {
    expect(() => requiredPhoto(null)).toThrow(PHOTO_MESSAGE);
    expect(() => requiredPhoto(new File([], ""))).toThrow(PHOTO_MESSAGE);
    expect(() => requiredPhoto("x")).toThrow(PHOTO_MESSAGE);
  });

  it("returns a chosen file", () => {
    const file = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
    expect(requiredPhoto(file)).toBe(file);
  });
});
