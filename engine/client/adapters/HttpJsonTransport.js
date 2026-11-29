/**
 * Browser HTTP + Server-Sent Events transport. The Client sees JSON only.
 * The Engine process is never imported or bundled into the browser.
 *
 * Browser EventSource cannot set Authorization headers. Cookie-based session
 * authentication is therefore the supported SSE mode; bearer credentials
 * are sent only on fetch requests and are never placed in URLs.
 */
export class HttpJsonTransport {
  constructor({ baseUrl = '/api', token = null, credentials = 'same-origin', eventSourceFactory = null } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.token = typeof token === 'string' && token.trim() ? token : null;
    this.credentials = credentials;
    this.eventSourceFactory = eventSourceFactory;
    this.listeners = new Set();
    this.eventSource = null;
    this.readyPromise = null;
    this.connectionGeneration = 0;
    this.closed = false;
    this.sessionPromise = null;
    this.pendingConnectFail = null;
  }

  requestHeaders(extra = {}) {
    return { ...extra, ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) };
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('Listener must be a function.');
    if (this.closed) throw new Error('JSON transport is closed.');
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) this.disconnectStream();
    };
  }

  disconnectStream() {
    this.connectionGeneration++;
    const source = this.eventSource;
    this.eventSource = null;
    this.readyPromise = null;
    const failPending = this.pendingConnectFail;
    this.pendingConnectFail = null;
    try { source?.close(); } catch {}
    failPending?.(this.classifyError(new Error('Engine event stream connection was interrupted.'), 'not-sent', 'SSE_CONNECT_INTERRUPTED'));
  }

  notifyListeners(message) {
    for (const subscriber of [...this.listeners]) {
      try { subscriber(message); } catch {}
    }
  }

  classifyError(error, outcome, code) {
    if (!(error instanceof Error)) error = new Error(String(error));
    error.outcome = outcome;
    error.code = error.code || code;
    return error;
  }

  async establishSession() {
    if (!this.token) return;
    if (this.sessionPromise) return this.sessionPromise;
    this.sessionPromise = fetch(`${this.baseUrl}/session`, {
      method: 'GET', headers: this.requestHeaders(), credentials: 'include'
    }).then(response => {
      if (!response.ok) throw this.classifyError(new Error(`Engine session unavailable (${response.status}).`), 'not-sent', 'SESSION_UNAVAILABLE');
    }).catch(error => { this.sessionPromise = null; throw error; });
    return this.sessionPromise;
  }

  connect() {
    if (this.closed) throw this.classifyError(new Error('JSON transport is closed.'), 'not-sent', 'TRANSPORT_CLOSED');
    if (this.eventSource && this.readyPromise) return this.readyPromise;
    const factory = this.eventSourceFactory || ((url, options) => new EventSource(url, options));
    if (!this.eventSourceFactory && typeof EventSource === 'undefined') {
      throw this.classifyError(new Error('Server-Sent Events are not supported in this browser.'), 'not-sent', 'SSE_UNSUPPORTED');
    }

    const generation = ++this.connectionGeneration;
    let source;
    let opened = false;
    let settled = false;
    const ready = new Promise((resolve, reject) => {
      const fail = error => {
        if (settled) return;
        settled = true;
        if (this.pendingConnectFail === fail) this.pendingConnectFail = null;
        reject(error);
      };
      this.pendingConnectFail = fail;
      try {
        source = factory(`${this.baseUrl}/events`, { withCredentials: this.credentials === 'include' });
      } catch (error) {
        fail(this.classifyError(error, 'not-sent', 'SSE_CONNECT_FAILED'));
        return;
      }
      this.eventSource = source;
      source.onopen = () => {
        if (generation !== this.connectionGeneration || source !== this.eventSource) return;
        opened = true;
        settled = true;
        if (this.pendingConnectFail === fail) this.pendingConnectFail = null;
        resolve();
      };
      source.onmessage = event => {
        if (generation !== this.connectionGeneration || source !== this.eventSource) return;
        try {
          const message = JSON.parse(event.data);
          this.notifyListeners(JSON.stringify(message));
        } catch (error) {
          this.notifyListeners(JSON.stringify({ type: 'transport.error', code: 'SSE_MESSAGE_INVALID', message: error.message, outcome: 'unknown' }));
        }
      };
      source.onerror = () => {
        if (generation !== this.connectionGeneration || source !== this.eventSource) return;
        const closedState = globalThis.EventSource?.CLOSED ?? 2;
        if (source.readyState === closedState) {
          const error = this.classifyError(new Error('Engine event stream is unavailable.'), opened ? 'unknown' : 'not-sent', 'SSE_UNAVAILABLE');
          this.eventSource = null;
          this.readyPromise = null;
          this.connectionGeneration++;
          try { source.close(); } catch {}
          if (opened) {
            this.notifyListeners(JSON.stringify({ type: 'transport.error', message: error.message, code: error.code, outcome: error.outcome }));
          }
          fail(error);
        }
      };
    });
    this.readyPromise = ready;
    return ready;
  }

  async request(commandJson) {
    if (this.closed) throw this.classifyError(new Error('JSON transport is closed.'), 'not-sent', 'TRANSPORT_CLOSED');
    let health;
    try { health = await fetch(`${this.baseUrl}/health`, { headers: this.requestHeaders(), credentials: this.credentials }); }
    catch (error) { throw this.classifyError(error, 'not-sent', 'HEALTH_CHECK_FAILED'); }
    if (!health.ok) throw this.classifyError(new Error(`Engine service unavailable (${health.status}).`), 'not-sent', 'SERVICE_UNAVAILABLE');
    if (this.closed) throw this.classifyError(new Error('JSON transport is closed.'), 'not-sent', 'TRANSPORT_CLOSED');
    await this.establishSession();
    if (this.closed) throw this.classifyError(new Error('JSON transport is closed.'), 'not-sent', 'TRANSPORT_CLOSED');
    try {
      await this.connect();
    } catch (error) {
      if (!error.outcome) error.outcome = 'not-sent';
      throw error;
    }
    if (this.closed) throw this.classifyError(new Error('JSON transport is closed.'), 'not-sent', 'TRANSPORT_CLOSED');
    let response;
    try {
      response = await fetch(`${this.baseUrl}/command`, {
        method: 'POST', headers: this.requestHeaders({ 'content-type': 'application/json' }),
        credentials: this.credentials, body: typeof commandJson === 'string' ? commandJson : JSON.stringify(commandJson)
      });
    } catch (error) {
      throw this.classifyError(error, 'unknown', 'COMMAND_OUTCOME_UNKNOWN');
    }
    const body = await response.text();
    if (!response.ok) {
      const error = new Error(`Engine transport failed (${response.status}): ${body}`);
      error.httpStatus = response.status;
      error.outcome = 'unknown';
      error.code = 'HTTP_COMMAND_FAILED';
      throw error;
    }
    return body;
  }

  async acknowledge(requestId, response = {}) {
    if (this.closed || typeof requestId !== 'string' || !requestId.trim()) return false;
    await this.establishSession();
    if (this.closed) return false;
    let result;
    try {
      result = await fetch(`${this.baseUrl}/acknowledgment`, {
        method: 'POST', headers: this.requestHeaders({ 'content-type': 'application/json' }),
        credentials: this.credentials, body: JSON.stringify({ requestId, response })
      });
    } catch (error) {
      throw this.classifyError(error, 'unknown', 'ACKNOWLEDGMENT_FAILED');
    }
    if (!result.ok) throw this.classifyError(new Error(`Engine acknowledgment failed (${result.status}).`), 'unknown', 'ACKNOWLEDGMENT_FAILED');
    const body = await result.json();
    return body.accepted === true;
  }

  async getSnapshot() {
    await this.establishSession();
    await this.connect();
    const response = await fetch(`${this.baseUrl}/snapshot`, { headers: this.requestHeaders(), credentials: this.credentials });
    if (!response.ok) throw this.classifyError(new Error(`Cannot load engine snapshot (${response.status}).`), 'not-sent', 'SNAPSHOT_UNAVAILABLE');
    return response.json();
  }

  async getDemoScenario() {
    await this.establishSession();
    if (this.closed) throw this.classifyError(new Error('JSON transport is closed.'), 'not-sent', 'TRANSPORT_CLOSED');
    const response = await fetch(`${this.baseUrl}/demo-scenario`, { headers: this.requestHeaders(), credentials: this.credentials });
    if (!response.ok) throw this.classifyError(new Error(`Cannot load demo scenario (${response.status}).`), 'not-sent', 'DEMO_SCENARIO_UNAVAILABLE');
    return response.json();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.disconnectStream();
    this.listeners.clear();
  }
}
