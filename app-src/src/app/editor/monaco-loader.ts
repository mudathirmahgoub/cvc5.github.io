import type * as Monaco from 'monaco-editor/editor';

let loading: Promise<typeof Monaco> | null = null;

/** The themes of the editor, from the colors of the app. */
export const LIGHT_THEME = 'cvc5-light';
export const DARK_THEME = 'cvc5-dark';

/**
 * Loads the Monaco editor, once. It is large, so it comes in its own chunk
 * after the page is up.
 */
export function loadMonaco(): Promise<typeof Monaco> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load(): Promise<typeof Monaco> {
  (globalThis as { MonacoEnvironment?: Monaco.Environment }).MonacoEnvironment = {
    getWorker: () => new Worker(new URL('./monaco.worker', import.meta.url), { type: 'module' }),
  };
  const [monaco, smtlib] = await Promise.all([
    import('monaco-editor/editor'),
    import('./smtlib-language'),
    import('monaco-editor/features/register.all'),
    // The languages of the API examples.
    import('monaco-editor/languages/definitions/cpp/register'),
    import('monaco-editor/languages/definitions/java/register'),
    import('monaco-editor/languages/definitions/python/register'),
    loadStylesheet('monaco.css'),
  ]);
  smtlib.registerLanguages(monaco);
  defineThemes(monaco);
  return monaco;
}

/** Colors of the cvc5 logo: blue for commands, orange for the theories. */
function defineThemes(monaco: typeof Monaco): void {
  monaco.editor.defineTheme(LIGHT_THEME, {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: '2c7a96', fontStyle: 'bold' },
      { token: 'keyword.control', foreground: '8250df' },
      { token: 'operator', foreground: 'b35900' },
      { token: 'type', foreground: '0b7d6e' },
      { token: 'constant', foreground: '0550ae' },
      { token: 'attribute.name', foreground: '953800' },
      { token: 'number', foreground: '0550ae' },
      { token: 'string', foreground: '0a3069' },
      { token: 'comment', foreground: '6e7781', fontStyle: 'italic' },
      { token: 'variable', foreground: '116329' },
    ],
    colors: {
      'editor.background': '#ffffff',
      'editorLineNumber.foreground': '#a0a7b1',
      'editorLineNumber.activeForeground': '#4a5260',
      'editor.lineHighlightBackground': '#f5f8fb',
    },
  });
  monaco.editor.defineTheme(DARK_THEME, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: '6ec1dd', fontStyle: 'bold' },
      { token: 'keyword.control', foreground: 'd2a8ff' },
      { token: 'operator', foreground: 'f5a95b' },
      { token: 'type', foreground: '5fd4bf' },
      { token: 'constant', foreground: '79c0ff' },
      { token: 'attribute.name', foreground: 'ffa657' },
      { token: 'number', foreground: '79c0ff' },
      { token: 'string', foreground: 'a5d6ff' },
      { token: 'comment', foreground: '8b949e', fontStyle: 'italic' },
      { token: 'variable', foreground: '7ee787' },
    ],
    colors: {
      'editor.background': '#1b1d21',
      'editorLineNumber.foreground': '#5c6370',
      'editorLineNumber.activeForeground': '#c3c9d3',
      'editor.lineHighlightBackground': '#23262c',
    },
  });
}

/** `monaco.css` is built from Monaco's stylesheet (see `styles` in angular.json). */
function loadStylesheet(href: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => reject(new Error(`Could not load ${href}`));
    document.head.appendChild(link);
  });
}
