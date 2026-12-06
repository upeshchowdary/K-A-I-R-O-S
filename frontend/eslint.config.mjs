import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  ...next,
  ...ts,
  { ignores: [".next/**", "node_modules/**", "playwright-report/**", "test-results/**", "next-env.d.ts", "public/vendor/**", "design/**"] },
  {
    rules: {
      // Frontend-only contract: no network calls from app code.
      "no-restricted-globals": ["error", { name: "fetch", message: "Frontend-only demo: use DemoRepository, never fetch." }],
      "no-restricted-syntax": ["error", { selector: "CallExpression[callee.property.name='fetch']", message: "No network calls (frontend-only demo)." }],
    },
  },
];
export default config;
