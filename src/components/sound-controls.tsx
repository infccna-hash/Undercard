"use client";

import { useEffect, useState } from "react";
import { getSettings, onSettings, setSettings, sfx, unlock, type SoundSettings } from "@/lib/audio/sound";
import { isMusicPlaying, startMusic, stopMusic } from "@/lib/audio/music";

/**
 * Three toggles in the header: fight sounds, music, and house fighters' trash talk. Browsers block audio
 * until the first tap, so audio wakes up on the first interaction anywhere.
 * Music is off until you turn it on; sound effects are on.
 */
export function SoundControls() {
  const [s, setS] = useState<SoundSettings>({ sfx: true, music: false, voices: true });

  useEffect(() => {
    setS(getSettings());
    const off = onSettings(setS);
    const wake = () => {
      unlock();
      if (getSettings().music && !isMusicPlaying()) startMusic();
    };
    window.addEventListener("pointerdown", wake, { once: true });
    window.addEventListener("keydown", wake, { once: true });
    return () => {
      off();
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
    };
  }, []);

  const toggleMusic = () => {
    unlock();
    const next = setSettings({ music: !s.music });
    if (next.music) startMusic();
    else stopMusic();
  };
  const toggleSfx = () => {
    unlock();
    const next = setSettings({ sfx: !s.sfx });
    if (next.sfx) sfx("tap");
  };

  const toggleVoices = () => setSettings({ voices: !s.voices });

  const btn = "flex size-8 items-center justify-center rounded-lg border-2 border-ink transition-colors";
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button type="button" onClick={toggleMusic} aria-pressed={s.music} aria-label={s.music ? "Turn music off" : "Turn music on"} title={s.music ? "Music on" : "Music off"} className={`${btn} ${s.music ? "bg-volt" : "bg-card opacity-60"}`}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M9 18V6l11-2v12" fill="none" stroke="#000" strokeWidth="2.5" strokeLinejoin="round" /><circle cx="6.5" cy="18" r="2.8" fill="#000" /><circle cx="17.5" cy="16" r="2.8" fill="#000" />{!s.music ? <path d="M3 3l18 18" stroke="#e8202f" strokeWidth="2.5" /> : null}</svg>
      </button>
      <button type="button" onClick={toggleSfx} aria-pressed={s.sfx} aria-label={s.sfx ? "Turn fight sounds off" : "Turn fight sounds on"} title={s.sfx ? "Sounds on" : "Sounds off"} className={`${btn} ${s.sfx ? "bg-volt" : "bg-card opacity-60"}`}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M4 9h4l5-4v14l-5-4H4z" fill="#000" />{s.sfx ? <path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" fill="none" stroke="#000" strokeWidth="2.2" strokeLinecap="round" /> : <path d="M16 9l5 6M21 9l-5 6" stroke="#e8202f" strokeWidth="2.5" strokeLinecap="round" />}</svg>
      </button>
      <button type="button" onClick={toggleVoices} aria-pressed={s.voices} aria-label={s.voices ? "Mute fighters' trash talk" : "Let fighters talk"} title={s.voices ? "Trash talk on" : "Trash talk off"} className={`${btn} ${s.voices ? "bg-volt" : "bg-card opacity-60"}`}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d="M4 5h16v10H10l-4 4v-4H4z" fill="none" stroke="#000" strokeWidth="2.3" strokeLinejoin="round" />{s.voices ? <path d="M8 10h8" stroke="#000" strokeWidth="2.3" strokeLinecap="round" /> : <path d="M3 3l18 18" stroke="#e8202f" strokeWidth="2.5" />}</svg>
      </button>
    </div>
  );
}
