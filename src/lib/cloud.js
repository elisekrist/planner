import { readPlannerData } from './planner.js';

export const cloudEndpoint = 'https://rspeaseranysfmtynece.supabase.co/functions/v1/planner-link';
export const validToken = token => /^[a-f0-9]{64}$/.test(token);
export function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}
export function linkFor(token, href) {
  const url = new URL(href);
  url.hash = `podium=${token}`;
  return url.href;
}

/** Serializes saves and keeps failed/conflicting changes across reloads. */
export class CloudPlanner {
  constructor(token, { storage, onChange, request = globalThis.fetch.bind(globalThis), endpoint = cloudEndpoint }) {
    this.token = token;
    this.storage = storage;
    this.onChange = onChange;
    this.request = request;
    this.endpoint = endpoint;
    this.key = `podium-draft-${token}`;
    this.state = { status: 'loading', data: null, revision: 0, latest: null, backupFailed: false };
    this.dirty = false;
    this.saving = false;
    this.loading = false;
    this.generation = 0;
    this.createPending = false;
    try { this.createPending = storage.getItem(`${this.key}-creating`) === 'true'; } catch { /* URL still works. */ }
  }
  emit() { this.onChange({ ...this.state }); }
  async call(method, body) {
    const response = await this.request(this.endpoint, {
      method, headers: { 'x-planner-token': this.token, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000),
    });
    const result = await response.json();
    if (!response.ok) {
      const error = new Error('Cloud request failed');
      error.status = response.status;
      error.latest = result.latest;
      throw error;
    }
    result.data = readPlannerData(result.data);
    if (!Number.isSafeInteger(result.revision) || result.revision < 1) throw new Error('Invalid revision');
    return result;
  }
  backup() {
    try {
      this.storage.setItem(this.key, JSON.stringify({ data: this.state.data, revision: this.state.revision, dirty: this.dirty }));
      this.state.backupFailed = false;
    } catch { this.state.backupFailed = true; }
  }
  async connect(create = false) {
    this.createPending ||= create;
    if (this.createPending) {
      try { this.storage.setItem(`${this.key}-creating`, 'true'); } catch { /* Retain pending state in memory. */ }
    }
    this.loading = true;
    try {
      let draft;
      try { draft = JSON.parse(this.storage.getItem(this.key) || 'null'); if (draft) draft.data = readPlannerData(draft.data); }
      catch { draft = null; }
      let remote;
      try { remote = await this.call(this.createPending ? 'POST' : 'GET'); }
      catch (error) {
        // A previous create may have succeeded even if its response was lost.
        if (this.createPending && error.status === 409) remote = await this.call('GET');
        else throw error;
      }
      this.createPending = false;
      try { this.storage.setItem(`${this.key}-creating`, 'false'); } catch { /* Backup reports storage failures. */ }
      this.state = { ...this.state, ...remote, status: 'ready', latest: null };
      if (draft?.dirty) {
        this.state.data = draft.data;
        this.state.revision = draft.revision;
        this.dirty = true;
        if (draft.revision !== remote.revision) {
          if (JSON.stringify(draft.data) === JSON.stringify(remote.data)) {
            this.state.data = remote.data;
            this.state.revision = remote.revision;
            this.dirty = false;
          } else { this.state.status = 'conflict'; this.state.latest = remote; }
        }
      }
      this.backup();
    } catch (error) {
      this.state.status = [401, 404].includes(error.status) ? 'invalid' : 'offline';
      // A cached draft is only a fallback after attempting the cloud read.
      try {
        const draft = JSON.parse(this.storage.getItem(this.key) || 'null');
        if (draft) {
          this.state.data = readPlannerData(draft.data);
          this.state.revision = draft.revision;
          this.dirty = !!draft.dirty;
        }
      } catch { /* Leave the original local list untouched. */ }
    } finally { this.loading = false; this.emit(); }
    if (this.dirty && this.state.status === 'ready') await this.flush();
  }
  update(data) {
    if (!this.state.data || this.state.status === 'invalid') return false;
    this.state.data = readPlannerData(data);
    this.generation++;
    this.dirty = true;
    if (this.state.status === 'ready') this.state.status = 'saving';
    this.backup();
    this.emit();
    void this.flush();
    return true;
  }
  async flush() {
    if (this.saving || this.loading || !this.dirty || ['conflict', 'invalid'].includes(this.state.status)) return;
    this.saving = true;
    this.state.status = 'saving';
    this.emit();
    try {
      while (this.dirty) {
        const generation = this.generation;
        const remote = await this.call('PUT', { data: this.state.data, revision: this.state.revision });
        this.state.revision = remote.revision;
        this.dirty = this.generation !== generation;
        this.backup();
      }
      this.state.status = 'ready';
    } catch (error) {
      this.state.status = error.status === 409 ? 'conflict' : [401, 404].includes(error.status) ? 'invalid' : 'offline';
      this.state.latest = error.latest ? { ...error.latest, data: readPlannerData(error.latest.data) } : null;
      this.backup();
    } finally { this.saving = false; this.emit(); }
  }
  async refresh() {
    if (this.loading || this.saving || ['conflict', 'invalid'].includes(this.state.status)) return;
    if (!this.state.data) return this.connect();
    if (this.dirty) return this.flush();
    this.loading = true;
    try {
      const remote = await this.call('GET');
      // Edits made during the request must never be replaced by the response.
      if (!this.dirty) {
        this.state = { ...this.state, ...remote, status: 'ready' };
        this.backup();
      }
    } catch (error) { this.state.status = [401, 404].includes(error.status) ? 'invalid' : 'offline'; }
    finally { this.loading = false; this.emit(); }
    if (this.dirty) await this.flush();
  }
  resolve(useLocal) {
    if (!this.state.latest) return;
    const latest = this.state.latest;
    this.state.revision = latest.revision;
    if (!useLocal) { this.state.data = latest.data; this.dirty = false; }
    this.state.latest = null;
    this.state.status = 'ready';
    this.backup();
    this.emit();
    if (useLocal) void this.flush();
  }
}
