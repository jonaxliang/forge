// Compatibility entry point for pnpm bootstrap:*.
process.argv.splice(2, 0, "bootstrap");
await import("./manage.mjs");
