import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.dhoopdry.app",
  appName: "DhoopDry",
  webDir: "dist",
  loggingBehavior: "none",
  server: { androidScheme: "https", cleartext: false },
  plugins: { SystemBars: { insetsHandling: "native" } },
};

export default config;
