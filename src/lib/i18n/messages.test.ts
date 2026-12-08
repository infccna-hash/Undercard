import { describe, expect, it } from "vitest";
import { localizeMessage } from "./messages";

describe("localizeMessage", () => {
  it("translates known messages, keeping what varies", () => {
    expect(localizeMessage("fr", "Sign in first.")).toBe("Connecte-toi d'abord.");
    expect(localizeMessage("fr", "@kima is taken. Try another.")).toBe("@kima est déjà pris. Essaie autre chose.");
    expect(localizeMessage("ar", "No fighter goes by @old_timer.")).toBe("لا يوجد مقاتل باسم @old_timer.");
    expect(localizeMessage("fr", "The Wall only spars in The Basement. Head to the gym to fight them.")).toBe(
      "The Wall ne s'entraîne qu'au Sous-sol. Va au Sous-sol pour l'affronter.",
    );
  });
  it("leaves English and unknown messages alone", () => {
    expect(localizeMessage("en", "Sign in first.")).toBe("Sign in first.");
    expect(localizeMessage("fr", "Something brand new.")).toBe("Something brand new.");
  });
  it("doesn't treat regex characters in a message as a pattern", () => {
    expect(localizeMessage("fr", "Sign in firstX")).toBe("Sign in firstX");
  });
});
