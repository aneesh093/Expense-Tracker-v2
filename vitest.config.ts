import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Tests run against an in-memory database and never contact the sync service
export default defineConfig({
    plugins: [react()],
    test: {
        env: { VITE_DEXIE_CLOUD_URL: '' },
        setupFiles: ['./src/test/setup.ts'],
    },
});
