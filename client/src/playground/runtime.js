/* Runs inside the sandboxed playground iframe. Plain ES5-ish JS, injected as raw text.
   Talks to the parent only through postMessage. */
(function () {
  'use strict';
  var parentWin = window.parent;
  var native = {};
  ['log', 'info', 'warn', 'error', 'debug', 'table', 'dir', 'group', 'groupCollapsed', 'groupEnd', 'clear', 'count', 'countReset', 'time', 'timeEnd', 'timeLog', 'assert', 'trace']
    .forEach(function (k) { native[k] = console[k] ? console[k].bind(console) : function () {}; });

  function send(msg) {
    msg.__pg = 'out';
    try { parentWin.postMessage(msg, '*'); } catch (e) { /* unclonable — ignore */ }
  }

  // ---------- value formatting (close to Node's util.inspect) ----------
  var IDENT = /^[A-Za-z_$][\w$]*$/;
  function quote(s) {
    var q = s.indexOf("'") === -1 ? "'" : s.indexOf('"') === -1 ? '"' : '`';
    return q + s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(new RegExp(q, 'g'), '\\' + q) + q;
  }
  function fmtKey(k) {
    if (typeof k === 'symbol') return '[' + k.toString() + ']';
    return IDENT.test(k) ? k : quote(k);
  }
  function ctorName(o) {
    var p = Object.getPrototypeOf(o);
    if (p === null) return null;
    var c = p.constructor;
    return c && typeof c === 'function' && c.name ? c.name : '';
  }
  function wrap(open, parts, close, indent) {
    if (!parts.length) return open + close;
    var one = open + ' ' + parts.join(', ') + ' ' + close;
    if (one.length <= 72 && one.indexOf('\n') === -1) return one;
    var pad = new Array(indent + 2).join('  ');
    return open + '\n' + pad + parts.join(',\n' + pad) + '\n' + new Array(indent + 1).join('  ') + close;
  }
  function fnLabel(v) {
    var src = '';
    try { src = Function.prototype.toString.call(v); } catch (e) { /* ignore */ }
    if (/^class[\s{]/.test(src)) return '[class ' + (v.name || '(anonymous)') + ']';
    var ctor = v.constructor && v.constructor.name;
    var kind = /^(Async)?(Generator)?Function$/.test(ctor) ? ctor : 'Function';
    return '[' + kind + (v.name ? ': ' + v.name : ' (anonymous)') + ']';
  }
  function domLabel(n) {
    if (n.nodeType === 3) return '#text ' + quote(n.textContent);
    if (n.nodeType !== 1) return n.nodeName;
    var s = '<' + n.tagName.toLowerCase();
    if (n.id) s += ' id="' + n.id + '"';
    if (n.className && typeof n.className === 'string') s += ' class="' + n.className + '"';
    return s + '>';
  }

  function inspect(v, depth, seen, top) {
    var t = typeof v;
    if (v === null) return 'null';
    if (t === 'undefined') return 'undefined';
    if (t === 'string') return top ? v : quote(v);
    if (t === 'number') return Object.is(v, -0) ? '-0' : String(v);
    if (t === 'bigint') return String(v) + 'n';
    if (t === 'boolean') return String(v);
    if (t === 'symbol') return v.toString();
    if (t === 'function') {
      var fl = fnLabel(v);
      var fk = Object.keys(v);
      if (!fk.length || depth > 2) return fl;
      return fl + ' ' + objectBody(v, fk, depth, seen);
    }
    if (seen.indexOf(v) !== -1) return '[Circular]';
    if (v === window) return 'Window {…}';
    if (typeof Node !== 'undefined' && v instanceof Node) return domLabel(v);
    if (v instanceof Error) {
      var head = (v.name || 'Error') + (v.message ? ': ' + v.message : '');
      return depth === 0 ? head : '[' + head + ']';
    }
    if (v instanceof Date) return isNaN(v.getTime()) ? 'Invalid Date' : v.toISOString();
    if (v instanceof RegExp) return String(v);
    if (typeof Promise !== 'undefined' && v instanceof Promise) return 'Promise { <state not inspectable> }';
    if (v instanceof WeakMap) return 'WeakMap { <items unknown> }';
    if (v instanceof WeakSet) return 'WeakSet { <items unknown> }';
    if (v instanceof Number) return '[Number: ' + inspect(v.valueOf(), 0, seen) + ']';
    if (v instanceof String) return '[String: ' + quote(v.valueOf()) + ']';
    if (v instanceof Boolean) return '[Boolean: ' + v.valueOf() + ']';
    if (typeof Symbol !== 'undefined' && Object.prototype.toString.call(v) === '[object Symbol]') return '[Symbol: ' + v.valueOf().toString() + ']';

    var isArr = Array.isArray(v);
    var isArgs = Object.prototype.toString.call(v) === '[object Arguments]';
    if (depth > 2) return isArr ? '[Array]' : v instanceof Map ? '[Map]' : v instanceof Set ? '[Set]' : '[' + (ctorName(v) || 'Object') + ']';

    seen.push(v);
    try {
      var parts = [], i;
      if (v instanceof Map) {
        v.forEach(function (val, key) { parts.push(inspect(key, depth + 1, seen) + ' => ' + inspect(val, depth + 1, seen)); });
        return 'Map(' + v.size + ') ' + wrap('{', parts, '}', depth);
      }
      if (v instanceof Set) {
        v.forEach(function (val) { parts.push(inspect(val, depth + 1, seen)); });
        return 'Set(' + v.size + ') ' + wrap('{', parts, '}', depth);
      }
      if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
        for (i = 0; i < Math.min(v.length, 100); i++) parts.push(inspect(v[i], depth + 1, seen));
        if (v.length > 100) parts.push('... ' + (v.length - 100) + ' more items');
        return ctorName(v) + '(' + v.length + ') ' + wrap('[', parts, ']', depth);
      }
      if (isArr || isArgs) {
        var holes = 0, shown = 0;
        for (i = 0; i < v.length && shown < 100; i++) {
          if (!Object.prototype.hasOwnProperty.call(v, i)) { holes++; continue; }
          if (holes) { parts.push('<' + holes + ' empty item' + (holes > 1 ? 's' : '') + '>'); holes = 0; shown++; }
          parts.push(inspect(v[i], depth + 1, seen)); shown++;
        }
        if (holes) parts.push('<' + holes + ' empty item' + (holes > 1 ? 's' : '') + '>');
        if (i < v.length) parts.push('... ' + (v.length - i) + ' more items');
        Object.keys(v).forEach(function (k) { if (!/^\d+$/.test(k)) parts.push(fmtKey(k) + ': ' + inspect(v[k], depth + 1, seen)); });
        var an = isArr ? ctorName(v) : '';
        var prefix = isArgs ? '[Arguments] ' : an && an !== 'Array' ? an + '(' + v.length + ') ' : '';
        return prefix + wrap('[', parts, ']', depth);
      }
      var keys = Object.keys(v).concat(Object.getOwnPropertySymbols(v).filter(function (s) {
        return Object.getOwnPropertyDescriptor(v, s).enumerable;
      }));
      var name = ctorName(v);
      var pre = name === null ? '[Object: null prototype] ' : name && name !== 'Object' ? name + ' ' : '';
      var tag = v[Symbol.toStringTag];
      if (tag && typeof tag === 'string' && tag !== name) pre = (name || 'Object') + ' [' + tag + '] ';
      return pre + objectBody(v, keys, depth, seen);
    } finally {
      seen.pop();
    }
  }
  function objectBody(v, keys, depth, seen) {
    var parts = keys.map(function (k) {
      var d = Object.getOwnPropertyDescriptor(v, k);
      var val;
      if (d && (d.get || d.set)) val = d.get && d.set ? '[Getter/Setter]' : d.get ? '[Getter]' : '[Setter]';
      else val = inspect(v[k], depth + 1, seen);
      return fmtKey(k) + ': ' + val;
    });
    return wrap('{', parts, '}', depth);
  }
  function show(v) { return inspect(v, 0, [], true); }

  function formatArgs(args) {
    args = Array.prototype.slice.call(args);
    var out = [];
    if (typeof args[0] === 'string' && /%[sdifoOjc%]/.test(args[0])) {
      var fmt = args.shift();
      var s = fmt.replace(/%([sdifoOjc%])/g, function (m, c) {
        if (c === '%') return '%';
        if (!args.length) return m;
        var a = args.shift();
        switch (c) {
          case 's': return typeof a === 'string' ? a : inspect(a, 1, []);
          case 'd': case 'i': return typeof a === 'bigint' ? a + 'n' : String(c === 'i' ? parseInt(a, 10) : Number(a));
          case 'f': return String(parseFloat(a));
          case 'j': try { return JSON.stringify(a); } catch (e) { return '[Circular]'; }
          case 'c': return '';
          default: return inspect(a, 0, []);
        }
      });
      out.push(s);
    }
    args.forEach(function (a) { out.push(show(a)); });
    return out.join(' ');
  }

  function table(data, columns) {
    if (data === null || typeof data !== 'object') return show(data);
    var rows = data instanceof Map ? Array.from(data.entries()).map(function (e) { return [String(e[0]), e[1]]; })
      : Object.keys(data).map(function (k) { return [k, data[k]]; });
    var cols = [], hasValues = false;
    rows.forEach(function (r) {
      if (r[1] !== null && typeof r[1] === 'object') Object.keys(r[1]).forEach(function (k) { if (cols.indexOf(k) === -1) cols.push(k); });
      else hasValues = true;
    });
    if (columns) cols = columns;
    var head = ['(index)'].concat(cols, hasValues ? ['Values'] : []);
    var body = rows.map(function (r) {
      var o = r[1], isObj = o !== null && typeof o === 'object';
      return [r[0]].concat(cols.map(function (c) { return isObj && c in o ? inspect(o[c], 1, []) : ''; }), hasValues ? [isObj ? '' : inspect(o, 1, [])] : []);
    });
    var w = head.map(function (h, i) { return Math.max(h.length, Math.max.apply(null, body.map(function (b) { return b[i].length; }).concat(0))); });
    function line(cells) { return '│ ' + cells.map(function (c, i) { return c + new Array(w[i] - c.length + 1).join(' '); }).join(' │ ') + ' │'; }
    function rule(l, m, r) { return l + w.map(function (n) { return new Array(n + 3).join('─'); }).join(m) + r; }
    return [rule('┌', '┬', '┐'), line(head), rule('├', '┼', '┤')].concat(body.map(line), [rule('└', '┴', '┘')]).join('\n');
  }

  // ---------- console ----------
  var depth = 0, counts = {}, timers = {};
  function emit(level, text) {
    // Drop stack frames that point into the sandbox's own scaffolding.
    if (level === 'warn' || level === 'error') text = text.replace(/\n\s+at [^\n]*\(about:srcdoc:\d+:\d+\)/g, '');
    send({ type: 'log', level: level, text: text, depth: depth });
  }
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (k) {
    console[k] = function () { native[k].apply(null, arguments); emit(k, formatArgs(arguments)); };
  });
  console.dir = function (v) { native.dir(v); emit('log', inspect(v, 0, [])); };
  console.table = function (d, c) { native.table(d, c); emit('log', table(d, c)); };
  console.group = console.groupCollapsed = function () {
    native.group.apply(null, arguments);
    emit('group', arguments.length ? formatArgs(arguments) : 'console.group');
    depth++;
  };
  console.groupEnd = function () { native.groupEnd(); if (depth > 0) depth--; };
  console.clear = function () { native.clear(); depth = 0; send({ type: 'clear' }); };
  console.count = function (l) { l = l === undefined ? 'default' : String(l); counts[l] = (counts[l] || 0) + 1; emit('log', l + ': ' + counts[l]); };
  console.countReset = function (l) { counts[l === undefined ? 'default' : String(l)] = 0; };
  console.time = function (l) { timers[l === undefined ? 'default' : String(l)] = performance.now(); };
  function elapsed(l, end) {
    l = l === undefined ? 'default' : String(l);
    if (!(l in timers)) { emit('warn', "Timer '" + l + "' does not exist"); return; }
    emit('log', l + ': ' + (performance.now() - timers[l]).toFixed(3) + ' ms');
    if (end) delete timers[l];
  }
  console.timeEnd = function (l) { elapsed(l, true); };
  console.timeLog = function (l) { elapsed(l, false); };
  console.assert = function (ok) {
    if (ok) return;
    var rest = Array.prototype.slice.call(arguments, 1);
    emit('error', 'Assertion failed' + (rest.length ? ': ' + formatArgs(rest) : ''));
  };
  console.trace = function () { emit('log', 'Trace' + (arguments.length ? ': ' + formatArgs(arguments) : '')); };

  // ---------- errors ----------
  var lineOffset = 0;
  function errText(err) {
    if (err instanceof Error) return (err.name || 'Error') + ': ' + String(err.message).replace(/^Failed to execute 'appendChild' on 'Node': /, '');
    return show(err);
  }
  window.addEventListener('error', function (e) {
    var line = (e.lineno || 0) - lineOffset;
    var fromGuard = e.error instanceof RangeError && /possible infinite loop/.test(e.error.message);
    var where = line > 0 && !fromGuard ? ' (line ' + line + ')' : '';
    emit('error', 'Uncaught ' + (e.error !== undefined ? errText(e.error) : e.message) + where);
  });
  window.addEventListener('unhandledrejection', function (e) {
    emit('error', 'Uncaught (in promise) ' + errText(e.reason));
  });

  // ---------- infinite-loop guard ----------
  // A heartbeat ticks while the event loop is free. Loops call __pgGuard(); if the
  // heartbeat has been silent for 3s the loop is blocking everything, so stop it.
  var lastBeat = performance.now();
  setInterval(function () { lastBeat = performance.now(); }, 100);
  window.__pgGuard = function () {
    if (performance.now() - lastBeat > 3000) {
      lastBeat = performance.now();
      throw new RangeError('Stopped a loop that blocked the page for 3s (possible infinite loop)');
    }
  };

  // ---------- React mode ----------
  function reactRequire(name) {
    if (/\.css$/.test(name)) return {};
    if (name === 'react') return window.React;
    if (name === 'react-dom') return window.ReactDOM;
    if (name === 'react-dom/client') return client;
    throw new Error("Cannot import '" + name + "'. The playground provides react, react-dom and react-dom/client only.");
  }
  var userMounted = false;
  var internals = window.ReactDOM && window.ReactDOM.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
  function clientEntry(fn) {
    return function () {
      userMounted = true;
      if (internals) internals.usingClientEntryPoint = true;
      try { return fn.apply(window.ReactDOM, arguments); } finally { if (internals) internals.usingClientEntryPoint = false; }
    };
  }
  var client = window.ReactDOM ? { createRoot: clientEntry(window.ReactDOM.createRoot), hydrateRoot: clientEntry(window.ReactDOM.hydrateRoot) } : {};

  function mountDefault(mod) {
    var React = window.React;
    var App = mod.exports && (mod.exports.default || mod.exports.App);
    var root = document.getElementById('root');
    if (userMounted) return;
    if (typeof App !== 'function' && !(App && App.$$typeof)) {
      root.innerHTML = '<p class="__pg-hint">Export a component to see it here: <code>export default function App() { … }</code></p>';
      return;
    }
    class Boundary extends React.Component {
      constructor(p) { super(p); this.state = { err: null }; }
      static getDerivedStateFromError(err) { return { err: err }; }
      render() {
        if (this.state.err) return React.createElement('pre', { className: '__pg-crash' }, errText(this.state.err));
        return this.props.children;
      }
    }
    internals.usingClientEntryPoint = true;
    try {
      window.ReactDOM.createRoot(root).render(React.createElement(Boundary, null, React.createElement(App)));
    } finally { internals.usingClientEntryPoint = false; }
  }

  // ---------- run ----------
  window.addEventListener('message', function (e) {
    if (e.source !== parentWin || !e.data || e.data.__pg !== 'run') return;
    var d = e.data;
    if (d.css) {
      var st = document.createElement('style');
      st.textContent = d.css;
      document.head.appendChild(st);
    }
    var s = document.createElement('script');
    if (d.mode === 'react') {
      lineOffset = 1;
      s.textContent = 'window.__pgModule = function (require, module, exports) {\n' + d.code + '\n};';
      document.body.appendChild(s);
      if (typeof window.__pgModule !== 'function') return; // syntax error already reported
      var mod = { exports: {} };
      try { window.__pgModule(reactRequire, mod, mod.exports); } catch (err) { emit('error', 'Uncaught ' + errText(err)); return; }
      try { mountDefault(mod); } catch (err) { emit('error', 'Uncaught ' + errText(err)); }
    } else {
      lineOffset = 0;
      s.textContent = d.code;
      document.body.appendChild(s);
    }
  });

  send({ type: 'ready' });
})();
