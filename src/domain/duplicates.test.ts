import { describe, expect, it } from "vitest";
import {
  describeDuplicate,
  findDuplicates,
  namesMatch,
  normalizeProductUrl,
  type ExistingItem,
} from "@/domain/duplicates";

function item(over: Partial<ExistingItem>): ExistingItem {
  return {
    id: "i1",
    childId: "c1",
    childName: "Maya",
    name: "Wooden Train Set",
    urlKey: null,
    status: "PLANNED",
    fromName: null,
    ...over,
  };
}
const seeAll = () => true;

describe("normalizeProductUrl", () => {
  it("amazon links on amazon.com.<cc> stores reduce to ASIN", () => {
    for (const host of ["amazon.com.au", "www.amazon.com.mx", "amazon.com.br", "amazon.co.uk", "amazon.de"]) {
      expect(normalizeProductUrl(`https://${host}/Name/dp/B07XYZ1234`)).toBe("amazon:B07XYZ1234");
    }
    expect(normalizeProductUrl("https://notamazon.com/dp/B07XYZ1234")).toBe("notamazon.com/dp/B07XYZ1234");
    expect(normalizeProductUrl("https://amazon.com.evil.example/dp/B07XYZ1234")).toBe(
      "amazon.com.evil.example/dp/B07XYZ1234",
    );
  });
  it("names with accents and non-Latin letters match", () => {
    expect(namesMatch("Café Kitchen Set", "café kitchen set")).toBe(true);
    expect(namesMatch("Paw Patrol Fahrzeug Über", "über fahrzeug paw patrol")).toBe(true);
    expect(namesMatch("木のおもちゃ", "木のおもちゃ")).toBe(true);
    expect(namesMatch("Café", "Caf")).toBe(false);
    expect(namesMatch("木のおもちゃ", "電車")).toBe(false);
  });
  it("amazon links reduce to ASIN", () => {
    expect(normalizeProductUrl("https://www.amazon.com/Some-Name/dp/B07XYZ1234/ref=sr_1?tag=x")).toBe("amazon:B07XYZ1234");
    expect(normalizeProductUrl("https://amazon.com/gp/product/b07xyz1234")).toBe("amazon:B07XYZ1234");
  });
  it("other links drop query, hash and trailing slash", () => {
    expect(normalizeProductUrl("https://www.Target.com/p/toy/-/A-123/?ref=abc#top")).toBe("target.com/p/toy/-/A-123");
  });
  it("rejects non-http", () => {
    expect(normalizeProductUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeProductUrl("nope")).toBeNull();
  });
});

describe("namesMatch", () => {
  it("matches near-identical names", () => {
    expect(namesMatch("Wooden Train Set", "wooden train-set!")).toBe(true);
    expect(namesMatch("LEGO Classic Bricks", "LEGO Classic Creative Bricks")).toBe(true);
  });
  it("does not match different things", () => {
    expect(namesMatch("Uno", "Uno Flip")).toBe(false);
    expect(namesMatch("Train", "Plane")).toBe(false);
  });
});

describe("findDuplicates", () => {
  it("matches by URL even with different names", () => {
    const items = [item({ name: "Choo choo", urlKey: "amazon:B07XYZ1234" })];
    const r = findDuplicates({ childId: "c1", name: "Something else", urlKey: "amazon:B07XYZ1234" }, items, seeAll);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kind: "visible", sameChild: true });
  });
  it("excludes the item being edited", () => {
    const items = [item({ id: "self" })];
    expect(findDuplicates({ childId: "c1", name: "Wooden Train Set", urlKey: null }, items, seeAll, "self")).toEqual([]);
  });
  it("marks siblings as not sameChild", () => {
    const items = [item({ childId: "c2", childName: "Leo" })];
    const r = findDuplicates({ childId: "c1", name: "Wooden Train Set", urlKey: null }, items, seeAll);
    expect(r[0]).toMatchObject({ kind: "visible", sameChild: false });
  });
  it("hidden child matches collapse to one generic warning", () => {
    const items = [
      item({ id: "a", childId: "c9", childName: "Secret" }),
      item({ id: "b", childId: "c9", childName: "Secret" }),
    ];
    const r = findDuplicates({ childId: "c1", name: "Wooden Train Set", urlKey: null }, items, (id) => id !== "c9");
    expect(r).toEqual([{ kind: "hidden" }]);
    expect(describeDuplicate(r[0])).toBe("Someone in this family already has something similar.");
  });
});

describe("describeDuplicate copy", () => {
  it("planned same child", () => {
    expect(describeDuplicate({ kind: "visible", sameChild: true, item: item({ fromName: "Uncle Ben" }) })).toBe(
      "Uncle Ben is already planning “Wooden Train Set”.",
    );
  });
  it("planned sibling", () => {
    expect(describeDuplicate({ kind: "visible", sameChild: false, item: item({ fromName: "Uncle Ben" }) })).toBe(
      "Uncle Ben is already planning “Wooden Train Set” for Maya.",
    );
  });
  it("pending counts as planned", () => {
    expect(describeDuplicate({ kind: "visible", sameChild: true, item: item({ status: "GIVEN_PENDING", fromName: "Ann" }) })).toBe(
      "Ann is already planning “Wooden Train Set”.",
    );
  });
  it("has", () => {
    expect(describeDuplicate({ kind: "visible", sameChild: true, item: item({ status: "HAS" }) })).toBe(
      "Maya already has “Wooden Train Set”.",
    );
    expect(describeDuplicate({ kind: "visible", sameChild: false, item: item({ status: "HAS" }) })).toBe(
      "Maya already has “Wooden Train Set”.",
    );
  });
  it("null fromName", () => {
    expect(describeDuplicate({ kind: "visible", sameChild: true, item: item({ fromName: null }) })).toBe(
      "Someone is already planning “Wooden Train Set”.",
    );
  });
});
