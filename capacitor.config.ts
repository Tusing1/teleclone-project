import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.studygram.app',
  appName: 'StudyGram',
  webDir: 'dist-native',
  loggingBehavior: 'none',
  android: { webContentsDebuggingEnabled: false },
  backgroundColor: '#171322',
};

export default config;
