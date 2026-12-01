import { expect, test } from "vitest";
import { copy } from "../../web/content";

test("time and angle labels preserve their units", () => {
  expect(copy("degree", { angle: 92.5 })).toBe("92.5°");
  expect(copy("time", { time: 1.5 })).toBe("1.5 s");
});
