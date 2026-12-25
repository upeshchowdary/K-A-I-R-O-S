import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  { ignores: [".next/**", "node_modules/**", "playwright-report/**", "test-results/**", "next-env.d.ts", "public/vendor/**", "design/**"] },
  {
    rules: {
      // Frontend-only contract: no network calls outside the sanctioned backend bridge.
      "no-restricted-globals": ["error", { name: "fetch", message: "Frontend-only demo: use DemoRepository or lib/api/client.ts, never fetch directly." }],
      "no-restricted-syntax": ["error", { selector: "CallExpression[callee.property.name='fetch']", message: "No network calls outside lib/api/client.ts." }],
    },
  },
  {
    // grain/lib/frames.worker.ts loads same-origin picture frames only
    files: ["grain/lib/frames.worker.ts", "lib/api/client.ts", "app/api/**", "public/voice/**", "lib/assistant/server/**", "lib/maps/server/**", "lib/market-report-remote.ts", "scripts/price-snapshot.mjs", "scripts/refresh-satellite.mjs", "scripts/grow-climate.mjs"],
    rules: {
      "no-restricted-globals": "off",
      "no-restricted-syntax": "off",
    },
  },
];
export default config;
