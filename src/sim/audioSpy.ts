import type { WaitHelper } from "../runtime/wait.ts";

export interface SoundSampleStats {
  anyPlaying: boolean;
  allPlaying: boolean;
  playingSamples: number;
  totalSamples: number;
  frequencies: number[];
  eventsCount: number;
}

export interface SoundPollOptions {
  intervalMs?: number;
}

export interface SoundApi {
  isPlaying(): boolean;
  frequency(): number;
  isSpeakerEnabled(): boolean;
  playedDuring(durationMs: number, options?: SoundPollOptions): Promise<boolean>;
  sampleDuring(durationMs: number, options?: SoundPollOptions): Promise<SoundSampleStats>;
}

interface AudioSpyState {
  toneActive: boolean;
  currentFreq: number;
  instructionsActiveCount: number;
  soundExpEvents: number;
  eventsCount: number;
}

const SPY_STATE_KEY = "__womTesterAudioSpy";
const WRAPPED_KEY = "__womTesterWrapped";

function getOrCreateSpyState(simWin: Window): AudioSpyState {
  const winAny = simWin as unknown as Record<string, unknown>;
  if (!winAny[SPY_STATE_KEY]) {
    winAny[SPY_STATE_KEY] = {
      toneActive: false,
      currentFreq: 0,
      instructionsActiveCount: 0,
      soundExpEvents: 0,
      eventsCount: 0,
    } satisfies AudioSpyState;
  }
  return winAny[SPY_STATE_KEY] as AudioSpyState;
}

/**
 * Installs idempotent audio spies on `pxsim.AudioContextManager` and
 * `pxsim.music.__playSoundExpression` to avoid `pxsim.music.isSoundPlaying()`
 * staying stuck `true` after the first tone stops.
 */
export function attachAudioSpies(simWin: Window): void {
  const pxsim = (simWin as unknown as { pxsim?: any }).pxsim;
  if (!pxsim) return;

  const state = getOrCreateSpyState(simWin);

  const acm = pxsim.AudioContextManager;
  if (acm && !acm[WRAPPED_KEY]) {
    acm[WRAPPED_KEY] = true;

    const origTone = typeof acm.tone === "function" ? acm.tone.bind(acm) : null;
    if (origTone) {
      acm.tone = (freq: number, gain: number, ...rest: unknown[]) => {
        if (freq > 0 && gain > 0) {
          state.toneActive = true;
          state.currentFreq = freq;
          state.eventsCount += 1;
        } else {
          state.toneActive = false;
          state.currentFreq = 0;
        }
        return origTone(freq, gain, ...rest);
      };
    }

    const origSetGain = typeof acm.setCurrentToneGain === "function"
      ? acm.setCurrentToneGain.bind(acm)
      : null;
    if (origSetGain) {
      acm.setCurrentToneGain = (gain: number, ...rest: unknown[]) => {
        if (gain <= 0) {
          state.toneActive = false;
          state.currentFreq = 0;
        }
        return origSetGain(gain, ...rest);
      };
    }

    for (const stopMethod of ["stop", "stopAll", "muteAllChannels"] as const) {
      const origStop = typeof acm[stopMethod] === "function"
        ? acm[stopMethod].bind(acm)
        : null;
      if (origStop) {
        acm[stopMethod] = (...args: unknown[]) => {
          state.toneActive = false;
          state.currentFreq = 0;
          return origStop(...args);
        };
      }
    }

    const origPlayInstr = typeof acm.playInstructionsAsync === "function"
      ? acm.playInstructionsAsync.bind(acm)
      : null;
    if (origPlayInstr) {
      acm.playInstructionsAsync = (...args: unknown[]) => {
        state.instructionsActiveCount += 1;
        state.eventsCount += 1;
        const result = origPlayInstr(...args);
        if (result && typeof result.finally === "function") {
          return result.finally(() => {
            state.instructionsActiveCount = Math.max(0, state.instructionsActiveCount - 1);
          });
        }
        state.instructionsActiveCount = Math.max(0, state.instructionsActiveCount - 1);
        return result;
      };
    }
  }

  const musicNs = pxsim.music;
  if (musicNs && typeof musicNs.__playSoundExpression === "function" && !musicNs[WRAPPED_KEY]) {
    musicNs[WRAPPED_KEY] = true;
    const origPlaySoundExpr = musicNs.__playSoundExpression.bind(musicNs);
    musicNs.__playSoundExpression = (...args: unknown[]) => {
      state.soundExpEvents += 1;
      state.eventsCount += 1;
      return origPlaySoundExpr(...args);
    };
  }
}

export function createSoundApi(
  getSimWin: () => Window,
  getBoard: () => any,
  wait: WaitHelper,
): SoundApi {
  const isPlayingNow = (): boolean => {
    const simWin = getSimWin();
    attachAudioSpies(simWin);
    const state = getOrCreateSpyState(simWin);
    const pxsim = (simWin as unknown as { pxsim?: any }).pxsim;

    const soundExpActive = Boolean(pxsim?.codal?.music?.isSoundExpPlaying?.());
    const recActive = Boolean(pxsim?.record?.audioIsPlaying?.());

    return (
      state.toneActive ||
      state.instructionsActiveCount > 0 ||
      soundExpActive ||
      recActive
    );
  };

  const getFrequencyNow = (): number => {
    const simWin = getSimWin();
    attachAudioSpies(simWin);
    const state = getOrCreateSpyState(simWin);
    return isPlayingNow() ? state.currentFreq : 0;
  };

  const getEventsCount = (): number => {
    const simWin = getSimWin();
    return getOrCreateSpyState(simWin).eventsCount;
  };

  return {
    isPlaying(): boolean {
      return isPlayingNow();
    },

    frequency(): number {
      return getFrequencyNow();
    },

    isSpeakerEnabled(): boolean {
      const board = getBoard();
      if (board && "speakerEnabled" in board) {
        return Boolean(board.speakerEnabled);
      }
      return true;
    },

    async sampleDuring(
      durationMs: number,
      options: SoundPollOptions = {},
    ): Promise<SoundSampleStats> {
      const intervalMs = Math.max(10, options.intervalMs ?? 100);
      const totalDuration = Math.max(0, durationMs);
      const startEvents = getEventsCount();

      let totalSamples = 0;
      let playingSamples = 0;
      const frequencies: number[] = [];

      const deadline = Date.now() + totalDuration;
      while (true) {
        const playing = isPlayingNow();
        const freq = getFrequencyNow();
        totalSamples += 1;
        if (playing) playingSamples += 1;
        frequencies.push(freq);

        const remaining = deadline - Date.now();
        if (remaining <= 0) break;
        await wait(Math.min(intervalMs, remaining));
      }

      const endEvents = getEventsCount();
      const eventsCount = Math.max(0, endEvents - startEvents);

      return {
        anyPlaying: playingSamples > 0 || eventsCount > 0,
        allPlaying: totalSamples > 0 && playingSamples === totalSamples,
        playingSamples,
        totalSamples,
        frequencies,
        eventsCount,
      };
    },

    async playedDuring(
      durationMs: number,
      options: SoundPollOptions = {},
    ): Promise<boolean> {
      const stats = await this.sampleDuring(durationMs, options);
      return stats.anyPlaying;
    },
  };
}
