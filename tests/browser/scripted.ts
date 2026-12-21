import type { Page } from "@playwright/test";

export type Landmarks = "none" | "standing" | readonly number[];

/** Counters the scripted worker exposes so a test can observe progress and clean-up. */
export type ScriptedState = { submitted: number; frames: number; terminated: number; latencyMs: number;
  /** Set during a test to choose the landmarks for the following frames. */
  pose?: "standing" | "squat" | "none" };

/**
 * Replace the pose worker with scripted landmarks so file journeys are deterministic and need no model.
 * "none" returns no joints (the whole clip is untracked). "standing" returns an upright chain (tracked, no squats).
 * `window.scripted.latencyMs` delays each reply and can change during a test, for example to cancel mid-analysis
 * and then let a retry finish quickly.
 */
export async function scriptWorker(page: Page, landmarks: Landmarks, latencyMs = 0) {
  await page.addInitScript(({ landmarks, latencyMs }) => {
    const upright = {
      shoulder: { x: 0.5, y: 0.2, confidence: 0.95 }, hip: { x: 0.5, y: 0.5, confidence: 0.95 },
      knee: { x: 0.5, y: 0.7, confidence: 0.95 }, ankle: { x: 0.5, y: 0.9, confidence: 0.95 },
    };
    // Knee about 72 degrees and hip about 51 degrees at a 4:3 aspect: below the squat bottom thresholds.
    const squatting = {
      shoulder: { x: 0.55, y: 0.4, confidence: 0.95 }, hip: { x: 0.4, y: 0.65, confidence: 0.95 },
      knee: { x: 0.6, y: 0.65, confidence: 0.95 }, ankle: { x: 0.55, y: 0.85, confidence: 0.95 },
    };
    const state: ScriptedState = { submitted: 0, frames: 0, terminated: 0, latencyMs };
    (window as unknown as { scripted: ScriptedState }).scripted = state;
    class ScriptedWorker {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      private stopped = false;
      postMessage(data: { root?: string; ms?: number }) {
        if ("ms" in data) state.submitted++;
        setTimeout(() => {
          if (this.stopped) return;
          if ("root" in data) { this.onmessage?.({ data: { ready: true } }); return; }
          state.frames++;
          const scripted = landmarks === "standing" || (Array.isArray(landmarks) && landmarks.includes(state.frames))
            ? upright : {};
          const joints = state.pose ? { standing: upright, squat: squatting, none: {} }[state.pose] : scripted;
          this.onmessage?.({ data: { sides: [{ ms: data.ms, joints }, { ms: data.ms, joints: {} }], inferenceMs: 1 } });
        }, state.latencyMs);
      }
      terminate() { this.stopped = true; state.terminated++; }
      addEventListener() {}
      removeEventListener() {}
    }
    (window as unknown as { Worker: unknown }).Worker = ScriptedWorker;
  }, { landmarks, latencyMs });
}

/**
 * A clocked canvas stands in for a camera. With `denyFirst`, the first request fails with a permission error.
 * Setting `window.camera.paused` stops drawing without ending the stream, as a frozen camera does.
 */
export async function fakeCamera(page: Page, denyFirst = false) {
  await page.addInitScript(denyFirst => {
    let calls = 0;
    const camera = { paused: false };
    (window as unknown as { camera: typeof camera }).camera = camera;
    navigator.mediaDevices.getUserMedia = async () => {
      if (denyFirst && ++calls === 1) throw new DOMException("", "NotAllowedError");
      const canvas = document.createElement("canvas");
      canvas.width = 320; canvas.height = 240;
      const context = canvas.getContext("2d")!;
      const stream = canvas.captureStream(20);
      const timer = setInterval(() => {
        if (stream.getTracks()[0].readyState === "ended") clearInterval(timer);
        if (camera.paused) return;
        context.fillStyle = Math.floor(performance.now() / 100) % 2 ? "#333" : "#888";
        context.fillRect(0, 0, 320, 240);
      }, 50);
      return stream;
    };
  }, denyFirst);
}
