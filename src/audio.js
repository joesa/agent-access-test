/**
 * Tiny WebAudio helper for OrbitCalc's key sounds.
 *
 * Every sound is a short synthesised blip — no audio files, nothing fetched,
 * nothing stored. The AudioContext is created lazily on the first user gesture
 * (browsers require a gesture before audio can start), and a master switch
 * turns everything on or off.
 */

export function createSound() {
  let ctx = null;
  let enabled = true;

  function ensureContext() {
    if (!ctx) {
      const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContextClass) return null;
      try {
        ctx = new AudioContextClass();
      } catch {
        return null;
      }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function blip({ frequency, duration, type = 'sine', gain = 0.07, slideTo = null }) {
    if (!enabled) return;
    const audio = ensureContext();
    if (!audio) return;
    try {
      const now = audio.currentTime;
      const oscillator = audio.createOscillator();
      const envelope = audio.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, now);
      if (slideTo !== null) {
        oscillator.frequency.exponentialRampToValueAtTime(Math.max(slideTo, 1), now + duration);
      }
      envelope.gain.setValueAtTime(gain, now);
      envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(envelope).connect(audio.destination);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.02);
    } catch {
      // Audio is a nicety; never let it break the calculator.
    }
  }

  return {
    setEnabled(value) {
      enabled = !!value;
    },
    isEnabled() {
      return enabled;
    },
    /** Call from a user gesture so the context is allowed to start. */
    unlock() {
      ensureContext();
    },
    keyClick() {
      blip({ frequency: 540, duration: 0.05, type: 'triangle', gain: 0.05, slideTo: 240 });
    },
    equals() {
      blip({ frequency: 660, duration: 0.1, type: 'sine', gain: 0.06, slideTo: 990 });
    },
    error() {
      blip({ frequency: 150, duration: 0.18, type: 'sawtooth', gain: 0.045, slideTo: 90 });
    }
  };
}

export default createSound;