import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

export function loadEngine(names, globals = {}) {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (scripts.length !== 1) throw Error('Expected one inline runtime script in index.html');
  const script = scripts[0][1];
  const domStart = script.search(/^const \$\s*=\s*id\s*=>\s*document\.getElementById\(id\);/m);
  if (domStart < 0) throw Error('Runtime entry point changed: update the test loader');
  const source = script.slice(0, domStart);
  return runInNewContext(source + '\n({' + names.join(',') + '})', {
    structuredClone, crypto: globalThis.crypto, ...globals,
  });
}
