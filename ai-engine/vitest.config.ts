import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: './tests/global-setup.ts',
    setupFiles: ['./tests/setup.ts'],
    // A single fork shares one MongoDB memory server and one mongoose
    // connection across test files; isolation comes from per-test company ids.
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    testTimeout: 90_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      AI_ENGINE_SECRET: 'test-service-secret',
      DATA_DIR: './.data-test',
      // Tests always run the deterministic fallbacks so they never depend on
      // network/LLM availability. Override with TEST_ALLOW_LLM=true to also
      // exercise the Groq path when a key is configured.
      GROQ_API_KEY: process.env.TEST_ALLOW_LLM === 'true' ? process.env.GROQ_API_KEY ?? '' : '',
      LOG_LEVEL: 'warn',
    },
  },
});
