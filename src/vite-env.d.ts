/// <reference types="vite/client" />

declare global {
  interface Window {
    __THREE_GAME_TEST_HOOKS__?: {
      seed: (value: number) => void;
      setState: (name: string) => unknown;
      setPausedForScreenshot: (paused: boolean) => void;
      setReducedMotion: (enabled: boolean) => void;
      hideDebugUi: (hidden: boolean) => void;
    };
    __THREE_GAME_DIAGNOSTICS__?: Record<string, unknown>;
  }
}

export {};
