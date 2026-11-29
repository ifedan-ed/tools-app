// The app's browser build at phone size, with the server's answers stubbed
// in each test: `npm run e2e` (exports the build, then runs these).
// Chromium for Playwright 1.63 once: `npx playwright install chromium`.
const { defineConfig, devices } = require('@playwright/test');

const PORT = Number(process.env.PORT || 8197);

module.exports = defineConfig({
  testDir: __dirname,
  outputDir: __dirname + '/results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: __dirname + '/report', open: 'never' }]],
  webServer: { command: 'node ' + __dirname + '/serve.js', url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: true, env: { PORT: String(PORT) } },
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    ...devices['Pixel 5'],
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{
    name: 'phone',
    use: {
      browserName: 'chromium',
      // A microphone for dictation tests: Chromium's fake device, allowed.
      launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
      permissions: ['microphone'],
    },
  }],
});
