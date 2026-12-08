import { describe, expect, it } from "vitest";
import { ago, timeAgo } from "./format";

const now = Date.parse("2026-12-08T12:00:00Z");
const before = (sec: number) => new Date(now - sec * 1000).toISOString();
/** Intl joins number and unit with a no-break space; compare as plain spaces. */
const plain = (s: string) => s.replace(/\s/g, " ");

describe("ago", () => {
  it("keeps the English house style", () => {
    expect(timeAgo(before(20), now)).toBe("just now");
    expect(ago("en", before(300), now)).toBe("5 min ago");
    expect(ago("en", before(3 * 3600), now)).toBe("3 h ago");
    expect(ago("en", before(2 * 86400), now)).toBe("2 d ago");
  });
  it("speaks French and Arabic", () => {
    expect(ago("fr", before(20), now)).toBe("à l'instant");
    expect(plain(ago("fr", before(300), now))).toBe("il y a 5 min");
    expect(ago("ar", before(20), now)).toBe("الآن");
    expect(plain(ago("ar", before(300), now))).toBe("قبل 5 دقائق");
  });
});

describe("ago with a bad timestamp", () => {
  it("returns nothing instead of throwing", () => {
    expect(ago("fr", "not a date", now)).toBe("");
    expect(ago("ar", "", now)).toBe("");
  });
});
