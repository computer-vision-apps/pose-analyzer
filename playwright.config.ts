import { defineConfig } from "@playwright/test";

export default defineConfig({
  webServer: process.env.POSE_STATIC ? {
    command:"npm run preview",url:"http://127.0.0.1:5180/",reuseExistingServer:!process.env.CI
  }:undefined,
  testDir: "tests/browser",
  fullyParallel: false,
  workers: 1,
  use: { baseURL: process.env.POSE_STATIC?"http://127.0.0.1:5180":"http://127.0.0.1:8070", channel: process.env.POSE_BROWSER ?? (process.platform==="win32"?"msedge":"chromium"), launchOptions: {
    args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--enable-unsafe-swiftshader"] }, trace: "off" },
  reporter: "list",
});
