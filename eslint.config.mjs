import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...next,
  ...nextTs,
  // public/ocr (Tesseract) and public/pdfjs (PDF.js) hold those engines as published (minified): vendored, not ours to lint.
  globalIgnores([".next/**", "node_modules/**", "next-env.d.ts", "public/ocr/**", "public/pdfjs/**"]),
]);
