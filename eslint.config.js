import parser from "@typescript-eslint/parser";
export default [{ files: ["web/**/*.{ts,tsx}", "tests/**/*.ts"], languageOptions: { parser },
  rules: { "no-debugger": "error", "no-constant-condition": "error", "no-duplicate-case": "error",
    "no-dupe-else-if": "error", "no-fallthrough": "error", "no-unreachable": "error" } }];
