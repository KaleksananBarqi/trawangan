/**
 * Layanan Feedback Audio & Event Eksekusi Broker (ADR-0031 v2)
 *
 * Memainkan nada WebAudio ringan saat order terisi, posisi ditutup, atau proteksi EA terpicu.
 */

export type ExecutionSoundKind = 'filled' | 'profit' | 'loss' | 'protection';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function playToneSequence(notes: Array<{ freq: number; delay: number; dur: number; gain?: number }>) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(n.freq, now + n.delay);
    const peak = n.gain ?? 0.06;
    g.gain.setValueAtTime(0.0001, now + n.delay);
    g.gain.exponentialRampToValueAtTime(peak, now + n.delay + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + n.delay + n.dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now + n.delay);
    osc.stop(now + n.delay + n.dur + 0.02);
  }
}

export function playExecutionSound(kind: ExecutionSoundKind, enabled = true): void {
  if (!enabled) return;
  try {
    if (kind === 'filled') {
      playToneSequence([
        { freq: 587.33, delay: 0, dur: 0.09 },
        { freq: 880, delay: 0.07, dur: 0.14 },
      ]);
    } else if (kind === 'profit') {
      playToneSequence([
        { freq: 523.25, delay: 0, dur: 0.08 },
        { freq: 659.25, delay: 0.07, dur: 0.08 },
        { freq: 1046.5, delay: 0.14, dur: 0.18 },
      ]);
    } else if (kind === 'loss') {
      playToneSequence([
        { freq: 392, delay: 0, dur: 0.1 },
        { freq: 293.66, delay: 0.09, dur: 0.18 },
      ]);
    } else {
      playToneSequence([
        { freq: 698.46, delay: 0, dur: 0.08 },
        { freq: 987.77, delay: 0.07, dur: 0.12 },
      ]);
    }
  } catch {
    // Abaikan jika browser memblokir AudioContext sebelum interaksi pengguna
  }
}
