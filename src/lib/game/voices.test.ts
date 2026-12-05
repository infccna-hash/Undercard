/** House fighters' lines: decided by the fight, the same in every language, complete in every locale. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newBoard, type Board } from "./ring";
import { BIG_HIT, VOICED, VOICE_LINES, VOICE_TRIGGERS, hash32, voiceKey, voiceTrigger, type VoiceStep } from "./voices";
import { translate, type Key } from "@/lib/i18n/dict";
import { createHarness } from "@/test/pg-supabase";

const LOCALES = ["en", "fr", "ar"] as const;

function step(over: Partial<VoiceStep> & { mod?: (b: Board) => void } = {}): { s: VoiceStep; prev: Board } {
  const prev = newBoard(140, 140);
  prev.turn = 6;
  const board = structuredClone(prev);
  over.mod?.(board);
  return { prev, s: { round: 11, turn: 6, beat: 1, actor: "a", damage: 0, board, ...over } };
}

describe("hash32", () => {
  it("is plain FNV-1a: fixed values, forever", () => {
    expect(hash32("")).toBe(0x811c9dc5);
    expect(hash32("a")).toBe(0xe40c292c);
    expect(hash32("foobar")).toBe(0xbf9cf968);
  });
});

describe("voiceTrigger", () => {
  it("speaks first on the very first beat of the fighter's first turn", () => {
    const { s, prev } = step({ actor: "b", turn: 2, beat: 1 });
    expect(voiceTrigger(s, prev, "b", null)).toBe("open");
    expect(voiceTrigger({ ...s, beat: 2 }, prev, "b", null)).toBeNull();
    expect(voiceTrigger({ ...s, turn: 4 }, prev, "b", null)).toBeNull();
  });

  it("big hits, either way; small ones pass", () => {
    expect(voiceTrigger(step({ actor: "b", damage: BIG_HIT }).s, step().prev, "b", null)).toBe("hit");
    expect(voiceTrigger(step({ actor: "a", damage: BIG_HIT }).s, step().prev, "b", null)).toBe("hurt");
    expect(voiceTrigger(step({ actor: "b", damage: BIG_HIT - 1 }).s, step().prev, "b", null)).toBeNull();
  });

  it("dropping into the last fifth beats everything but the end", () => {
    const { s, prev } = step({ actor: "a", damage: 20, mod: (b) => { b.b.hp = 28; } });
    expect(voiceTrigger(s, prev, "b", null)).toBe("low");
    expect(voiceTrigger(s, prev, "b", { winner: "b" })).toBe("win");
    expect(voiceTrigger(s, prev, "b", { winner: "a" })).toBe("lose");
    expect(voiceTrigger(s, prev, "b", { winner: null })).toBeNull();
  });

  it("taking the lead back on their own action", () => {
    const prev = newBoard(140, 140);
    prev.b.hp = 100;
    const board = structuredClone(prev);
    board.a.hp = 95;
    expect(voiceTrigger({ round: 9, turn: 6, beat: 1, actor: "b", damage: 5, board }, prev, "b", null)).toBe("lead");
  });
});

describe("voiceKey", () => {
  it("same fight, same moment, same line: every time, for everyone", () => {
    const { s } = step();
    const k = voiceKey("fight-1", s, "b", "haymaker", "win");
    for (let i = 0; i < 5; i++) expect(voiceKey("fight-1", s, "b", "haymaker", "win")).toBe(k);
    expect(k).toMatch(/^voice\.haymaker\.win\.[01]$/);
  });

  it("the pick doesn't depend on the language: one key, translated three ways", () => {
    for (let r = 1; r <= 40; r++) {
      const k = voiceKey(`f${r}`, { ...step().s, round: r }, "b", "the_liar", "open")!;
      const texts = LOCALES.map((l) => translate(l, k as Key, { them: "X" }));
      texts.forEach((t) => expect(t).not.toBe(k));
      expect(new Set(texts).size).toBe(3);
    }
  });

  it("different fights get different lines, and hits only sometimes get a word", () => {
    const keys = new Set<string>(), spoken: boolean[] = [];
    for (let r = 1; r <= 60; r++) {
      keys.add(String(voiceKey(`fight-${r}`, step().s, "b", "old_timer", "win")));
      spoken.push(voiceKey(`fight-${r}`, { ...step().s, round: r }, "b", "old_timer", "hit") !== null);
    }
    expect(keys.size).toBe(VOICE_LINES);
    const share = spoken.filter(Boolean).length / spoken.length;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.75);
  });

  it("strangers and silence stay silent", () => {
    expect(voiceKey("f", step().s, "b", "some_player", "win")).toBeNull();
    expect(voiceKey("f", step().s, "b", "haymaker", null)).toBeNull();
  });

  it("no chance anywhere in the picking", () => {
    const src = readFileSync(join(__dirname, "voices.ts"), "utf8");
    expect(src).not.toMatch(/Math\.random|Date\.now|new Date/);
  });
});

describe("the lines themselves", () => {
  it("every voiced fighter has every trigger, every line, in every language, and nothing extra", () => {
    for (const h of VOICED)
      for (const tr of VOICE_TRIGGERS)
        for (let n = 0; n < VOICE_LINES; n++) {
          const k = `voice.${h}.${tr}.${n}` as Key;
          const en = translate("en", k);
          for (const l of LOCALES) {
            const t = translate(l, k);
            expect(t, `${l} ${k}`).not.toBe(k);
            expect(t.trim().length, `${l} ${k}`).toBeGreaterThan(0);
            expect(t.includes("{them}"), `${l} ${k}: {them} must match English`).toBe(en.includes("{them}"));
          }
        }
    const dict = readFileSync(join(__dirname, "..", "i18n", "dict.ts"), "utf8");
    const all = dict.match(/"voice\.[a-z_]+\.[a-z]+\.\d+"/g) ?? [];
    expect(all.length).toBe(VOICED.length * VOICE_TRIGGERS.length * VOICE_LINES * LOCALES.length);
  });

  it("every house fighter in the database has a voice", async () => {
    const h = await createHarness();
    const rows = await h.sql<{ handle: string }>(`select handle from profiles where is_house`);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(VOICED as readonly string[]).toContain(r.handle);
  });
});
