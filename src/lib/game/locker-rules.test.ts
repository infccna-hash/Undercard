import { describe, expect, it } from "vitest";
import { messageProblem, MESSAGE_MAX } from "@/lib/game/locker-rules";

describe("what a message may carry", () => {
  it("lets ordinary talk through, in any language", () => {
    for (const m of ["who's up for a fight tonight?", "GG @karim, that heavy on turn 6 was filthy", "On se retrouve à 21h ?", "مين جاهز للنزال الليلة؟", "I won 3 of my last 5"]) {
      expect(messageProblem(m)).toBeNull();
    }
  });

  it("blocks links, emails, phone numbers and payment or messenger handles", () => {
    for (const m of ["see https://example.com", "www.site.net", "join mygroup.gg", "mail me: a.b@c.org", "call +213 555 12 34 56", "0555123456 text me", "send it on paypal", "add me on whatsapp", "t.me/fightclub"]) {
      expect(messageProblem(m)).not.toBeNull();
    }
  });

  it("needs words, and not too many", () => {
    expect(messageProblem("   ")).not.toBeNull();
    expect(messageProblem("x".repeat(MESSAGE_MAX + 1))).not.toBeNull();
    expect(messageProblem("x".repeat(MESSAGE_MAX))).toBeNull();
  });
});
