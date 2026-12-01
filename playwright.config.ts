import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/browser",
  fullyParallel: false,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:8070", channel: process.platform==="win32"?"msedge":"chromium", launchOptions: {
    args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--enable-unsafe-swiftshader"] }, trace: "off" },
  reporter: "list",
});
