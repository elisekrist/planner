import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudPlanner, newToken, validToken, linkFor } from './cloud.js';

const data = title => ({ version: 2, talks: [], titles: title ? [title] : [] });
const row = (title = '', revision = 1) => ({ data: data(title), revision });
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};
const client = (request, store = storage()) => new CloudPlanner('a'.repeat(64), { request, storage: store, onChange() {} });
const settled = async cloud => {
  while (cloud.saving || cloud.loading) await new Promise(resolve => setImmediate(resolve));
};

test('lenken har en tilfeldig 256-bits nøkkel i fragmentet', () => {
  const token = newToken();
  assert.ok(validToken(token));
  assert.notEqual(token, newToken());
  const url = new URL(linkFor(token, 'https://podium.example/app'));
  assert.equal(url.hash, `#podium=${token}`);
  assert.equal(url.search, '');
});

test('en ny nettleser leser skylisten før den kan skrive', async () => {
  const calls = [];
  const cloud = client(async (_, options) => { calls.push(options.method); return response(row('Fra skyen')); });
  assert.equal(cloud.update(data('Lokalt')), false);
  await cloud.connect();
  assert.deepEqual(cloud.state.data, data('Fra skyen'));
  assert.deepEqual(calls, ['GET']);
});

test('raske endringer under lagring sendes sekvensielt med ny revisjon', async () => {
  let finish;
  const writes = [];
  const cloud = client(async (_, options) => {
    if (options.method === 'GET') return response(row());
    const body = JSON.parse(options.body);
    writes.push(body);
    if (writes.length === 1) return new Promise(resolve => { finish = () => resolve(response({ ...body, revision: 2 })); });
    return response({ ...body, revision: 3 });
  });
  await cloud.connect();
  cloud.update(data('Første'));
  cloud.update(data('Andre'));
  finish();
  await settled(cloud);
  assert.deepEqual(writes.map(write => write.revision), [1, 2]);
  assert.deepEqual(writes[1].data, data('Andre'));
  assert.equal(cloud.state.status, 'ready');
  assert.equal(cloud.dirty, false);
});

test('konflikt bevarer endringer og krever eksplisitt valg før overskriving', async () => {
  const writes = [];
  const cloud = client(async (_, options) => {
    if (options.method === 'GET') return response(row('Gammel'));
    const body = JSON.parse(options.body);
    writes.push(body);
    return writes.length === 1
      ? response({ latest: row('Annen nettleser', 2) }, 409)
      : response({ ...body, revision: 3 });
  });
  await cloud.connect();
  cloud.update(data('Mine endringer'));
  await settled(cloud);
  assert.equal(cloud.state.status, 'conflict');
  assert.deepEqual(cloud.state.data, data('Mine endringer'));
  await cloud.refresh();
  assert.equal(writes.length, 1);
  cloud.resolve(true);
  await settled(cloud);
  assert.equal(writes[1].revision, 2);
  assert.equal(cloud.state.status, 'ready');
});

test('nettverksfeil beholdes som ulagret utkast gjennom omlasting', async () => {
  const store = storage();
  const cloud = client(async (_, options) => {
    if (options.method === 'GET') return response(row());
    throw new Error('offline');
  }, store);
  await cloud.connect();
  cloud.update(data('Ulagret'));
  await settled(cloud);
  assert.equal(cloud.state.status, 'offline');
  assert.equal(cloud.dirty, true);
  const reloaded = client(async (_, options) => {
    if (options.method === 'GET') return response(row());
    const body = JSON.parse(options.body);
    return response({ ...body, revision: 2 });
  }, store);
  await reloaded.connect();
  assert.deepEqual(reloaded.state.data, data('Ulagret'));
  assert.equal(reloaded.dirty, false);
});

test('ulagret utkast fra gammel revisjon erstatter ikke nyere skydata', async () => {
  const store = storage();
  store.setItem(`podium-draft-${'a'.repeat(64)}`, JSON.stringify({ data: data('Ulagret'), revision: 1, dirty: true }));
  const cloud = client(async () => response(row('Nyere skyliste', 2)), store);
  await cloud.connect();
  assert.equal(cloud.state.status, 'conflict');
  assert.deepEqual(cloud.state.data, data('Ulagret'));
  cloud.resolve(false);
  assert.deepEqual(cloud.state.data, data('Nyere skyliste'));
  assert.equal(cloud.dirty, false);
});

test('en forsinket oppdateringssjekk overskriver ikke nye lokale endringer', async () => {
  let finishRead;
  let reads = 0;
  const cloud = client(async (_, options) => {
    if (options.method === 'GET') {
      if (++reads === 1) return response(row());
      return new Promise(resolve => { finishRead = () => resolve(response(row())); });
    }
    const body = JSON.parse(options.body);
    return response({ ...body, revision: 2 });
  });
  await cloud.connect();
  const refresh = cloud.refresh();
  cloud.update(data('Mens vi henter'));
  assert.equal(cloud.state.status, 'saving');
  finishRead();
  await refresh;
  await settled(cloud);
  assert.deepEqual(cloud.state.data, data('Mens vi henter'));
  assert.equal(cloud.state.revision, 2);
});

test('ugyldig lenke og blokkert lokal lagring vises uten falsk lagringsbekreftelse', async () => {
  const invalid = client(async () => response({ error: 'Invalid link' }, 404));
  await invalid.connect();
  assert.equal(invalid.state.status, 'invalid');
  assert.equal(invalid.update(data('Noe')), false);
  const cloud = client(async () => response(row()), { getItem() { return null; }, setItem() { throw new Error('quota'); } });
  await cloud.connect();
  assert.equal(cloud.state.backupFailed, true);
});

test('ny skyliste kan hentes etter at svaret på opprettingen gikk tapt', async () => {
  let creates = 0;
  const store = storage();
  const request = async (_, options) => {
    if (options.method === 'POST') {
      if (++creates === 1) throw new Error('response lost');
      return response({ error: 'already exists' }, 409);
    }
    return response(row());
  };
  const cloud = client(request, store);
  await cloud.connect(true);
  assert.equal(cloud.state.status, 'offline');
  const reloaded = client(request, store);
  await reloaded.refresh();
  assert.equal(reloaded.state.status, 'ready');
  assert.deepEqual(reloaded.state.data, data(''));
});

test('standard fetch beholder nettleserens globale mottaker', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = function () {
    if (this !== globalThis) throw new TypeError('Illegal invocation');
    calls++;
    return Promise.resolve(response(row('Fra skyen')));
  };
  try {
    const cloud = new CloudPlanner('a'.repeat(64), { storage: storage(), onChange() {} });
    await cloud.connect();
    assert.equal(cloud.state.status, 'ready');
    assert.equal(calls, 1);
  } finally { globalThis.fetch = originalFetch; }
});
