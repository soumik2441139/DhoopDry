import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.dhoopdry.app",
  appName: "DhoopDry",
  webDir: "dist",
  server: { androidScheme: "https", cleartext: false },
  plugins: { SystemBars: { insetsHandling: "native" } },
};

export default config;
