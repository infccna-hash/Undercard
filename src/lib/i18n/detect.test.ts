import { describe, expect, it } from "vitest";
import { fromAcceptLanguage } from "./detect";

describe("fromAcceptLanguage", () => {
  it("picks the first language we speak", () => {
    expect(fromAcceptLanguage("fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7")).toBe("fr");
    expect(fromAcceptLanguage("ar-DZ,ar;q=0.9,fr;q=0.8")).toBe("ar");
    expect(fromAcceptLanguage("en-GB,en;q=0.9")).toBe("en");
  });
  it("skips languages we don't speak", () => {
    expect(fromAcceptLanguage("de-DE,de;q=0.9,fr;q=0.5")).toBe("fr");
    expect(fromAcceptLanguage("de,es")).toBeNull();
  });
  it("respects q weights over order", () => {
    expect(fromAcceptLanguage("en;q=0.3,ar;q=0.8")).toBe("ar");
    expect(fromAcceptLanguage("fr;q=0,en")).toBe("en");
  });
  it("handles empty and junk headers", () => {
    expect(fromAcceptLanguage(null)).toBeNull();
    expect(fromAcceptLanguage("")).toBeNull();
    expect(fromAcceptLanguage("*")).toBeNull();
    expect(fromAcceptLanguage(";;,,")).toBeNull();
  });
});
