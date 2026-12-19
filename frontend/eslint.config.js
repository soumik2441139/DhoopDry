import ts from "typescript-eslint";
export default [
  { ignores: ["dist/**", "src/types/api.generated.ts"] },
  ...ts.configs.recommended,
];
