import type * as Monaco from 'monaco-editor/editor';

import { OptionInfo } from '../core/api';
import { declarations } from '../core/sexpr';
import { COMMANDS, KEYWORDS, LOGICS, SNIPPETS, SORTS, THEORY_SYMBOLS } from './smtlib-docs';

/** SMT-LIB 2.6 and SyGuS 2.1, and the proofs of cvc5 (CPC, Alethe), which are s-expressions too. */
export const SMTLIB = 'smtlib';
export const DOT = 'dot';

/** What completion knows besides the text: the options of cvc5, once loaded. */
export const languageContext: { options: Record<string, OptionInfo> | null } = { options: null };

const escape = (words: string[]) => words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

function smtlibTokens(): Monaco.languages.IMonarchLanguage {
  return {
    defaultToken: '',
    tokenPostfix: '.smt2',
    commands: Object.keys(COMMANDS),
    sorts: SORTS,
    keywords: ['let', 'forall', 'exists', 'match', 'par', 'lambda', 'as', '_', '!', ...KEYWORDS],
    constants: ['true', 'false'],
    tokenizer: {
      root: [
        [/;.*$/, 'comment'],
        [/"/, 'string', '@string'],
        [/\|[^|]*\|/, 'variable'],
        [/[()]/, '@brackets'],
        [/:[\w\-.+*/<>=!?@$%^&~]+/, 'attribute.name'],
        [/#b[01]+|#x[0-9a-fA-F]+|#f\d+m\d+|\d+\.\d+|\d+/, 'number'],
        [
          new RegExp(
            `(?:${escape(THEORY_SYMBOLS.filter((s) => /\W/.test(s))).join('|')})(?=[\\s()]|$)`,
          ),
          'operator',
        ],
        [
          /[a-zA-Z~!@$%^&*_\-+=<>.?/][\w~!@$%^&*\-+=<>.?/']*/,
          {
            cases: {
              '@commands': 'keyword',
              '@keywords': 'keyword.control',
              '@constants': 'constant',
              '@sorts': 'type',
              '@default': 'identifier',
            },
          },
        ],
      ],
      string: [
        [/""/, 'string.escape'],
        [/"/, 'string', '@pop'],
        [/[^"]+/, 'string'],
      ],
    },
  };
}

function dotTokens(): Monaco.languages.IMonarchLanguage {
  return {
    defaultToken: '',
    keywords: ['digraph', 'graph', 'subgraph', 'node', 'edge', 'strict'],
    tokenizer: {
      root: [
        [/\/\/.*$/, 'comment'],
        [/\/\*/, 'comment', '@comment'],
        [/"/, 'string', '@string'],
        [/->|--/, 'operator'],
        [/[{}[\];,=]/, 'delimiter'],
        [/[a-zA-Z_]\w*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }],
        [/-?\d+(\.\d+)?/, 'number'],
      ],
      comment: [
        [/\*\//, 'comment', '@pop'],
        [/./, 'comment'],
      ],
      string: [
        [/\\./, 'string.escape'],
        [/"/, 'string', '@pop'],
        [/[^"\\]+/, 'string'],
      ],
    },
  };
}

export function registerLanguages(monaco: typeof Monaco): void {
  const { languages } = monaco;
  languages.register({
    id: SMTLIB,
    extensions: ['.smt2', '.sy', '.smt', '.cpc', '.alethe'],
    aliases: ['SMT-LIB', 'SyGuS'],
  });
  languages.setMonarchTokensProvider(SMTLIB, smtlibTokens());
  languages.setLanguageConfiguration(SMTLIB, {
    comments: { lineComment: ';' },
    brackets: [['(', ')']],
    autoClosingPairs: [
      { open: '(', close: ')' },
      { open: '"', close: '"', notIn: ['string', 'comment'] },
      { open: '|', close: '|', notIn: ['string', 'comment'] },
    ],
    surroundingPairs: [
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: '|', close: '|' },
    ],
    wordPattern: /[^\s()";|]+/,
  });
  languages.register({ id: DOT, extensions: ['.dot'], aliases: ['Graphviz'] });
  languages.setMonarchTokensProvider(DOT, dotTokens());
  languages.setLanguageConfiguration(DOT, {
    comments: { lineComment: '//', blockComment: ['/*', '*/'] },
    brackets: [
      ['{', '}'],
      ['[', ']'],
    ],
  });

  languages.registerCompletionItemProvider(SMTLIB, {
    triggerCharacters: ['(', ':'],
    provideCompletionItems: (model, position) => complete(monaco, model, position),
  });
  languages.registerHoverProvider(SMTLIB, {
    provideHover: (model, position) => {
      const word = model.getWordAtPosition(position);
      const doc = word && COMMANDS[word.word];
      if (!word || !doc) {
        return null;
      }
      return {
        range: new monaco.Range(
          position.lineNumber,
          word.startColumn,
          position.lineNumber,
          word.endColumn,
        ),
        contents: [{ value: '```smtlib\n' + doc[0] + '\n```' }, { value: doc[1] }],
      };
    },
  });
}

function complete(
  monaco: typeof Monaco,
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
): Monaco.languages.CompletionList {
  const { CompletionItemKind: Kind, CompletionItemInsertTextRule: Rule } = monaco.languages;
  const before = model.getValueInRange(
    new monaco.Range(position.lineNumber, 1, position.lineNumber, position.column),
  );
  const word = model.getWordUntilPosition(position);
  const range = new monaco.Range(
    position.lineNumber,
    word.startColumn,
    position.lineNumber,
    word.endColumn,
  );
  const items: Monaco.languages.CompletionItem[] = [];

  // (set-logic |
  if (/\(\s*set-logic\s+[\w]*$/.test(before)) {
    return {
      suggestions: LOGICS.map((logic) => ({
        label: logic,
        kind: Kind.EnumMember,
        insertText: logic,
        range,
      })),
    };
  }
  // (set-option :|
  const option = /\(\s*set-option\s+:([\w-]*)$/.exec(before);
  if (option) {
    const start = position.column - option[1].length;
    const optionRange = new monaco.Range(
      position.lineNumber,
      start,
      position.lineNumber,
      position.column,
    );
    return {
      suggestions: Object.entries(languageContext.options ?? {}).map(([name, info]) => ({
        label: name,
        kind: Kind.Property,
        detail: info.type === 'mode' ? (info.allowedValues ?? []).join(' | ') : info.type,
        documentation: info.description,
        insertText: name,
        range: optionRange,
      })),
    };
  }
  // A command right after an opening parenthesis at the start of a line.
  if (/^\s*\([\w-]*$/.test(before)) {
    for (const [name, [example, doc]] of Object.entries(COMMANDS)) {
      items.push({
        label: name,
        kind: Kind.Keyword,
        detail: example,
        documentation: doc,
        insertText: SNIPPETS[name] ?? name,
        insertTextRules: SNIPPETS[name] ? Rule.InsertAsSnippet : undefined,
        range,
        sortText: '0' + name,
      });
    }
  }
  const seen = new Set<string>();
  for (const declaration of declarations(model.getValue())) {
    if (!seen.has(declaration.name)) {
      seen.add(declaration.name);
      items.push({
        label: declaration.name,
        kind:
          declaration.kind === 'datatype' || declaration.kind.endsWith('sort')
            ? Kind.Class
            : Kind.Variable,
        detail: `${declaration.kind}, line ${declaration.line}`,
        insertText: declaration.name,
        range,
        sortText: '1' + declaration.name,
      });
    }
  }
  for (const symbol of THEORY_SYMBOLS) {
    items.push({
      label: symbol,
      kind: Kind.Function,
      insertText: symbol,
      range,
      sortText: '2' + symbol,
    });
  }
  for (const sort of SORTS) {
    items.push({
      label: sort,
      kind: Kind.TypeParameter,
      insertText: sort,
      range,
      sortText: '3' + sort,
    });
  }
  return { suggestions: items };
}
