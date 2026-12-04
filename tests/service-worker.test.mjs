import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {test} from 'node:test';
import vm from 'node:vm';

const worker = await readFile(new URL('../scripts/service-worker.template', import.meta.url), 'utf8');

function mount(scope, cacheStorage, fetcher = fetch) {
  const handlers = new Map();
  const self = {
    registration: {scope},
    location: new URL('sw.js', scope),
    addEventListener: (name, handler) => handlers.set(name, handler),
  };
  vm.runInNewContext(worker, {
    self, CACHE: 'jokyo-shell-test', FILES: ['./index.html'], caches: cacheStorage,
    fetch: fetcher, URL, Request, Response,
  });
  const install = () => {
    let result;
    handlers.get('install')({waitUntil: promise => { result = promise; }});
    return result;
  };
  const navigation = () => {
    let result;
    handlers.get('fetch')({
      request: {url: scope, mode: 'navigate', redirect: 'manual', method: 'GET'},
      respondWith: promise => { result = promise; },
    });
    return result;
  };
  return {install, navigation};
}

test('a same-origin redirect to the site root produces an offline-safe navigation response', async t => {
  const server = createServer((req, res) => {
    if (req.url === '/app/index.html') {
      res.writeHead(302, {location: '/app/'}).end();
    } else if (req.url === '/app/') {
      res.writeHead(200, {'content-type': 'text/html', 'content-security-policy': "default-src 'self'"}).end('<title>JOKYO</title>');
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {server.close(resolve);server.closeAllConnections();}));
  const scope = 'http://127.0.0.1:' + server.address().port + '/app/';
  const stored = new Map();
  const storage = {open: async () => ({
    put: async (key, response) => stored.set(key, response.clone()),
    match: async key => stored.get(key)?.clone(),
  }), delete: async () => stored.clear()};
  await mount(scope, storage).install();
  const offline = mount(scope, storage, async () => { throw Error('offline'); });
  const response = await offline.navigation();
  assert.equal(response.redirected, false, 'manual navigation rejects previously followed redirects');
  assert.equal(response.headers.get('content-security-policy'), "default-src 'self'");
  assert.equal(await response.text(), '<title>JOKYO</title>');
});

for (const failure of ['open', 'match']) {
  test('an unavailable cache at '+failure+' still lets the online navigation load', async () => {
    const scope = 'https://jokyo.example/app/';
    const storage = {open: async () => {
      if (failure === 'open') throw Error('CacheStorage unavailable');
      return {match: async () => {throw Error('Cache read unavailable');}};
    }};
    const navigation = mount(scope, storage, async request => {
      assert.equal(request.url, scope);
      return new Response('fresh JOKYO');
    }).navigation;
    assert.equal(await (await navigation()).text(), 'fresh JOKYO');
  });
}
