// Packages for npm, in everyday words: what the commands are for that they have npm run, and when their code runs.
export { computerWords } from './computer.js';

/** Programs in install scripts, to finish "…, which …". */
const TOOLS: [RegExp, string][] = [
  [/^npx$/u, 'gets a package from npm and runs it, if it isn’t there yet'],
  [/^(?:npm|pnpm|yarn|bun) install$/u, 'gets more packages and installs them'],
  [/^node-gyp$/u, 'builds its compiled part on this computer, if there’s a compiler for C++, and runs what binding.gyp tells it to'],
  [/^node-gyp-build(?:-optional-packages)?$/u, 'looks for a ready-made compiled part among its files, and builds one if there’s none'],
  [/^(?:prebuild-install|node-pre-gyp|cmake-js|install-from-cache|pkg-fetch)$/u, 'gets its compiled part ready-made from a server, or builds it'],
  [/^(?:napi-postinstall|napi)$/u, 'gets the compiled part that fits this computer'],
  [/^(?:husky|lefthook|simple-git-hooks|pre-commit|yorkie)$/u, 'has Git run scripts of the project, for example before each commit'],
  [/^patch-package$/u, 'changes files of other packages that are installed'],
  [/^(?:opencollective|opencollective-postinstall|thanks|donate)$/u, 'prints a request for donations'],
  [/^(?:only-allow|npm-force-resolutions|check-node-version|check-engine)$/u, 'stops when it’s installed with something it doesn’t want'],
  [/^(?:playwright|playwright-core|puppeteer|cypress|electron|chromedriver|geckodriver)$/u, 'downloads the browser that it works with'],
  [/^(?:curl|wget)$/u, 'downloads something'],
  [/^(?:tsc|babel|rollup|webpack|esbuild|vite|gulp|grunt|make|cmake|cargo|go|gradle)$/u, 'builds something'],
];
export const toolFor = (program: string): string | null => TOOLS.find(([is]) => is.test(program))?.[1] ?? null;

const WHEN: Record<string, string> = { preinstall: 'before it’s installed', install: 'while it’s installed', postinstall: 'right after it’s installed' };
/** When npm runs it, to finish "npm runs … ". */
export const stepWords = (when: string): string => (Object.hasOwn(WHEN, when) ? WHEN[when]! : 'when it’s installed');
export const isInstall = (event: string): boolean => Object.hasOwn(WHEN, event);
