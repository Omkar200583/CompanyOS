import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: './tests/global-setup.ts',
    setupFiles: ['./tests/setup.ts'],
    // A single fork shares one MongoDB memory server and one mongoose
    // connection across test files; per-file module registries keep the
    // app instances (and rate limiters) isolated.
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    testTimeout: 90_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: 'test-backend-jwt-secret',
      AI_ENGINE_SECRET: 'test-service-secret',
      DATA_DIR: './.data-test',
      LOG_LEVEL: 'warn',
    },
  },
});
