import { Page, expect, test } from '@playwright/test';

/** The page, with its query (e.g. `?api=` for a build) and a hash. */
const at = (hash = '') => {
  const base = new URL(process.env['BASE_URL'] ?? 'http://localhost:4200/');
  return base.pathname + base.search + hash;
};

const editor = (page: Page) => page.locator('app-code-editor.main-editor');
const output = (page: Page) => page.locator('app-output-panel');
const proof = (page: Page) => page.locator('app-proof-panel');

/** Opens the app in the browser engine, its default, or on the web service (`server`). */
async function open(
  page: Page,
  hash = '',
  engine: 'browser' | 'server' = 'browser',
): Promise<void> {
  // Each test starts from nothing: no draft, no options, no engine of an earlier test.
  await page.addInitScript((engine) => {
    if (!sessionStorage.getItem('started')) {
      localStorage.clear();
      if (engine === 'server') {
        localStorage.setItem('cvc5.engine', JSON.stringify('server'));
      }
      sessionStorage.setItem('started', '1');
    }
  }, engine);
  await page.goto(at(hash));
  await expect(editor(page).locator('.view-lines')).toBeVisible();
}

/** Replaces the problem in the editor. */
async function type(page: Page, code: string): Promise<void> {
  await editor(page).locator('.view-lines').click();
  const mac = await page.evaluate(() => /Mac/.test(navigator.userAgent));
  await page.keyboard.press(mac ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Delete');
  await page.keyboard.insertText(code);
}

async function run(page: Page): Promise<void> {
  await page.locator('button.run').click();
  await expect(page.locator('.statusbar .status')).not.toHaveAttribute(
    'data-kind',
    /running|idle/,
    {
      timeout: 60_000,
    },
  );
}

test('runs a problem on the server and shows each answer at its query @phone', async ({ page }) => {
  await open(page, '', 'server');
  await run(page);
  await expect(output(page).locator('.answer .pill')).toHaveText(['sat', 'unsat']);
  await expect(output(page).locator('.card table th').first()).toHaveText('x');
  await expect(editor(page).locator('.cvc5-answer-sat')).toHaveText('sat');
  await expect(editor(page).locator('.cvc5-answer-unsat')).toHaveText('unsat');
  await expect(page.locator('.statusbar .status')).toHaveText(/sat · unsat/);
});

test('underlines an error, and goes to it', async ({ page }) => {
  await open(page);
  await type(page, '(set-logic QF_LIA)\n(declare-const x Int)\n(assert (> x y))\n(check-sat)\n');
  await run(page);
  const error = output(page).locator('.notice-error');
  await expect(error).toContainText("Symbol 'y' not declared");
  await error.getByRole('button', { name: 'Line 3, column 14' }).click();
  await expect(page.locator('.statusbar .position')).toHaveText('Ln 3, Col 14');
  await expect(editor(page).locator('.squiggly-error')).toHaveCount(1);
});

test('opens an example and runs it', async ({ page }) => {
  await open(page);
  await page
    .locator('app-examples-panel')
    .getByRole('button', { name: 'Sets', exact: true })
    .click();
  await expect(page.locator('.editor-tab .file-name')).toHaveText('sets.smt2');
  await expect(editor(page)).toContainText('set-logic QF_UFLIAFS');
  // The problem only: no versions in C++, Python, Java or C.
  await expect(page.locator('.editor-tab')).toHaveCount(1);
  await run(page);
  await expect(output(page).locator('.answer .pill')).toHaveText(['unsat', 'unsat', 'sat']);
});

test('lists the examples of the tutorial first, then those of cvc5', async ({ page }) => {
  await open(page);
  const panel = page.locator('app-examples-panel');
  await expect(panel.locator('h3')).toHaveText([
    'Beginner’s tutorial',
    'cvc5 · SMT-LIB',
    'cvc5 · SyGuS',
  ]);
  const first = panel.locator('li').first();
  await expect(first.getByRole('button')).toHaveText(/Ages of Alice and Bob\s*Overview/);
  await expect(first.getByRole('link', { name: /in the tutorial/ })).toHaveAttribute(
    'href',
    'https://cvc5.github.io/tutorials/beginners/overview.html#example-1',
  );
  await first.getByRole('button').click();
  await expect(page.locator('.editor-tab .file-name')).toHaveText('Example1.smt2');
  await expect(page).toHaveURL(/#example=tutorial\/Example1\.smt2$/);
  await run(page);
  await expect(output(page).locator('.answer .pill')).toHaveText(['sat']);

  await open(page, '#example=tutorial/socrates.smt2');
  await expect(editor(page)).toContainText('(declare-const Socrates S)');
  await expect(panel.locator('.item.current')).toContainText('Socrates is mortal');
});

test('makes proofs on the server and has every checker check them', async ({ page }) => {
  await open(page, '#example=smtlib/combination.smt2', 'server');
  await page.locator('#tab-proof').click();
  const prove = async () => {
    await proof(page).getByRole('button', { name: 'Prove' }).click();
    await expect(proof(page).getByRole('button', { name: 'Prove' })).toBeVisible({
      timeout: 60_000,
    });
  };

  await prove();
  await expect(proof(page).locator('.verdict')).toHaveCount(3);
  for (const checker of ['Ethos', 'Logos', 'Kairos']) {
    await expect(
      proof(page).locator('.verdict', { hasText: checker }).locator('.status'),
    ).toHaveText('Valid');
  }
  await expect(proof(page).locator('.viewer')).toContainText('(declare-sort U 0)');

  await proof(page).getByRole('radio', { name: 'Alethe' }).click();
  await prove();
  await expect(
    proof(page).locator('.verdict', { hasText: 'Carcara' }).locator('.status'),
  ).toHaveText('Valid');

  await proof(page).getByRole('radio', { name: 'DOT' }).click();
  await prove();
  await expect(proof(page).locator('app-dot-graph svg')).toBeVisible();
  await expect(page.locator('#tab-proof .badge')).toHaveCount(0);
});

test('says why a sat problem has no proof', async ({ page }) => {
  await open(page, '#example=smtlib/helloworld.smt2');
  await page.locator('button.prove').click();
  await expect(proof(page).locator('.verdict').first()).toContainText('satisfiable', {
    timeout: 60_000,
  });
});

test('runs cvc5 in the browser, by default, without asking the web service', async ({ page }) => {
  // The path only: the page's own address may name the service, in ?api=.
  const service: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/cvc5services/')) {
      service.push(request.url());
    }
  });
  await open(page, '#example=smtlib/sygus-fun.sy');
  await expect(
    page.locator('.segmented.engine').getByRole('radio', { name: 'Browser' }),
  ).toHaveAttribute('aria-checked', 'true');
  await run(page);
  await expect(output(page).locator('.card h4')).toContainText('Solution');
  await expect(output(page).locator('.card pre')).toContainText('(define-fun max');
  await expect(output(page).locator('.meta')).toContainText('Browser');
  await page.locator('#tab-proof').click();
  // Ethos, Logos and Kairos, for CPC
  await expect(proof(page).locator('.checker')).toHaveCount(3);
  await page.locator('#tab-options').click();
  await expect(page.getByRole('searchbox', { name: 'Search the options' })).toBeVisible();
  expect(service).toEqual([]);
});

test('runs cvc5 from the folder of environment.js, on another site', async ({
  page,
  context,
  baseURL,
}) => {
  const folder = 'https://wasm.example/build/';
  await context.route('**/environment.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.cvc5Environment = { apiUrl: '/cvc5services/', wasmUrl: '${folder}' };`,
    }),
  );
  // The path only: the page's own address may name the service, in ?api=.
  await context.route(
    (url) => url.pathname.includes('/cvc5services/') || url.hostname === 'kind.cs.uiowa.edu',
    (route) => route.abort(),
  );
  // That site has the cvc5.js and cvc5.wasm of the app, and no manifest.json.
  const served: string[] = [];
  await context.route(folder + '**', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    served.push(name);
    const cors = { 'access-control-allow-origin': '*' };
    if (name !== 'cvc5.js' && name !== 'cvc5.wasm') {
      return route.fulfill({ status: 404, headers: cors });
    }
    const response = await route.fetch({ url: new URL('cvc5/' + name, baseURL).href });
    return route.fulfill({ response, headers: { ...response.headers(), ...cors } });
  });
  const fromApp: string[] = [];
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (
      url.origin === new URL(baseURL!).origin &&
      /\/cvc5\/(cvc5\.\w+|manifest\.json)$/.test(url.pathname)
    ) {
      fromApp.push(request.url());
    }
  });
  await open(page);
  await run(page);
  await expect(output(page).locator('.answer .pill')).toHaveText(['sat', 'unsat']);
  expect([...new Set(served)].sort()).toEqual(['cvc5.js', 'cvc5.wasm', 'manifest.json']);
  expect(fromApp).toEqual([]);
  // Without manifest.json, the page asks cvc5 its version.
  await page.getByRole('button', { name: 'About', exact: true }).click();
  const cell = page.locator('app-about-dialog .versions tr').nth(1).locator('td').nth(1);
  await expect(cell).toHaveText('1.4.2');
  await expect(cell).toHaveAttribute('title', 'From ' + folder);
});

test('makes proofs in the browser and checks them there, without the web service', async ({
  page,
}) => {
  // The path only: the page's own address may name the service, in ?api=.
  await page.route(
    (url) => url.pathname.includes('/cvc5services/'),
    (route) => route.abort(),
  );
  await open(page, '', 'server');
  await type(
    page,
    [
      '(set-logic QF_UF)',
      '(declare-sort U 0)',
      '(declare-fun f (U) U)',
      '(declare-const a U)',
      '(declare-const b U)',
      '(assert (= a b))',
      '(assert (not (= (f a) (f b))))',
      '(check-sat)',
    ].join('\n'),
  );
  await page.locator('#tab-proof').click();
  const done = () =>
    expect(proof(page).getByRole('button', { name: 'Prove', exact: true })).toBeVisible({
      timeout: 90_000,
    });

  // On the server first: it is out of reach.
  await proof(page).getByRole('button', { name: 'Prove', exact: true }).click();
  await proof(page).getByRole('button', { name: 'Prove in your browser' }).click();
  await done();
  await expect(proof(page).locator('.summary')).toContainText('in your browser');
  for (const checker of ['Ethos', 'Logos', 'Kairos']) {
    await expect(
      proof(page).locator('.verdict', { hasText: checker }).locator('.status'),
    ).toHaveText('Valid');
  }
  await expect(proof(page).getByRole('link', { name: 'Download the whole proof' })).toHaveAttribute(
    'download',
    'proof.cpc',
  );

  await proof(page).getByRole('radio', { name: 'Alethe' }).click();
  await proof(page).getByRole('button', { name: 'Prove', exact: true }).click();
  await done();
  await expect(
    proof(page).locator('.verdict', { hasText: 'Carcara' }).locator('.status'),
  ).toHaveText('Valid');

  await type(page, '(set-logic QF_UF)\n(declare-const p Bool)\n(assert p)\n(check-sat)');
  await proof(page).getByRole('button', { name: 'Prove', exact: true }).click();
  await done();
  await expect(proof(page).locator('.verdict').first()).toContainText('satisfiable');
});

test('stops cvc5, on the server and in the browser', async ({ page }) => {
  await open(page);
  // 33 as a sum of three cubes: cvc5 does not answer soon.
  await type(
    page,
    '(set-logic QF_NIA)\n(declare-const x Int)\n(declare-const y Int)\n(declare-const z Int)\n' +
      '(assert (= (+ (* x x x) (* y y y) (* z z z)) 33))\n(check-sat)\n',
  );
  for (const engine of ['Server', 'Browser']) {
    await page.locator('.segmented.engine').getByRole('radio', { name: engine }).click();
    await page.locator('button.run').click();
    await expect(output(page).locator('.running')).toBeVisible();
    await page.waitForTimeout(1500);
    await page.locator('button.run').click();
    await expect(output(page)).toContainText('Stopped.');
    await expect(page.locator('.statusbar .status')).toContainText('stopped');
  }
});

test('passes the options to cvc5', async ({ page }) => {
  await open(page);
  await page.locator('#tab-options').click();
  await page.getByRole('searchbox', { name: 'Search the options' }).fill('produce-models');
  // On by default in the app: turned off, (get-model) fails.
  await page.getByRole('switch', { name: 'produce-models', exact: true }).uncheck({ force: true });
  await run(page);
  await expect(output(page).locator('.notice-error')).toContainText('model generation is enabled');
  await expect(page.locator('#tab-options .badge')).toHaveText('1');
});

/** Opens the options and shows the one named. */
async function option(page: Page, name: string): Promise<void> {
  await page.locator('#tab-options').click();
  await page.getByRole('searchbox', { name: 'Search the options' }).fill(name);
  await expect(page.locator('app-options-panel .row .name').first()).toHaveText(name);
}

for (const engine of ['browser', 'server'] as const) {
  test(`gives cvc5 each value picked for an option it takes several times (${engine})`, async ({
    page,
  }) => {
    await open(page, '', engine);
    await type(page, '(set-logic QF_LIA)\n(declare-const x Int)\n(assert (> x 0))\n(check-sat)\n');
    await option(page, 'output');
    const tags = page.getByLabel('output', { exact: true });
    await tags.selectOption('pre-asserts');
    await tags.selectOption('post-asserts');
    const picked = page.getByRole('list', { name: 'Values of output' }).getByRole('listitem');
    await expect(picked).toHaveCount(2);
    // A tag is picked once
    await expect(tags.locator('option[value="pre-asserts"]')).toHaveCount(0);
    await run(page);
    // The assertions as given, then as simplified
    await expect(output(page)).toContainText('(assert (> x 0))');
    await expect(output(page)).toContainText('(assert (>= x 1))');
    await page.locator('#tab-options').click();
    await page.getByRole('button', { name: 'Remove pre-asserts' }).click();
    await expect(picked).toHaveText([/^post-asserts/]);
  });
}

test('offers the logics of cvc5, and refuses one that would stop it', async ({ page }) => {
  await open(page);
  await option(page, 'force-logic');
  const logic = page.getByLabel('force-logic', { exact: true });
  await expect(page.locator('#values-force-logic option[value="QF_BV"]')).toHaveCount(1);
  await logic.fill('QF_FOO');
  await logic.press('Enter');
  await expect(page.locator('app-options-panel').getByRole('alert')).toHaveText(
    'cvc5 has no logic QF_FOO.',
  );
  await expect(page.locator('#tab-options .badge')).toHaveCount(0);
  await logic.fill('QF_LIA');
  await logic.press('Enter');
  await expect(page.locator('app-options-panel').getByRole('alert')).toHaveCount(0);
  await expect(page.locator('#tab-options .badge')).toHaveText('1');
});

test('weighs only what cvc5 has a name for', async ({ page }) => {
  await open(page);
  await option(page, 'rweight');
  const name = page.getByRole('combobox', { name: 'What to weigh' });
  const weight = page.getByRole('spinbutton', { name: 'Weight' });
  const add = page.getByRole('button', { name: 'Add', exact: true });
  await name.fill('NoSuchStep');
  await weight.fill('3');
  await add.click();
  await expect(page.locator('app-options-panel').getByRole('alert')).toHaveText(
    'cvc5 has nothing named NoSuchStep to weigh.',
  );
  await name.fill('RewriteStep');
  await add.click();
  await name.fill('RewriteStep');
  await weight.fill('5');
  await add.click();
  // The second weight of RewriteStep replaces the first
  await expect(
    page.getByRole('list', { name: 'Values of rweight' }).getByRole('listitem'),
  ).toHaveText([/^RewriteStep=5/]);
});

test('marks the default of cvc5 among the values of an option', async ({ page }) => {
  await open(page);
  await option(page, 'simplification');
  await expect(page.getByLabel('simplification', { exact: true }).locator('option')).toHaveText([
    'none',
    'batch (default)',
  ]);
});

test('copies a link that opens the problem and its options', async ({ page, context }) => {
  await open(page);
  await type(page, '(set-logic QF_BV)\n(declare-const b (_ BitVec 4))\n(check-sat)\n');
  await page.getByRole('button', { name: 'Copy a link to this problem' }).click();
  await expect(page.locator('.toast')).toContainText('Link copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#code=[\w-]+$/);

  // The hash holds the problem; the page is the one under test.
  const other = await context.newPage();
  await other.goto(at(new URL(link).hash));
  await expect(other.locator('app-code-editor.main-editor')).toContainText(
    'declare-const b (_ BitVec 4)',
  );
});

test('opens the links of the previous app', async ({ page }) => {
  // As in https://cvc5.github.io/blog/2024/02/15/sequences-theory.html
  await open(page, '#examples%2Fsmt-lib%2Fsequences');
  await expect(page.locator('.editor-tab .file-name')).toHaveText('sequences.smt2');
  await expect(editor(page)).toContainText('seq.unit');
});

test('keeps the examples one tap away on a phone @phone-only', async ({ page }) => {
  await open(page);
  const examples = page.locator('#examples');
  await expect(examples).not.toBeInViewport();
  await page.getByRole('button', { name: 'Show the examples' }).click();
  await expect(examples).toBeInViewport();
  await examples.getByRole('button', { name: /^Strings/ }).click();
  await expect(examples).not.toBeInViewport();
  await expect(page.locator('.editor-tab .file-name')).toHaveText('strings.smt2');
});
