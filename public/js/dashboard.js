
(() => {
  "use strict";

  /* ========= CONFIG ========= */
  const CONFIG = {
    API_URL: "/uanji",
    GOOGLE_API_KEY: "",
    MOCK: false,
    VOICE_LANG: "pt-PT",
    VOICE_MODE: "auto",
    AUTO_SEND_VOICE: false,
  };

  /* ========= Helpers ========= */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const home = $("#view-home");
  const messages = $("#messages");
  const form = $("#composer");
  const input = $("#messageInput");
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
  const mirror = input.cloneNode(false);
  mirror.removeAttribute("id");
  mirror.removeAttribute("placeholder");
  mirror.classList.add("is-mirror");
  mirror.setAttribute("aria-hidden", "true");
  mirror.tabIndex = -1;
  mirror.readOnly = true;
  document.body.appendChild(mirror);

  function autoResize() {
    if (!input.offsetWidth) return;

    const styles = getComputedStyle(input);
    const min = parseFloat(styles.minHeight) || 0;
    const max = parseFloat(styles.maxHeight) || Infinity;

    mirror.style.width = input.offsetWidth + "px";
    mirror.value = input.value;

    const needed = Math.max(mirror.scrollHeight, min);

    input.style.height = Math.min(needed, max) + "px";
    input.style.overflowY = needed > max ? "auto" : "hidden";
  }

  function setInput(value) {
    input.value = value;
    autoResize();
    input.scrollTop = input.scrollHeight;
  }

  input.addEventListener("input", autoResize);
  window.addEventListener("resize", autoResize);
  document.fonts?.ready.then(autoResize);

  form.addEventListener("click", (e) => {
    if (!e.target.closest("button")) input.focus();
  });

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
    bubble.style.whiteSpace = "pre-wrap";
    bubble.textContent = text;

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

  /* ========= Integração com o Backend ========= */
  /*
    Envia:
    { question: string }

    Espera:
    {
      response: string,
      commands: object
    }
  */

  async function askBackend(message) {
    if (CONFIG.MOCK) {
      await sleep(900);

      return {
        response: `Recebi: "${message}".`,
        commands: {},
      };
    }

    console.log("[Angie] A enviar pergunta:", message);

    const res = await fetch(CONFIG.API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        question: message,
      }),
    });

    const data = await res.json().catch(() => ({}));

    console.log("[Angie] Resposta recebida do backend:", data);

    if (!res.ok) {
      throw new Error(
        data.response ||
        `Erro HTTP ${res.status}`,
      );
    }

    if (typeof data.response !== "string") {
      throw new Error("O servidor não devolveu uma resposta válida.");
    }

    const commands =
      data.commands &&
      typeof data.commands === "object" &&
      !Array.isArray(data.commands)
        ? data.commands
        : {};

    console.log("[Angie] Response:", data.response);
    console.log("[Angie] Commands:", commands);

    return {
      response: data.response,
      commands,
    };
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

    history.push({
      role: "user",
      content: text,
    });

    addMessage("user", text);

    const typing = addTyping();

    try {
      const result = await askBackend(text);

      typing.remove();

      // Mostrar resposta da Angie
      addMessage("assistant", result.response);

      // Guardar apenas o texto no histórico local
      history.push({
        role: "assistant",
        content: result.response,
      });

      // Mostrar comandos na consola do navegador
      if (Object.keys(result.commands).length > 0) {
        console.log("[Angie] Comandos recebidos:", result.commands);
      }

    } catch (err) {
      typing.remove();

      addMessage(
        "error",
        `Não foi possível obter resposta: ${err.message}`,
      );

      console.error("[Angie] Erro no backend:", err);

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

  let voiceEngine = "none";

  if (CONFIG.VOICE_MODE === "speech") {
    voiceEngine = SR ? "speech" : "none";
  } else if (CONFIG.VOICE_MODE === "recorder") {
    voiceEngine = canRecord ? "recorder" : "none";
  } else {
    voiceEngine = SR ? "speech" : canRecord ? "recorder" : "none";
  }

  let listening = false;
  let wantListening = false;
  let rec = null;
  let recorder = null;
  let stream = null;

  function setMicState(state) {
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

    if (CONFIG.AUTO_SEND_VOICE && input.value.trim()) {
      send(input.value);
    }
  }

  /* ---- Motor 1: Web Speech API ---- */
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

    const baseText = input.value.trim();

    rec.onstart = () => setMicState("listening");

    rec.onresult = (e) => {
      let transcript = "";

      for (let i = 0; i < e.results.length; i++) {
        transcript += e.results[i][0].transcript;
      }

      setInput((baseText ? baseText + " " : "") + transcript.trim());
    };

    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;

      wantListening = false;

      const msgs = {
        "not-allowed":
          "Permissão do microfone negada. Permite o acesso nas definições do navegador.",
        "service-not-allowed":
          "O navegador bloqueou o reconhecimento de voz.",
        "audio-capture":
          "Nenhum microfone encontrado.",
        network:
          "Sem ligação à internet (o reconhecimento de voz precisa dela).",
        "language-not-supported":
          "Idioma de voz não suportado: " + CONFIG.VOICE_LANG,
      };

      toast(msgs[e.error] || "Erro de voz: " + e.error);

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

  /* ---- Motor 2: Google Speech-to-Text ---- */
  const blobToBase64 = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();

      r.onload = () => resolve(String(r.result).split(",")[1]);
      r.onerror = () => reject(r.error);

      r.readAsDataURL(blob);
    });

  async function transcribeWithGoogle(blob) {
    const res = await fetch(
      "https://speech.googleapis.com/v1/speech:recognize?key=" +
        encodeURIComponent(CONFIG.GOOGLE_API_KEY),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          config: {
            encoding: "WEBM_OPUS",
            languageCode: CONFIG.VOICE_LANG,
            enableAutomaticPunctuation: true,
          },
          audio: {
            content: await blobToBase64(blob),
          },
        }),
      },
    );

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error?.message || "HTTP " + res.status);
    }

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
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
    } catch (err) {
      toast("Permissão do microfone negada ou microfone indisponível.");
      return;
    }

    const mime = [
      "audio/webm;codecs=opus",
      "audio/webm",
    ].find((m) => window.MediaRecorder.isTypeSupported(m));

    if (!mime) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;

      toast("Este navegador não grava em WebM/Opus. Usa o Chrome ou Edge.");
      return;
    }

    recorder = new MediaRecorder(stream, {
      mimeType: mime,
    });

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
        const text = await transcribeWithGoogle(
          new Blob(chunks, { type }),
        );

        if (text) {
          setInput((input.value.trim() + " " + text).trim());
        } else {
          toast("Não consegui perceber o áudio.");
        }

      } catch (err) {
        console.error("[Angie] Transcrição Google falhou:", err);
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

    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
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

    if (voiceEngine === "speech") {
      startSpeech();
    } else {
      startRecorder();
    }
  });

  if (voiceEngine === "none") {
    micBtn.classList.add("unsupported");
  }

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
      [
        "Ecrã",
        `${screen.width}×${screen.height} @${window.devicePixelRatio}x`,
      ],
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

  /* ========= Estado online/offline ========= */
  function updateOnline() {
    const on = navigator.onLine;

    $$(".status-text").forEach(
      (el) => (el.textContent = on ? "Online" : "Offline"),
    );

    $$(".dot").forEach(
      (d) => d.classList.toggle("offline", !on),
    );
  }

  window.addEventListener("online", updateOnline);
  window.addEventListener("offline", updateOnline);

  updateOnline();

  /* ========= Inicialização ========= */
  autoResize();

})();
