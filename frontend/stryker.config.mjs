/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  testRunner: 'vitest',
  checkers: [],
  // TypeScript 7.0+ native compiler omits JS API ts.parseConfigFileTextToJson;
  // type safety is enforced separately by `bun run typecheck` (`tsc --noEmit`).
  tsconfigFile: '',
  coverageAnalysis: 'perTest',
  incremental: true,
  incrementalFile: 'reports/stryker-incremental.json',
  reporters: ['clear-text', 'progress'],
  vitest: {
    configFile: 'vitest.config.ts',
    related: true,
  },
  mutate: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.test.{ts,tsx}',
    '!src/main.tsx',
    '!src/testSetup.ts',
    '!src/features/*/copy.ts',
    '!src/features/homepage/storyData.ts',
  ],
  thresholds: {
    high: 90,
    low: 80,
    break: 90,
  },
}

export default config
