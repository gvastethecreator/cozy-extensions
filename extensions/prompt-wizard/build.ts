import { compile } from 'tailwindcss';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type { BunPlugin } from 'bun';

// Build only the utilities used by this view. Studio provides the reset and workbench tokens.
export function wizardStyles(): BunPlugin {
  return {
    name: 'prompt-wizard-styles',
    setup(build) {
      build.onLoad({ filter: /theme\.css$/ }, async ({ path }) => {
        const ui = join(import.meta.dir, 'ui');
        const theme = await Bun.file(
          fileURLToPath(import.meta.resolve('tailwindcss/theme.css')),
        ).text();
        const compiler = await compile(
          theme.replace('@theme default', '@theme reference') +
            '\n' +
            (await Bun.file(path).text()) +
            '\n@tailwind utilities;',
        );
        const candidates = new Set<string>();
        for (const file of new Bun.Glob('**/*.{ts,tsx}').scanSync({ cwd: ui })) {
          const text = await Bun.file(join(ui, file)).text();
          for (const token of text.match(/[^\s"'`{}<>]+/g) ?? []) candidates.add(token);
        }
        const css = compiler.build([...candidates]);
        return {
          contents: '@layer utilities { @scope (.prompt-wizard) { ' + css + ' } }',
          loader: 'text',
        };
      });
    },
  };
}
