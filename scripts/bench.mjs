import { runnerImport } from 'vite';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const { module } = await runnerImport(`${root}src/bench/cli.ts`, { root, logLevel: 'error' });
const { text, json, jsonPath, exitCode } = module.main(process.argv.slice(2));
console.log(text);
if (json !== null && jsonPath !== null) writeFileSync(jsonPath, json);
process.exit(exitCode);
