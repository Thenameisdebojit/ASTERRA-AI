export const API_URL =
  import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

function timedSignal(parent, ms) {
  const timeout = AbortSignal.timeout(ms);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

async function jsonFetch(path, opts = {}, timeoutMs = 8000) {
  const signal = timedSignal(opts.signal, timeoutMs);

  const res = await fetch(API_URL + path, { ...opts, signal });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

export const api = {
  async health() {
    try {
      await jsonFetch("/api/health", {}, 2500);
      return true;
    } catch {
      return false;
    }
  },

  // Full health payload for truthful UI labels (cpu vs cuda, queue depth).
  // Never throws — returns { up:false } when unreachable.
  async engineInfo(signal) {
    try {
      const h = await jsonFetch("/api/health", { signal }, 2500);
      const eng = h.engine || {};
      return {
        up: true,
        device: eng.fallback ? "fallback" : eng.device || null,
        model: eng.fallback ? "pseudo-fallback" : eng.model || null,
        modelLoaded: !!eng.model_loaded,
        queued: h.jobs_queued ?? 0,
        maxJobs: h.max_jobs ?? null,
      };
    } catch {
      return { up: false };
    }
  },

  uploadImage(file, gcps = [], signal) {
    const fd = new FormData();

    fd.append("image", file);

    if (gcps.length) {
      fd.append(
        "gcps",
        JSON.stringify(
          gcps.filter((g) => [g.lat, g.lon, g.elev].every(Number.isFinite))
        )
      );
    }

    return jsonFetch(
      "/api/jobs",
      {
        method: "POST",
        signal,
        body: fd,
      },
      60000
    );
  },

  getJob(jobId, signal) {
    return jsonFetch(`/api/jobs/${jobId}`, { signal });
  },

  retry(jobId, signal) {
    return jsonFetch(
      `/api/jobs/${jobId}/retry`,
      { method: "POST", signal },
      30000
    );
  },

  async getGrid(jobId, kind, token, signal) {
    const query = token ? '?token=' + encodeURIComponent(token) : '';
    const url = API_URL + '/api/jobs/' + jobId + '/' + kind + '.bin' + query;
    const res = await fetch(url, { signal: timedSignal(signal, 120000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return new Float32Array(await res.arrayBuffer());
  },

  validate(jobId, refFile, signal) {
    const fd = new FormData();

    fd.append("reference", refFile);

    return jsonFetch(
      `/api/jobs/${jobId}/validate`,
      {
        method: "POST",
        signal,
        body: fd,
      },
      120000
    );
  },

  exportUrl(jobId, kind, token = "") {
    const q = token ? `?token=${encodeURIComponent(token)}` : "";
    return `${API_URL}/api/jobs/${jobId}/export/${kind}${q}`;
  },

  // Phase 11: hazard scenarios (plain JSON helper, no FormData).
  async hazardFetch(path, opts = {}, timeout = 30000) {
    const signal = timedSignal(opts.signal, timeout);
    const res = await fetch(API_URL + path, { ...opts, signal });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.detail || 'HTTP ' + res.status);
    }
    return res.json();
  },

  // Phase 10: map-driven jobs.
  imageryProviders(signal) {
    return jsonFetch("/api/imagery/providers", { signal });
  },

  imagerySearch(aoi, { provider = "auto", maxCloud = null } = {}, signal) {
    const q = new URLSearchParams({
      north: aoi.north, south: aoi.south, east: aoi.east, west: aoi.west,
      provider,
      ...(maxCloud != null ? { max_cloud: maxCloud } : {}),
    });
    return jsonFetch(`/api/imagery/search?${q.toString()}`, { signal }, 60000);
  },

  createMapJob({ aoi, provider = "auto", itemId = null, maxCloud = null, quality = "medium" }, signal) {
    return jsonFetch("/api/map-jobs", {
      signal,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        aoi: { north: aoi.north, south: aoi.south, east: aoi.east, west: aoi.west },
        provider, item_id: itemId, max_cloud: maxCloud, quality,
      }),
    }, 120000);
  },
};

export class JobSocket {
  constructor(jobId, handlers = {}) {
    this.jobId = jobId;
    this.handlers = handlers;
    this.closedByUser = false;
    this.retries = 0;

    this.connect();
  }

  connect() {
    if (this.closedByUser) return;
    const wsUrl = API_URL.replace(/^http/, "ws");

    const url =
      `${wsUrl}/api/ws/jobs/${this.jobId}`;

    try {
      this.ws = new WebSocket(url);
    } catch {
      this.fail();
      return;
    }

    this.ws.onmessage = (e) => {
      try {
        this.handlers.onEvent?.(JSON.parse(e.data));
      } catch {
        // Ignore malformed frame
      }
    };

    this.ws.onopen = () => {
      this.retries = 0;
      this.handlers.onOpen?.();
    };

    this.ws.onclose = () => {
      if (this.closedByUser) return;

      this.fail();
    };

    this.ws.onerror = () => {
      this.ws.close();
    };
  }

  fail() {
    if (this.closedByUser) return;
    if (this.retries < 6) {
      this.retries += 1;

      this.retryTimer = setTimeout(
        () => this.connect(),
        Math.min(500 * 2 ** this.retries, 6000)
      );

      this.handlers.onRetry?.(this.retries);
    } else {
      this.handlers.onDead?.();
    }
  }

  close() {
    this.closedByUser = true;
    clearTimeout(this.retryTimer);
    if (this.ws) {
      this.ws.onopen = this.ws.onmessage = this.ws.onclose = this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    this.handlers = {};
  }
}
