import { defineConfig } from 'vitest/config'

// Tests run in plain Node; Dexie suites import fake-indexeddb, and the few that mount a
// screen opt into jsdom with a `@vitest-environment` comment.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
})
