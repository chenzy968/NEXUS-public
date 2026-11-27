import type { CapacitorConfig } from "@capacitor/cli";
const config: CapacitorConfig = {
  appId: "com.nexus.mobile",
  appName: "NEXUS",
  webDir: "dist",
  server: { androidScheme: "https" },
  android: { allowMixedContent: false },
  plugins: { CapacitorHttp: { enabled: true } },
};
export default config;
