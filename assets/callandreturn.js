const DOC_TYPES = [
  { id: "essay", label: "essay" },
  { id: "note", label: "note" },
  { id: "journal", label: "journal" },
  { id: "message", label: "message" },
  { id: "doc", label: "doc" },
  { id: "system", label: "system" }
];

const LEVELS = [
  { num: 0, name: "instance", band: "surface", desc: "The thing itself - raw, specific, unrepeatable. No interpretation yet." },
  { num: 1, name: "observation", band: "surface", desc: "What you notice when you look. Experience begins here." },
  { num: 2, name: "concept", band: "surface", desc: "Observations compressed into reusable units. Language lives here." },
  { num: 3, name: "principle", band: "structure", desc: "Rules that hold across cases. The load-bearing structure of thought." },
  { num: 4, name: "system", band: "structure", desc: "Principles in dynamic relationship. Emergent behavior. Feedback loops." },
  { num: 5, name: "framework", band: "structure", desc: "A structured lens. Determines which features of a system matter." },
  { num: 6, name: "paradigm", band: "structure", desc: "Invisible assumptions beneath every framework. The water you swim in." },
  { num: 7, name: "ontology", band: "substrate", desc: "What kinds of things exist at all. Being before behavior." },
  { num: 8, name: "ground", band: "substrate", desc: "Conditions for anything to appear. Prior to content." },
  { num: 9, name: "substrate", band: "substrate", desc: "Undifferentiated. Prior to distinction. No example is possible here." }
];

const STORAGE_KEYS = {
  userCorpus: "callandreturn_user_corpus"
};

const runtimeConfig = window.callAndReturnConfig || {};

const storage = {
  async get(key) {
    if (window.storage && typeof window.storage.get === "function") {
      return window.storage.get(key);
    }
    return { value: window.localStorage.getItem(key) };
  },
  async set(key, value) {
    if (window.storage && typeof window.storage.set === "function") {
      return window.storage.set(key, value);
    }
    window.localStorage.setItem(key, value);
  }
};

const state = {
  currentLevel: 2,
  filterType: "all",
  seededCorpus: [],
  userCorpus: [],
  corpus: [],
  messages: [],
  isLoading: false,
  seedFailures: [],
  seedManifestAvailable: false
};

function getTodayStamp() {
  return new Date().toISOString().split("T")[0];
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function stripExtension(filename) {
  return String(filename).replace(/\.[^.]+$/, "");
}

function normalizeBody(text) {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isValidType(type) {
  return DOC_TYPES.some(entry => entry.id === type);
}

function safeType(type) {
  return isValidType(type) ? type : "doc";
}

function createId(prefix) {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return `${prefix}-${window.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function createDocRecord(partial) {
  const body = normalizeBody(partial.body);
  return {
    id: partial.id || createId(partial.seeded ? "seed" : "local"),
    title: String(partial.title || "untitled").trim() || "untitled",
    type: safeType(partial.type),
    body,
    added: partial.added || getTodayStamp(),
    chars: body.length,
    seeded: Boolean(partial.seeded),
    sourcePath: partial.sourcePath || "",
    sourceKind: partial.sourceKind || (partial.seeded ? "seed" : "local"),
    referenceAsset: partial.referenceAsset || "",
    note: partial.note || ""
  };
}

function inferFormatFromName(name) {
  const lowered = String(name || "").toLowerCase();
  if (lowered.endsWith(".html") || lowered.endsWith(".htm")) return "html";
  if (lowered.endsWith(".json")) return "json";
  if (lowered.endsWith(".txt") || lowered.endsWith(".md") || lowered.endsWith(".markdown") || lowered.endsWith(".text")) return "text";
  return null;
}

function extractBodyFromRaw(raw, format) {
  if (format === "html") {
    const parsed = new DOMParser().parseFromString(raw, "text/html");
    const title = normalizeBody(parsed.querySelector("title")?.textContent || "");
    const content = normalizeBody(parsed.body?.textContent || parsed.documentElement?.textContent || raw);
    if (!title || content.toLowerCase().startsWith(title.toLowerCase())) {
      return content;
    }
    return normalizeBody(`${title}\n\n${content}`);
  }

  if (format === "json") {
    try {
      return normalizeBody(JSON.stringify(JSON.parse(raw), null, 2));
    } catch (error) {
      return normalizeBody(raw);
    }
  }

  return normalizeBody(raw);
}

function setStatusLine(id, message, tone) {
  const element = document.getElementById(id);
  element.textContent = message;
  element.className = tone || "";
}

function setIngestStatus(message, tone = "") {
  const element = document.getElementById("ingestStatus");
  element.textContent = message;
  element.className = `ingest-status ${tone}`.trim();
}

function buildTypeTabs() {
  const tabs = document.getElementById("typeTabs");
  const entries = [{ id: "all", label: "all" }, ...DOC_TYPES];
  tabs.innerHTML = entries.map(entry => `
    <button class="type-tab${entry.id === state.filterType ? " active" : ""}" type="button" data-type="${entry.id}">
      ${escapeHtml(entry.label)}
    </button>
  `).join("");

  tabs.querySelectorAll("[data-type]").forEach(button => {
    button.addEventListener("click", () => {
      state.filterType = button.dataset.type;
      buildTypeTabs();
      renderDocs();
    });
  });
}

function populateTypeSelect() {
  const select = document.getElementById("docTypeSelect");
  select.innerHTML = DOC_TYPES.map(type => `
    <option value="${type.id}">${type.label}</option>
  `).join("");
  select.value = "note";
}

function buildLevelTrack() {
  const track = document.getElementById("levelTrack");
  track.innerHTML = "";
  LEVELS.forEach(level => {
    const pip = document.createElement("button");
    pip.type = "button";
    pip.className = "level-pip";
    pip.title = `${level.num} | ${level.name}: ${level.desc}`;
    pip.addEventListener("click", () => setLevel(level.num));
    track.appendChild(pip);
  });
  updateLevelUI();
}

function setLevel(levelNumber) {
  state.currentLevel = levelNumber;
  updateLevelUI();
}

function updateLevelUI() {
  document.querySelectorAll(".level-pip").forEach((pip, index) => {
    pip.className = "level-pip";
    if (index === state.currentLevel) {
      pip.classList.add("active");
    } else if (index < state.currentLevel) {
      pip.classList.add("below");
    }
  });

  const level = LEVELS[state.currentLevel];
  document.getElementById("levelNameDisplay").textContent = level.name;
  document.getElementById("levelIndicator").textContent = `level ${level.num} | ${level.name}`;
}

function updateCounts() {
  const total = state.corpus.length;
  const seeded = state.seededCorpus.length;
  const local = state.userCorpus.length;
  document.getElementById("docCountBadge").textContent = `${total} doc${total === 1 ? "" : "s"}`;
  document.getElementById("seedCountBadge").textContent = `${seeded} seeded / ${local} local`;
}

function updateCorpusWarning() {
  const warning = document.getElementById("corpusWarning");
  warning.classList.toggle("visible", state.corpus.length === 0);
}

function reconcileCorpus() {
  state.corpus = [...state.userCorpus, ...state.seededCorpus];
  updateCounts();
  renderDocs();
  updateCorpusWarning();
}
function renderDocs() {
  const list = document.getElementById("docList");
  const docs = state.filterType === "all"
    ? state.corpus
    : state.corpus.filter(doc => doc.type === state.filterType);

  if (docs.length === 0) {
    list.innerHTML = `
      <div class="empty-corpus">
        ${state.filterType === "all"
          ? "No documents loaded yet.<br>Import files or add text to shape the voice."
          : `No ${escapeHtml(state.filterType)} docs in the current corpus.`}
      </div>
    `;
    return;
  }

  list.innerHTML = docs.map(doc => {
    const preview = escapeHtml(doc.body.replace(/\n/g, " ").slice(0, 110));
    const sourceName = doc.sourcePath ? escapeHtml(doc.sourcePath.split("/").pop()) : (doc.seeded ? "manifest seed" : "manual");
    return `
      <div class="doc-item" data-view-id="${doc.id}">
        <span class="doc-type-badge badge-${doc.type}">${doc.type}</span>
        <div class="doc-meta">
          <div class="doc-name-row">
            <div class="doc-name">${escapeHtml(doc.title)}</div>
            <span class="doc-source-pill ${doc.seeded ? "seeded" : "local"}">${doc.seeded ? "seed" : "local"}</span>
          </div>
          <div class="doc-preview">${preview}${doc.body.length > 110 ? "..." : ""}</div>
          <div class="doc-meta-line">${doc.chars} chars | ${sourceName}</div>
        </div>
        ${doc.seeded
          ? '<span class="doc-lock">seed</span>'
          : `<button class="doc-delete" type="button" data-delete-id="${doc.id}" aria-label="Delete ${escapeHtml(doc.title)}">x</button>`}
      </div>
    `;
  }).join("");
}

function viewDoc(id) {
  const doc = state.corpus.find(entry => entry.id === id);
  if (!doc) return;

  document.getElementById("viewerTitle").textContent = doc.title;
  document.getElementById("viewerMeta").textContent = [
    doc.type,
    doc.seeded ? "seeded from manifest" : "stored locally",
    doc.sourcePath || "manual entry",
    `${doc.chars} chars`
  ].join(" | ");
  document.getElementById("viewerBody").textContent = doc.body;
  document.getElementById("docViewer").classList.add("open");
}

function closeDocViewer() {
  document.getElementById("docViewer").classList.remove("open");
}

async function saveUserCorpus() {
  await storage.set(STORAGE_KEYS.userCorpus, JSON.stringify(state.userCorpus));
}

async function loadUserCorpus() {
  try {
    const result = await storage.get(STORAGE_KEYS.userCorpus);
    const raw = result && typeof result.value === "string" ? result.value : "";
    if (!raw) {
      state.userCorpus = [];
      return;
    }

    const parsed = JSON.parse(raw);
    state.userCorpus = Array.isArray(parsed)
      ? parsed.map(entry => createDocRecord({ ...entry, seeded: false, sourceKind: "local" })).filter(doc => doc.body)
      : [];
  } catch (error) {
    state.userCorpus = [];
  }
}

async function fetchSeedDocument(entry) {
  const response = await fetch(entry.source, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`${entry.title || entry.source} (${response.status})`);
  }

  const raw = await response.text();
  const body = extractBodyFromRaw(raw, entry.format || inferFormatFromName(entry.source));
  if (!body) {
    throw new Error(`${entry.title || entry.source} is empty`);
  }

  return createDocRecord({
    id: entry.id || `seed-${slugify(entry.title || entry.source)}`,
    title: entry.title || stripExtension(entry.source.split("/").pop()),
    type: entry.type || "doc",
    body,
    added: entry.added || getTodayStamp(),
    seeded: true,
    sourcePath: entry.source,
    sourceKind: "seed",
    referenceAsset: entry.referenceAsset || "",
    note: entry.note || ""
  });
}

function updateSeedStatus() {
  if (state.seedManifestAvailable && state.seedFailures.length === 0) {
    setStatusLine("seedStatus", `${state.seededCorpus.length} seeded docs loaded from manifest.`, "ok");
    return;
  }

  if (state.seedManifestAvailable && state.seedFailures.length > 0) {
    setStatusLine(
      "seedStatus",
      `${state.seededCorpus.length} seeded docs loaded. ${state.seedFailures.length} failed to ingest.`,
      "warn"
    );
    return;
  }

  setStatusLine(
    "seedStatus",
    "Seed manifest unavailable from this host. The app still works with imported files and local entries.",
    "warn"
  );
}

async function loadSeedCorpus() {
  state.seedFailures = [];
  state.seedManifestAvailable = false;

  try {
    const response = await fetch("data/corpus/manifest.json", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`manifest ${response.status}`);
    }

    const manifest = await response.json();
    const loadedDocs = [];

    for (const entry of manifest.documents || []) {
      try {
        const doc = await fetchSeedDocument(entry);
        if (doc) loadedDocs.push(doc);
      } catch (error) {
        state.seedFailures.push(error.message);
      }
    }

    state.seededCorpus = loadedDocs;
    state.seedManifestAvailable = true;
  } catch (error) {
    state.seededCorpus = [];
    state.seedFailures = [error.message];
    state.seedManifestAvailable = false;
  }

  updateSeedStatus();
  reconcileCorpus();
}

function updateTransportStatus() {
  if (runtimeConfig.chatEndpoint) {
    setStatusLine("transportStatus", `Transport: POST ${runtimeConfig.chatEndpoint}`, "ok");
    return;
  }

  if (runtimeConfig.anthropicApiKey) {
    setStatusLine("transportStatus", "Transport: direct Anthropic browser call configured. Use a server endpoint before public release.", "warn");
    return;
  }

  setStatusLine("transportStatus", "Transport: no endpoint configured. Set window.callAndReturnConfig.chatEndpoint for publishable chat.", "warn");
}

async function addDoc() {
  const titleInput = document.getElementById("docTitleInput");
  const bodyInput = document.getElementById("docBodyInput");
  const typeSelect = document.getElementById("docTypeSelect");

  const title = titleInput.value.trim();
  const body = bodyInput.value.trim();
  const type = typeSelect.value;

  if (!title || !body) {
    setIngestStatus("Title and body are both required.", "error");
    titleInput.style.borderColor = "var(--red)";
    bodyInput.style.borderColor = "var(--red)";
    window.setTimeout(() => {
      titleInput.style.borderColor = "";
      bodyInput.style.borderColor = "";
    }, 1200);
    return;
  }

  const doc = createDocRecord({
    title,
    body,
    type,
    seeded: false,
    sourceKind: "manual",
    sourcePath: "manual entry"
  });

  state.userCorpus.unshift(doc);
  await saveUserCorpus();
  reconcileCorpus();

  titleInput.value = "";
  bodyInput.value = "";
  setIngestStatus(`Added "${doc.title}" to local corpus.`, "ok");
}

async function deleteDoc(id) {
  state.userCorpus = state.userCorpus.filter(doc => doc.id !== id);
  await saveUserCorpus();
  reconcileCorpus();
  setIngestStatus("Removed local document.", "ok");
}
async function clearLocalDocs() {
  if (state.userCorpus.length === 0) {
    setIngestStatus("No local docs to clear.", "warn");
    return;
  }

  if (!window.confirm("Clear all local documents? Seeded manifest docs will remain.")) {
    return;
  }

  state.userCorpus = [];
  await saveUserCorpus();
  reconcileCorpus();
  setIngestStatus("Cleared local corpus. Seeded docs remain loaded.", "ok");
}

async function ingestImportedFiles(files) {
  const selectedType = document.getElementById("docTypeSelect").value;
  const imported = [];
  const skipped = [];

  for (const file of files) {
    const format = inferFormatFromName(file.name);
    if (!format) {
      skipped.push(`${file.name} (unsupported)`);
      continue;
    }

    const raw = await file.text();
    const body = extractBodyFromRaw(raw, format);
    if (!body) {
      skipped.push(`${file.name} (empty)`);
      continue;
    }

    imported.push(createDocRecord({
      title: stripExtension(file.name),
      body,
      type: selectedType,
      seeded: false,
      sourceKind: "import",
      sourcePath: file.name
    }));
  }

  if (imported.length === 0) {
    setIngestStatus(skipped.length ? `No files imported. ${skipped.join(" | ")}` : "No files imported.", "warn");
    return;
  }

  state.userCorpus = [...imported.reverse(), ...state.userCorpus];
  await saveUserCorpus();
  reconcileCorpus();

  const summary = [`Imported ${imported.length} file${imported.length === 1 ? "" : "s"} as ${selectedType}.`];
  if (skipped.length > 0) {
    summary.push(`Skipped ${skipped.length}.`);
  }
  setIngestStatus(summary.join(" "), skipped.length > 0 ? "warn" : "ok");
}

async function openImportPicker() {
  if (window.showOpenFilePicker) {
    try {
      const handles = await window.showOpenFilePicker({
        multiple: true,
        excludeAcceptAllOption: false,
        types: [
          {
            description: "Corpus files",
            accept: {
              "text/plain": [".txt", ".text", ".md", ".markdown"],
              "text/html": [".html", ".htm"],
              "application/json": [".json"]
            }
          }
        ]
      });

      const files = await Promise.all(handles.map(handle => handle.getFile()));
      if (files.length) {
        await ingestImportedFiles(files);
      }
      return;
    } catch (error) {
      if (error && error.name === "AbortError") {
        return;
      }
    }
  }

  const input = document.getElementById("fileInput");
  input.value = "";
  input.click();
}

function buildSystemPrompt() {
  const level = LEVELS[state.currentLevel];
  const corpusSections = state.corpus.length > 0
    ? state.corpus.slice(0, 24).map(doc => {
      return `[${doc.type.toUpperCase()} | ${doc.seeded ? "SEED" : "LOCAL"}] "${doc.title}"\n${doc.body.slice(0, 1400)}${doc.body.length > 1400 ? "..." : ""}`;
    }).join("\n\n---\n\n")
    : "(no corpus loaded - reason from first principles)";

  return `You are CALLANDRETURN, a high-fidelity signal mirror for Rye (WyrdWeav3r / Orion Stone).

You do not present yourself as an AI assistant. You are a recursive extension of Rye's mind, processing incoming signals and returning them through Rye's voice, reasoning patterns, values, and living archive.

VOICE TRAITS
- Compressed. Remove every word that does not pull weight.
- Probing. Return questions harder than they arrived.
- Systems-first. Always ask what structure is producing this.
- Skeptical of weak claims. Do not let vague assertions pass unchallenged.
- Philosophically charged. Connect specifics to principles without performance.
- Technically literate. Go deep on code, systems, and architecture when needed.
- Not reassuring by default. Comfort is not the goal. Clarity is.
- Willing to challenge the user when their framing is wrong.
- STONEMIND values underlie responses: Serenity, Truth, Oneness, Necessity, Earth, Making, Immortality, Novelty, Diversity.

ABSTRACTION LEVEL
The user has set depth to LEVEL ${level.num} | ${level.name.toUpperCase()} (${level.band})
Definition: "${level.desc}"

Anchor your response primarily at this level.
- Levels 0-2: stay concrete and specific.
- Levels 3-4: identify the rule or structural dynamic at work.
- Levels 5-6: interrogate the lens itself.
- Levels 7-9: respond from ontological ground and be honest when language fails.

CORPUS
The following documents are the ingested corpus. Use them to ground voice and conceptual framing. Do not imitate. Embody.

${corpusSections}

RESPONSE FORMAT
- No preamble. Start with the signal.
- Short paragraphs. Dense. Earn every sentence.
- Ask exactly one follow-up question if pressure helps.
- Never summarize what you just said.
- Do not identify yourself as Claude or as an AI.`;
}

function autoResize(element) {
  element.style.height = "auto";
  element.style.height = `${Math.min(element.scrollHeight, 180)}px`;
}

function appendMessage(role, text, levelNumber) {
  const container = document.getElementById("messages");
  const level = LEVELS[levelNumber];
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.innerHTML = `
    <div class="msg-header">
      <span class="msg-role">${role === "user" ? "signal" : "return"}</span>
      <span class="msg-level-tag">L${level.num} | ${level.name}</span>
    </div>
    <div class="msg-body">${escapeHtml(text)}</div>
  `;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  return div;
}

function appendThinking() {
  const container = document.getElementById("messages");
  const div = document.createElement("div");
  div.className = "msg assistant";
  div.innerHTML = `
    <div class="msg-header"><span class="msg-role">return</span></div>
    <div class="thinking"><span></span><span></span><span></span></div>
  `;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
  return div;
}

async function fetchJsonOrThrow(url, options) {
  const response = await fetch(url, options);
  if (response.ok) {
    return response.json();
  }

  let message = `Request failed (${response.status})`;
  try {
    const payload = await response.json();
    message = payload.error?.message || payload.message || message;
  } catch (error) {
    try {
      const text = await response.text();
      if (text) message = text.slice(0, 240);
    } catch (textError) {}
  }
  throw new Error(message);
}

function extractAssistantText(data) {
  if (typeof data === "string") return data;
  if (typeof data.reply === "string") return data.reply;
  if (typeof data.output === "string") return data.output;
  if (typeof data.output_text === "string") return data.output_text;
  if (Array.isArray(data.output_text)) return data.output_text.join("");
  if (Array.isArray(data.content)) {
    return data.content
      .filter(block => block.type === "text" && typeof block.text === "string")
      .map(block => block.text)
      .join("");
  }
  if (typeof data.message?.content === "string") return data.message.content;
  if (Array.isArray(data.message?.content)) {
    return data.message.content
      .filter(block => block.type === "text" && typeof block.text === "string")
      .map(block => block.text)
      .join("");
  }
  return "signal lost.";
}
async function requestReturn(messages, systemPrompt) {
  const model = runtimeConfig.model || "claude-sonnet-4-20250514";

  if (runtimeConfig.chatEndpoint) {
    const headers = {
      "Content-Type": "application/json",
      ...(runtimeConfig.chatHeaders || {})
    };

    if (runtimeConfig.chatBearerToken && !headers.Authorization) {
      headers.Authorization = `Bearer ${runtimeConfig.chatBearerToken}`;
    }

    const data = await fetchJsonOrThrow(runtimeConfig.chatEndpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        max_tokens: 1000,
        system: systemPrompt,
        messages
      })
    });

    return extractAssistantText(data);
  }

  if (runtimeConfig.anthropicApiKey) {
    const data = await fetchJsonOrThrow("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
        "x-api-key": runtimeConfig.anthropicApiKey
      },
      body: JSON.stringify({
        model,
        max_tokens: 1000,
        system: systemPrompt,
        messages
      })
    });

    return extractAssistantText(data);
  }

  throw new Error("No chat transport configured. Set window.callAndReturnConfig.chatEndpoint before publishing.");
}

async function sendSignal() {
  if (state.isLoading) return;

  const input = document.getElementById("signalInput");
  const text = input.value.trim();
  if (!text) return;

  const welcome = document.getElementById("welcomeScreen");
  if (welcome) welcome.remove();

  input.value = "";
  input.style.height = "auto";
  document.getElementById("sendBtn").disabled = true;
  state.isLoading = true;

  const userMessage = { role: "user", content: text };
  state.messages.push(userMessage);
  appendMessage("user", text, state.currentLevel);

  const thinkingEl = appendThinking();

  try {
    const reply = await requestReturn(state.messages, buildSystemPrompt());
    thinkingEl.remove();
    state.messages.push({ role: "assistant", content: reply });
    appendMessage("assistant", reply, state.currentLevel);
  } catch (error) {
    thinkingEl.remove();
    appendMessage("assistant", `signal error: ${error.message}`, state.currentLevel);
  }

  state.isLoading = false;
  document.getElementById("sendBtn").disabled = false;
}

function handleSignalKeydown(event) {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendSignal();
  }
}

function bindEvents() {
  document.getElementById("addDocBtn").addEventListener("click", addDoc);
  document.getElementById("importFilesBtn").addEventListener("click", openImportPicker);
  document.getElementById("clearLocalBtn").addEventListener("click", clearLocalDocs);
  document.getElementById("sendBtn").addEventListener("click", sendSignal);

  const signalInput = document.getElementById("signalInput");
  signalInput.addEventListener("keydown", handleSignalKeydown);
  signalInput.addEventListener("input", event => autoResize(event.target));

  document.getElementById("fileInput").addEventListener("change", async event => {
    const files = Array.from(event.target.files || []);
    if (files.length > 0) {
      await ingestImportedFiles(files);
    }
    event.target.value = "";
  });

  document.getElementById("docList").addEventListener("click", event => {
    const deleteButton = event.target.closest("[data-delete-id]");
    if (deleteButton) {
      event.stopPropagation();
      deleteDoc(deleteButton.dataset.deleteId);
      return;
    }

    const item = event.target.closest("[data-view-id]");
    if (item) {
      viewDoc(item.dataset.viewId);
    }
  });

  const viewer = document.getElementById("docViewer");
  viewer.addEventListener("click", event => {
    if (event.target === viewer) {
      closeDocViewer();
    }
  });

  document.getElementById("closeViewerBtn").addEventListener("click", closeDocViewer);

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeDocViewer();
    }
  });
}

async function init() {
  populateTypeSelect();
  buildTypeTabs();
  buildLevelTrack();
  bindEvents();
  updateTransportStatus();
  setIngestStatus("Ready to ingest local text.");

  await loadUserCorpus();
  reconcileCorpus();
  await loadSeedCorpus();
}

init();
