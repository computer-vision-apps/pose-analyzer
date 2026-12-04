import type { Page } from "@playwright/test";

export type Landmarks = "none" | "standing";

/**
 * Replace the pose worker with scripted landmarks so file journeys are deterministic and need no model.
 * "none" returns no joints (the whole clip is untracked). "standing" returns an upright chain (tracked, no squats).
 * `latencyMs` delays each reply so a test can cancel while analysis is in progress.
 */
export async function scriptWorker(page: Page, landmarks: Landmarks, latencyMs = 0) {
  await page.addInitScript(({ landmarks, latencyMs }) => {
    const upright = {
      shoulder: { x: 0.5, y: 0.2, confidence: 0.95 }, hip: { x: 0.5, y: 0.5, confidence: 0.95 },
      knee: { x: 0.5, y: 0.7, confidence: 0.95 }, ankle: { x: 0.5, y: 0.9, confidence: 0.95 },
    };
    class ScriptedWorker {
      onmessage: ((event: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      private stopped = false;
      postMessage(data: { root?: string; ms?: number }) {
        setTimeout(() => {
          if (this.stopped) return;
          if ("root" in data) { this.onmessage?.({ data: { ready: true } }); return; }
          const joints = landmarks === "standing" ? upright : {};
          this.onmessage?.({ data: { sides: [{ ms: data.ms, joints }, { ms: data.ms, joints: {} }], inferenceMs: 1 } });
        }, latencyMs);
      }
      terminate() { this.stopped = true; }
      addEventListener() {}
      removeEventListener() {}
    }
    (window as unknown as { Worker: unknown }).Worker = ScriptedWorker;
  }, { landmarks, latencyMs });
}
