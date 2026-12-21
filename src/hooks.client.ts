// Runs once in the browser, before the app mounts.
// In dev, give the sandbox a fake Home Assistant to talk to.
// A dynamic import under `import.meta.env.DEV` keeps the whole mock
// out of a production build.
if (import.meta.env.DEV) {
  import("#lib/ha.mock.js").then((m) => m.installMockHass());
}
