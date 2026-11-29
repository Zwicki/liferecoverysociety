'use strict';

const fs = require('node:fs');

const pairs = [];
const fromEnv = process.env.LRS_REALPATH_FROM;
const toEnv = process.env.LRS_REALPATH_TO;
if (fromEnv && toEnv) {
  pairs.push([fromEnv, toEnv]);
}
const parentFromEnv = process.env.LRS_REALPATH_PARENT_FROM;
const parentToEnv = process.env.LRS_REALPATH_PARENT_TO;
if (parentFromEnv && parentToEnv) {
  pairs.push([parentFromEnv, parentToEnv]);
}

function rewritePath(val) {
  if (typeof val !== 'string' || pairs.length === 0) return val;
  const lower = val.toLowerCase();
  for (const [fromRaw, toRaw] of pairs) {
    const fromSlash = fromRaw.replace(/\\/g, '/');
    const toSlash = toRaw.replace(/\\/g, '/');
    for (const [from, to] of [
      [fromRaw, toRaw],
      [fromSlash, toSlash],
    ]) {
      const fromLower = from.toLowerCase();
      if (lower === fromLower) return to;
      if (
        lower.startsWith(fromLower) &&
        (val[from.length] === '\\' || val[from.length] === '/')
      ) {
        return to + val.slice(from.length);
      }
    }
  }
  return val;
}

const origRealpathSync = fs.realpathSync;
const origRealpathSyncNative = fs.realpathSync.native;
const origRealpath = fs.realpath;
const origRealpathNative = fs.realpath.native;
const origPromisesRealpath = fs.promises.realpath;

function wrappedRealpathSync(p, opts) {
  return rewritePath(origRealpathSync.call(fs, p, opts));
}
wrappedRealpathSync.native = function wrappedRealpathSyncNative(p, opts) {
  return rewritePath(origRealpathSyncNative.call(fs, p, opts));
};
fs.realpathSync = wrappedRealpathSync;

function wrappedRealpath(p, opts, cb) {
  if (typeof opts === 'function') {
    cb = opts;
    opts = undefined;
  }
  return origRealpath.call(fs, p, opts, (err, resolved) => {
    cb(err, err ? resolved : rewritePath(resolved));
  });
}
wrappedRealpath.native = function wrappedRealpathNative(p, opts, cb) {
  if (typeof opts === 'function') {
    cb = opts;
    opts = undefined;
  }
  return origRealpathNative.call(fs, p, opts, (err, resolved) => {
    cb(err, err ? resolved : rewritePath(resolved));
  });
};
fs.realpath = wrappedRealpath;

fs.promises.realpath = async function wrappedPromisesRealpath(p, opts) {
  return rewritePath(await origPromisesRealpath.call(fs.promises, p, opts));
};
