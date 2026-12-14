(() => {
  "use strict";

  /* ========= CONFIG ========= */
  const CONFIG = {
    API_URL: "/uanji", // rota do backend (POST { question } -> { answer })
    GOOGLE_API_KEY: "", // chave Google Cloud Speech-to-Text (plano B de voz)
    MOCK: false, // true = resposta de teste | false = usa o backend
    VOICE_LANG: "pt-PT", // 'pt-BR', 'en-US', ...
    VOICE_MODE: "auto", // 'auto' | 'speech' | 'recorder'
    AUTO_SEND_VOICE: false, // false = só escreve no input
  };

  /* ========= Helpers ========= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const home = $("#view-home");
  const messages = $("#messages");
  const form = $("#composer");
  const input = $("#messageInput"); // <textarea>
  const micBtn = $("#micBtn");
  const sendBtn = $("#sendBtn");
  const DEFAULT_PLACEHOLDER = input.placeholder;

  const history = [];
  let busy = false;

  function toast(text) {
    const el = document.createElement("div");
    el.className = "toast-msg";
    el.textContent = text;
    $("#toasts").appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  /* ========= Textarea auto-ajustável ========= */
  // Cópia invisível só para medir a altura do texto (permite animar a altura)
  const mirror = input.cloneNode(false);
  mirror.removeAttribute("id");
  mirror.removeAttribute("placeholder");
  mirror.classList.add("is-mirror");
  mirror.setAttribute("aria-hidden", "true");
  mirror.tabIndex = -1;
  mirror.readOnly = true;
  document.body.appendChild(mirror);

  function autoResize() {
    if (!input.offsetWidth) return; // escondido (outra vista activa)

    const styles = getComputedStyle(input);
    const min = parseFloat(styles.minHeight) || 0;
    const max = parseFloat(styles.maxHeight) || Infinity;

    mirror.style.width = input.offsetWidth + "px";
    mirror.value = input.value;
    const needed = Math.max(mirror.scrollHeight, min);

    input.style.height = Math.min(needed, max) + "px";
    input.style.overflowY = needed > max ? "auto" : "hidden";
  }

  // Altera o texto por código e mantém a altura certa
  function setInput(value) {
    input.value = value;
    autoResize();
    input.scrollTop = input.scrollHeight; // acompanha o texto ditado
  }

  input.addEventListener("input", autoResize);
  window.addEventListener("resize", autoResize);
  document.fonts?.ready.then(autoResize);

  // Tocar em qualquer parte vazia do campo foca o textarea
  form.addEventListener("click", (e) => {
    if (!e.target.closest("button")) input.focus();
  });

  // Enter envia (computador) | Shift+Enter quebra linha | Toque: Enter quebra linha
  const isTouch = window.matchMedia("(pointer: coarse)").matches;
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !isTouch) {
      e.preventDefault();
      send(input.value);
    }
  });

  /* ========= Navegação ========= */
  function showView(name) {
    $$(".view").forEach((v) =>
      v.classList.toggle("active", v.dataset.view === name),
    );
    $$("[data-nav]").forEach((b) =>
      b.classList.toggle("active", b.dataset.nav === name),
    );
    if (name === "system") renderSystemInfo();
    if (name === "home") requestAnimationFrame(autoResize);
  }
  $$("[data-nav]").forEach((btn) =>
    btn.addEventListener("click", () => showView(btn.dataset.nav)),
  );

  /* ========= Chat ========= */
  function enterChat() {
    home.classList.add("is-chat");
  }

  function resetChat() {
    stopVoice();
    history.length = 0;
    messages.innerHTML = "";
    home.classList.remove("is-chat");
    setInput("");
  }
  $("#newChat").addEventListener("click", resetChat);

  const scrollDown = () => {
    messages.scrollTop = messages.scrollHeight;
  };

  function addMessage(role, text) {
    const row = document.createElement("div");
    row.className = `msg msg-${role}`;
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.style.whiteSpace = "pre-wrap"; // mantém quebras de linha e parágrafos da resposta
    bubble.textContent = text; // textContent evita injecção de HTML
    row.appendChild(bubble);
    messages.appendChild(row);
    scrollDown();
    return row;
  }

  function addTyping() {
    const row = document.createElement("div");
    row.className = "msg msg-assistant";
    row.innerHTML =
      '<div class="bubble typing"><span></span><span></span><span></span></div>';
    messages.appendChild(row);
    scrollDown();
    return row;
  }

  /**
   * INTEGRAÇÃO COM O BACKEND  (rota /uanji)
   * Envia:  { question: string }
   * Espera: { answer: string }   |   erro: { error: string }
   */
  async function askBackend(message) {
    if (CONFIG.MOCK) {
      await sleep(900);
      return `Recebi: "${message}". Põe CONFIG.MOCK = false para usar o backend em ${CONFIG.API_URL}.`;
    }

    const res = await fetch(CONFIG.API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: message }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (!data.answer) throw new Error("Resposta vazia do servidor.");

    return data.answer;
  }

  function setBusy(state) {
    busy = state;
    sendBtn.disabled = state;
  }

  async function send(text) {
    text = (text || "").trim();
    if (!text || busy) return;

    stopVoice();
    setBusy(true);
    enterChat();
    setInput("");

    history.push({ role: "user", content: text });
    addMessage("user", text);

    const typing = addTyping();
    try {
      const answer = await askBackend(text);
      typing.remove();
      addMessage("assistant", answer);
      history.push({ role: "assistant", content: answer });
    } catch (err) {
      typing.remove();
      addMessage("error", `Não foi possível obter resposta: ${err.message}`);
      console.error("[Angie] erro no backend:", err);
    } finally {
      setBusy(false);
      input.focus();
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    send(input.value);
  });

  /* ========= VOZ ========= */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canRecord = !!(
    navigator.mediaDevices?.getUserMedia && window.MediaRecorder
  );

  // Escolhe o motor de voz
  let voiceEngine = "none";
  if (CONFIG.VOICE_MODE === "speech") voiceEngine = SR ? "speech" : "none";
  else if (CONFIG.VOICE_MODE === "recorder")
    voiceEngine = canRecord ? "recorder" : "none";
  else voiceEngine = SR ? "speech" : canRecord ? "recorder" : "none";

  let listening = false;
  let wantListening = false; // true até o utilizador clicar em parar
  let rec = null; // SpeechRecognition
  let recorder = null; // MediaRecorder
  let stream = null;

  function setMicState(state) {
    // state: 'idle' | 'listening' | 'processing'
    listening = state === "listening";
    micBtn.classList.toggle("recording", state === "listening");
    micBtn.classList.toggle("processing", state === "processing");
    micBtn.setAttribute("aria-pressed", String(state === "listening"));
    const icon = micBtn.querySelector("i");
    icon.className =
      state === "listening"
        ? "bi bi-stop-fill"
        : state === "processing"
          ? "bi bi-hourglass-split"
          : "bi bi-mic-fill";
    input.placeholder =
      state === "listening"
        ? "A ouvir… fala agora"
        : state === "processing"
          ? "A transcrever…"
          : DEFAULT_PLACEHOLDER;
  }

  function finishVoice() {
    setMicState("idle");
    input.focus();
    if (CONFIG.AUTO_SEND_VOICE && input.value.trim()) send(input.value);
  }

  /* ---- Motor 1: Web Speech API (só para quando clicas) ---- */
  function startSpeech() {
    wantListening = true;
    runSpeechSession();
  }

  function runSpeechSession() {
    rec = new SR();
    rec.lang = CONFIG.VOICE_LANG;
    rec.interimResults = true;
    rec.continuous = true;
    rec.maxAlternatives = 1;

    // Texto que já está no input (inclui o captado em sessões anteriores)
    const baseText = input.value.trim();

    rec.onstart = () => setMicState("listening");

    rec.onresult = (e) => {
      // Reconstrói SEMPRE a partir do índice 0 (evita texto duplicado no Android)
      let transcript = "";
      for (let i = 0; i < e.results.length; i++) {
        transcript += e.results[i][0].transcript;
      }
      setInput((baseText ? baseText + " " : "") + transcript.trim());
    };

    rec.onerror = (e) => {
      // Silêncio ou corte automático: ignora e deixa o onend reiniciar
      if (e.error === "no-speech" || e.error === "aborted") return;

      // Erro real: para de vez
      wantListening = false;

      const msgs = {
        "not-allowed":
          "Permissão do microfone negada. Permite o acesso nas definições do navegador.",
        "service-not-allowed": "O navegador bloqueou o reconhecimento de voz.",
        "audio-capture": "Nenhum microfone encontrado.",
        network:
          "Sem ligação à internet (o reconhecimento de voz precisa dela).",
        "language-not-supported":
          "Idioma de voz não suportado: " + CONFIG.VOICE_LANG,
      };
      toast(msgs[e.error] || "Erro de voz: " + e.error);

      // Plano B automático
      if (
        CONFIG.VOICE_MODE === "auto" &&
        canRecord &&
        ["network", "service-not-allowed"].includes(e.error)
      ) {
        voiceEngine = "recorder";
        toast(
          "A usar gravação de áudio como alternativa. Toca no microfone outra vez.",
        );
      }
    };

    rec.onend = () => {
      rec = null;
      if (wantListening) {
        // O navegador cortou sozinho: volta a ouvir
        setTimeout(() => {
          if (wantListening) runSpeechSession();
          else finishVoice();
        }, 200);
        return;
      }
      finishVoice();
    };

    try {
      rec.start();
    } catch (err) {
      console.error(err);
      wantListening = false;
      setMicState("idle");
    }
  }

  /* ---- Motor 2: gravar áudio e transcrever com a API da Google ---- */
  const blobToBase64 = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(",")[1]);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });

  // Google Cloud Speech-to-Text (REST), chamada directa do navegador
  async function transcribeWithGoogle(blob) {
    const res = await fetch(
      "https://speech.googleapis.com/v1/speech:recognize?key=" +
        encodeURIComponent(CONFIG.GOOGLE_API_KEY),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          config: {
            encoding: "WEBM_OPUS",
            languageCode: CONFIG.VOICE_LANG,
            enableAutomaticPunctuation: true,
          },
          audio: { content: await blobToBase64(blob) },
        }),
      },
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || "HTTP " + res.status);

    return (data.results || [])
      .map((r) => r.alternatives?.[0]?.transcript || "")
      .join(" ")
      .trim();
  }

  async function startRecorder() {
    if (!CONFIG.GOOGLE_API_KEY) {
      toast("Define CONFIG.GOOGLE_API_KEY para usar a transcrição da Google.");
      return;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      toast("Permissão do microfone negada ou microfone indisponível.");
      return;
    }

    // A Google só aceita WEBM_OPUS aqui (Chrome, Edge, Firefox)
    const mime = ["audio/webm;codecs=opus", "audio/webm"].find((m) =>
      window.MediaRecorder.isTypeSupported(m),
    );
    if (!mime) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
      toast("Este navegador não grava em WebM/Opus. Usa o Chrome ou Edge.");
      return;
    }
    recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];

    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };

    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
      const type = recorder.mimeType || "audio/webm";
      recorder = null;
      if (!chunks.length) {
        finishVoice();
        return;
      }

      setMicState("processing");
      try {
        const text = await transcribeWithGoogle(new Blob(chunks, { type }));
        if (text) setInput((input.value.trim() + " " + text).trim());
        else toast("Não consegui perceber o áudio.");
      } catch (err) {
        console.error("[Angie] transcrição Google falhou:", err);
        toast("Erro na transcrição: " + err.message);
      }
      finishVoice();
    };

    recorder.start();
    setMicState("listening");
  }

  function stopVoice() {
    wantListening = false;
    if (rec) {
      try {
        rec.stop();
      } catch (_) {}
    }
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }

  micBtn.addEventListener("click", () => {
    if (listening) {
      stopVoice();
      return;
    }

    if (!window.isSecureContext) {
      toast("O microfone só funciona em HTTPS ou em localhost.");
      return;
    }
    if (voiceEngine === "none") {
      toast("Este navegador não suporta voz. Usa o Chrome ou Edge.");
      return;
    }
    if (voiceEngine === "speech") startSpeech();
    else startRecorder();
  });

  if (voiceEngine === "none") micBtn.classList.add("unsupported");

  /* ========= System Info ========= */
  function renderSystemInfo() {
    const list = $("#systemList");
    const rows = [
      ["Navegador", navigator.userAgent],
      [
        "Plataforma",
        navigator.userAgentData?.platform || navigator.platform || "—",
      ],
      ["Idioma", navigator.language],
      ["Ecrã", `${screen.width}×${screen.height} @${window.devicePixelRatio}x`],
      ["Janela", `${window.innerWidth}×${window.innerHeight}`],
      ["Núcleos de CPU", navigator.hardwareConcurrency ?? "—"],
      [
        "Memória (aprox.)",
        navigator.deviceMemory ? navigator.deviceMemory + " GB" : "—",
      ],
      ["Ligação", navigator.onLine ? "Online" : "Offline"],
      ["Contexto seguro (HTTPS)", window.isSecureContext ? "Sim" : "Não"],
      [
        "Motor de voz",
        voiceEngine === "speech"
          ? "Reconhecimento do navegador"
          : voiceEngine === "recorder"
            ? "Gravação + Google"
            : "Indisponível",
      ],
    ];
    list.innerHTML = "";
    rows.forEach(([k, v]) => {
      const row = document.createElement("div");
      row.className = "info-row";
      const a = document.createElement("span");
      a.textContent = k;
      const b = document.createElement("span");
      b.textContent = v;
      row.append(a, b);
      list.appendChild(row);
    });
  }

  /* ========= Estado online/offline (sidebar) ========= */
  function updateOnline() {
    const on = navigator.onLine;
    $$(".status-text").forEach(
      (el) => (el.textContent = on ? "Online" : "Offline"),
    );
    $$(".dot").forEach((d) => d.classList.toggle("offline", !on));
  }
  window.addEventListener("online", updateOnline);
  window.addEventListener("offline", updateOnline);
  updateOnline();

  // Ajuste inicial da altura do campo
  autoResize();
})();
