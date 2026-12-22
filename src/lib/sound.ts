// ─── MineSheet sound engine — synthesized alarm tones via Web Audio ───────────
// No audio files needed: every tone is generated with oscillators, so it works
// fully offline and starts instantly.
"use client";

export type ToneName = "chime" | "beep" | "sunrise" | "siren";

export const TONES: { name: ToneName; label: string; desc: string }[] = [
  { name: "chime", label: "Crystal Chime", desc: "Soft bells — gentle nudge" },
  { name: "beep", label: "Classic Beep", desc: "Traditional alarm beeps" },
  { name: "sunrise", label: "Sunrise", desc: "Rising morning arpeggio" },
  { name: "siren", label: "Siren", desc: "Urgent — impossible to miss" },
];

let ctx: AudioContext | null = null;
let loopTimer: number | null = null;
let active: { osc: OscillatorNode; gain: GainNode }[] = [];

function ac(): AudioContext {
  if (!ctx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    ctx = new Ctor();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function tone(
  freq: number,
  start: number,
  dur: number,
  type: OscillatorType,
  gain = 0.16,
  glideTo?: number
) {
  const c = ac();
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + dur);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.025);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(start);
  osc.stop(start + dur + 0.08);
  active.push({ osc, gain: g });
  osc.onended = () => {
    active = active.filter((n) => n.osc !== osc);
  };
}

/** One repetition of a tone pattern starting at AudioContext time t0. */
function pattern(name: ToneName, t0: number) {
  switch (name) {
    case "chime": // bell arpeggio
      [1318.5, 1568, 2093].forEach((f, i) =>
        tone(f, t0 + i * 0.18, 1.0, "sine", 0.16)
      );
      break;
    case "beep": // 4 classic beeps
      for (let i = 0; i < 4; i++) tone(880, t0 + i * 0.24, 0.13, "square", 0.11);
      break;
    case "sunrise": // rising major arpeggio
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone(f, t0 + i * 0.15, 0.55, "triangle", 0.15)
      );
      break;
    case "siren": // urgent up/down sweep
      tone(620, t0, 0.5, "sawtooth", 0.12, 1050);
      tone(1050, t0 + 0.52, 0.5, "sawtooth", 0.12, 620);
      break;
  }
}

const PATTERN_SECONDS: Record<ToneName, number> = {
  chime: 1.9,
  beep: 1.6,
  sunrise: 1.7,
  siren: 1.1,
};

/** Short one-shot sample of a tone (for the tone picker). */
export function playPreview(name: ToneName) {
  stopAlarm();
  pattern(name, ac().currentTime + 0.04);
}

/** Start an alarm that repeats its pattern until stopAlarm() is called. */
export function startAlarm(name: ToneName) {
  stopAlarm();
  const c = ac();
  const tick = () => pattern(name, c.currentTime + 0.06);
  tick();
  loopTimer = window.setInterval(tick, PATTERN_SECONDS[name] * 1000);
}

/** Stop the alarm loop and silence anything currently sounding. */
export function stopAlarm() {
  if (loopTimer !== null) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
  const c = ctx;
  if (c) {
    const now = c.currentTime;
    for (const { osc, gain } of active) {
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(0, now);
        osc.stop(now);
      } catch {
        /* already stopped */
      }
    }
    active = [];
  }
}

/** Unlock audio playback inside a user gesture (required by mobile browsers). */
export function unlockAudio() {
  try {
    const c = ac();
    const osc = c.createOscillator();
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    osc.connect(g);
    g.connect(c.destination);
    osc.start();
    osc.stop(c.currentTime + 0.03);
  } catch {
    /* ignore */
  }
}
