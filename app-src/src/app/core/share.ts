import { OptionValues } from './options';

/**
 * What a link opens, from the part after `#`:
 *
 *   #code=eJxLz0nNTSxJTVEoSaxIzcnPS1coSc0rLs3RKUotLs1JzcsHAJ3UCKM
 *       a problem and its options, compressed into the link: it never expires
 *   #example=smtlib/sets.smt2                 an example of cvc5
 *   #examples/smt-lib/sequences              the same, in links of the previous app
 *   #temp_1b2c3d4e-...                        a problem the previous app saved on the server
 */
export type Route =
  | { kind: 'shared'; data: string }
  | { kind: 'example'; path: string }
  | { kind: 'job'; id: string }
  | { kind: 'none' };

export interface Shared {
  code: string;
  options?: OptionValues;
  name?: string;
}

export function route(hash: string): Route {
  let value = hash.replace(/^#/, '');
  try {
    value = decodeURIComponent(value);
  } catch {
    // keep it as it is
  }
  if (value.startsWith('code=')) {
    return { kind: 'shared', data: value.slice(5) };
  }
  if (value.startsWith('example=')) {
    return { kind: 'example', path: value.slice(8) };
  }
  // The previous app: examples/smt-lib/<name> and examples/sygus2/<name>.
  const legacy = /^examples\/(smt-lib|sygus2)\/([\w.-]+)$/.exec(value);
  if (legacy) {
    return {
      kind: 'example',
      path: `smtlib/${legacy[2]}.${legacy[1] === 'sygus2' ? 'sy' : 'smt2'}`,
    };
  }
  if (/^[A-Za-z0-9_-]{1,100}$/.test(value)) {
    return { kind: 'job', id: value };
  }
  return { kind: 'none' };
}

export async function encode(shared: Shared): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(shared));
  const compressed = await transform(bytes, new CompressionStream('deflate-raw'));
  return toBase64Url(compressed);
}

export async function decode(data: string): Promise<Shared> {
  const bytes = await transform(fromBase64Url(data), new DecompressionStream('deflate-raw'));
  const shared = JSON.parse(new TextDecoder().decode(bytes)) as Shared;
  if (typeof shared?.code !== 'string') {
    throw new Error('The link does not contain a problem.');
  }
  // Only plain option values: { name: 'value' }.
  const options = Object.entries(shared.options ?? {}).filter(
    ([name, value]) => /^[a-z0-9-]+$/.test(name) && typeof value === 'string',
  );
  return { code: shared.code, options: Object.fromEntries(options), name: shared.name };
}

async function transform(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const output = new Response(bytes as BodyInit).body!.pipeThrough(stream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
