const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createRequire } = require('node:module');
const { spawnSync } = require('node:child_process');

const cwd = process.cwd();
const realRoot = fs.realpathSync(cwd);

function resolveCleanJunctionRoot(currentCwd, resolvedRealRoot) {
  const absCwd = path.resolve(currentCwd);
  if (!absCwd.includes('#')) {
    try {
      if (fs.realpathSync(absCwd).toLowerCase() === resolvedRealRoot.toLowerCase()) {
        return absCwd;
      }
    } catch {
      // ignore
    }
  }
  const candidate = resolvedRealRoot.replace(/([\\/])#/g, '$1');
  if (candidate !== resolvedRealRoot && !candidate.includes('#') && fs.existsSync(candidate)) {
    try {
      if (fs.realpathSync(candidate).toLowerCase() === resolvedRealRoot.toLowerCase()) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

function resolveParentJunctionPair(resolvedRealRoot, cleanRoot) {
  let curReal = resolvedRealRoot;
  let curClean = cleanRoot;

  while (true) {
    const nextReal = path.dirname(curReal);
    const nextClean = path.dirname(curClean);
    if (nextReal === curReal || nextClean === curClean) {
      break;
    }
    if (nextReal.toLowerCase() === nextClean.toLowerCase()) {
      if (curReal.toLowerCase() !== resolvedRealRoot.toLowerCase()) {
        return [curReal, curClean];
      }
      break;
    }
    curReal = nextReal;
    curClean = nextClean;
  }

  return null;
}

function discoverTestFiles(rootDir) {
  const found = [];
  const skip = new Set(['node_modules', '.git', 'dist', '.netlify']);
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.test\.(ts|tsx|mts|js|mjs)$/.test(entry.name)) {
        found.push(path.relative(rootDir, full).replace(/\\/g, '/'));
      }
    }
  }
  walk(rootDir);
  return found.sort();
}

function formatEachLabel(template, item, index) {
  if (Array.isArray(item)) {
    let idx = 0;
    return template
      .replace(/%#/g, String(index))
      .replace(/%[sdifoOj%]/g, (tok) => (tok === '%%' ? '%' : String(item[idx++])));
  }
  return template.replace(/%#/g, String(index)).replace(/%[sdifoOj]/g, String(item));
}

function runInMemoryWithEsbuild(rootDir, args) {
  const nodeTest = require('node:test');
  const esbuild = require(path.join(rootDir, 'node_modules', 'esbuild'));

  globalThis.__vitest_worker__ = {
    filepath: '',
    environment: { name: 'node' },
    config: {},
    meta: {},
  };

  let realExpect = null;
  nodeTest.before(async () => {
    const vitestIndexUrl = pathToFileURL(
      path.join(rootDir, 'node_modules', 'vitest', 'dist', 'index.js')
    ).href;
    const mod = await import(vitestIndexUrl);
    realExpect = mod.expect;
  });

  const expectProxy = new Proxy(function () {}, {
    apply(_target, thisArg, argArray) {
      if (!realExpect) {
        throw new Error('vitest expect was called before before() hook initialized');
      }
      return Reflect.apply(realExpect, thisArg, argArray);
    },
    get(_target, prop, receiver) {
      if (!realExpect) {
        throw new Error(`vitest expect.${String(prop)} was accessed before before() hook initialized`);
      }
      return Reflect.get(realExpect, prop, receiver);
    },
  });

  const makeDescribe = (base) => {
    const fn = (name, suiteFn) => base(name, suiteFn);
    fn.skip = (name, suiteFn) => base.skip(name, suiteFn);
    fn.only = (name, suiteFn) => base.only(name, suiteFn);
    fn.each = (cases) => (name, suiteFn) => {
      cases.forEach((item, index) => {
        const label = formatEachLabel(name, item, index);
        base(label, () => (Array.isArray(item) ? suiteFn(...item) : suiteFn(item)));
      });
    };
    return fn;
  };

  const makeIt = (base) => {
    const fn = (name, testFn) => base(name, testFn);
    fn.skip = (name, testFn) => base.skip(name, testFn);
    fn.only = (name, testFn) => base.only(name, testFn);
    fn.each = (cases) => (name, testFn) => {
      cases.forEach((item, index) => {
        const label = formatEachLabel(name, item, index);
        base(label, () => (Array.isArray(item) ? testFn(...item) : testFn(item)));
      });
    };
    return fn;
  };

  const vitestShim = {
    describe: makeDescribe(nodeTest.describe),
    it: makeIt(nodeTest.test),
    test: makeIt(nodeTest.test),
    beforeAll: nodeTest.before,
    afterAll: nodeTest.after,
    beforeEach: nodeTest.beforeEach,
    afterEach: nodeTest.afterEach,
    expect: expectProxy,
  };

  let testFiles = discoverTestFiles(rootDir);
  if (args.length > 0) {
    const filters = args.filter((a) => !a.startsWith('-'));
    if (filters.length > 0) {
      testFiles = testFiles.filter((f) => filters.some((flt) => f.includes(flt)));
    }
  }
  if (testFiles.length === 0) {
    throw new Error('No test files discovered in ' + rootDir);
  }

  for (const rel of testFiles) {
    const abs = path.join(rootDir, rel);
    const result = esbuild.buildSync({
      entryPoints: [abs],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      external: ['vitest', 'firebase-admin', 'firebase-admin/*'],
    });
    const code = result.outputFiles[0].text;
    const mod = { exports: {} };
    const req = createRequire(abs);
    const customRequire = (id) => {
      if (id === 'vitest') return vitestShim;
      return req(id);
    };
    nodeTest.describe(rel, () => {
      nodeTest.beforeEach(() => {
        globalThis.__vitest_worker__.filepath = abs;
      });
      globalThis.__vitest_worker__.filepath = abs;
      const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', code);
      fn(mod.exports, customRequire, mod, abs, path.dirname(abs));
    });
  }
}

const passthroughArgs = process.argv.slice(2);

if (process.env.LRS_IN_MEMORY_TEST_WORKER === '1') {
  const args = JSON.parse(process.env.LRS_TEST_ARGS || '[]');
  runInMemoryWithEsbuild(cwd, args);
} else if (process.platform === 'win32' && realRoot.includes('#')) {
  const cleanRoot = resolveCleanJunctionRoot(cwd, realRoot);
  if (cleanRoot) {
    // Primary path: preserve non-# Windows junction via realpath preload + Vitest forks pool (zero subst)
    const preloadPath = path.join(cleanRoot, 'scripts', 'realpath-junction-preload.cjs');
    const preloadFwd = preloadPath.replace(/\\/g, '/');
    const requireFlag = `--require="${preloadFwd}"`;
    const existingOpts = (process.env.NODE_OPTIONS || '').trim();
    const nodeOptions = existingOpts.includes(preloadFwd)
      ? existingOpts
      : existingOpts
      ? `${existingOpts} ${requireFlag}`
      : requireFlag;

    const env = {
      ...process.env,
      NODE_OPTIONS: nodeOptions,
      LRS_REALPATH_FROM: realRoot,
      LRS_REALPATH_TO: cleanRoot,
    };
    const parentPair = resolveParentJunctionPair(realRoot, cleanRoot);
    if (parentPair) {
      env.LRS_REALPATH_PARENT_FROM = parentPair[0];
      env.LRS_REALPATH_PARENT_TO = parentPair[1];
    }

    const hasPoolArg = passthroughArgs.some((a) => a === '--pool' || a.startsWith('--pool='));
    const vitestEntry = path.join(cleanRoot, 'node_modules', 'vitest', 'vitest.mjs');
    const args = [vitestEntry, 'run', ...(hasPoolArg ? [] : ['--pool=forks']), ...passthroughArgs];

    const result = spawnSync(process.execPath, args, {
      cwd: cleanRoot,
      stdio: 'inherit',
      env,
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } else {
    // Fallback path: zero-subst in-memory esbuild + node:test + real Vitest expect
    const result = spawnSync(process.execPath, ['--test', __filename], {
      cwd,
      stdio: 'inherit',
      env: {
        ...process.env,
        LRS_IN_MEMORY_TEST_WORKER: '1',
        LRS_TEST_ARGS: JSON.stringify(passthroughArgs),
      },
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} else {
  const vitestEntry = path.join(realRoot, 'node_modules', 'vitest', 'vitest.mjs');
  const result = spawnSync(process.execPath, [vitestEntry, 'run', ...passthroughArgs], {
    cwd: realRoot,
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
