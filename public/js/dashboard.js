(() => {
  'use strict';

  /* ========= CONFIG ========= */
  const CONFIG = {
    API_URL: '/api/chat',               // backend do chat
    TRANSCRIBE_URL: '/api/transcribe',  // backend de transcrição (plano B)
    MOCK: true,                         // true = resposta de teste | false = usa o backend
    VOICE_LANG: 'pt-PT',                // 'pt-BR', 'en-US', ...
    VOICE_MODE: 'auto',                 // 'auto' | 'speech' | 'recorder'
    AUTO_SEND_VOICE: false,             // false = só escreve no input
  };

  /* ========= Helpers ========= */
  const $  = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const home     = $('#view-home');
  const messages = $('#messages');
  const form     = $('#composer');
  const input    = $('#messageInput'); // <textarea>
  const micBtn   = $('#micBtn');
  const sendBtn  = $('#sendBtn');
  const DEFAULT_PLACEHOLDER = input.placeholder;

  const history = [];
  let busy = false;

  function toast(text) {
    const el = document.createElement('div');
    el.className = 'toast-msg';
    el.textContent = text;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  /* ========= Textarea auto-ajustável ========= */
  // Cópia invisível só para medir a altura do texto (permite animar a altura)
  const mirror = input.cloneNode(false);
  mirror.removeAttribute('id');
  mirror.removeAttribute('placeholder');
  mirror.classList.add('is-mirror');
  mirror.setAttribute('aria-hidden', 'true');
  mirror.tabIndex = -1;
  mirror.readOnly = true;
  document.body.appendChild(mirror);

  function autoResize() {
    if (!input.offsetWidth) return; // escondido (outra vista activa)

    const styles = getComputedStyle(input);
    const min = parseFloat(styles.minHeight) || 0;
    const max = parseFloat(styles.maxHeight) || Infinity;

    mirror.style.width = input.offsetWidth + 'px';
    mirror.value = input.value;
    const needed = Math.max(mirror.scrollHeight, min);

    input.style.height = Math.min(needed, max) + 'px';
    input.style.overflowY = needed > max ? 'auto' : 'hidden';
  }

  // Altera o texto por código e mantém a altura certa
  function setInput(value) {
    input.value = value;
    autoResize();
    input.scrollTop = input.scrollHeight; // acompanha o texto ditado
  }

  input.addEventListener('input', autoResize);
  window.addEventListener('resize', autoResize);
  document.fonts?.ready.then(autoResize);

  // Tocar em qualquer parte vazia do campo foca o textarea
  form.addEventListener('click', (e) => {
    if (!e.target.closest('button')) input.focus();
  });

  // Enter envia (computador) | Shift+Enter quebra linha | Toque: Enter quebra linha
  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isTouch) {
      e.preventDefault();
      send(input.value);
    }
  });

  /* ========= Navegação ========= */
  function showView(name) {
    $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.view === name));
    $$('[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === name));
    if (name === 'system') renderSystemInfo();
    if (name === 'home') requestAnimationFrame(autoResize);
  }
  $$('[data-nav]').forEach((btn) =>
    btn.addEventListener('click', () => showView(btn.dataset.nav))
  );

  /* ========= Chat ========= */
  function enterChat() { home.classList.add('is-chat'); }

  function resetChat() {
    stopVoice();
    history.length = 0;
    messages.innerHTML = '';
    home.classList.remove('is-chat');
    setInput('');
  }
  $('#newChat').addEventListener('click', resetChat);

  const scrollDown = () => { messages.scrollTop = messages.scrollHeight; };

  function addMessage(role, text) {
    const row = document.createElement('div');
    row.className = `msg msg-${role}`;
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.textContent = text;
    row.appendChild(bubble);
    messages.appendChild(row);
    scrollDown();
    return row;
  }

  function addTyping() {
    const row = document.createElement('div');
    row.className = 'msg msg-assistant';
    row.innerHTML = '<div class="bubble typing"><span></span><span></span><span></span></div>';
    messages.appendChild(row);
    scrollDown();
    return row;
  }

  /**
   * INTEGRAÇÃO COM O BACKEND
   * Envia:  { message: string, history: [{ role, content }] }
   * Espera: { reply: string }
   */
  async function askBackend(message, pastHistory) {
    if (CONFIG.MOCK) {
      await sleep(900);
      return `Recebi: "${message}". Põe CONFIG.MOCK = false para usar o backend em ${CONFIG.API_URL}.`;
    }
    const res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history: pastHistory }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.reply;
  }

  function setBusy(state) {
    busy = state;
    sendBtn.disabled = state;
  }

  async function send(text) {
    text = (text || '').trim();
    if (!text || busy) return;

    stopVoice();
    setBusy(true);
    enterChat();
    setInput('');

    const past = [...history];
    history.push({ role: 'user', content: text });
    addMessage('user', text);

    const typing = addTyping();
    try {
      const reply = await askBackend(text, past);
      typing.remove();
      addMessage('assistant', reply);
      history.push({ role: 'assistant', content: reply });
    } catch (err) {
      typing.remove();
      addMessage('error', 'Não foi possível obter resposta. Tenta novamente.');
      console.error('[Angie] erro no backend:', err);
    } finally {
      setBusy(false);
      input.focus();
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    send(input.value);
  });

  /* ========= VOZ ========= */
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

  // Escolhe o motor de voz
  let voiceEngine = 'none';
  if (CONFIG.VOICE_MODE === 'speech')        voiceEngine = SR ? 'speech' : 'none';
  else if (CONFIG.VOICE_MODE === 'recorder') voiceEngine = canRecord ? 'recorder' : 'none';
  else                                       voiceEngine = SR ? 'speech' : (canRecord ? 'recorder' : 'none');

  let listening = false;
  let wantListening = false; // true até o utilizador clicar em parar
  let rec = null;            // SpeechRecognition
  let recorder = null;       // MediaRecorder
  let stream = null;

  function setMicState(state) {
    // state: 'idle' | 'listening' | 'processing'
    listening = state === 'listening';
    micBtn.classList.toggle('recording', state === 'listening');
    micBtn.classList.toggle('processing', state === 'processing');
    micBtn.setAttribute('aria-pressed', String(state === 'listening'));
    const icon = micBtn.querySelector('i');
    icon.className =
      state === 'listening'  ? 'bi bi-stop-fill' :
      state === 'processing' ? 'bi bi-hourglass-split' :
                               'bi bi-mic-fill';
    input.placeholder =
      state === 'listening'  ? 'A ouvir… fala agora' :
      state === 'processing' ? 'A transcrever…' :
                               DEFAULT_PLACEHOLDER;
  }

  function finishVoice() {
    setMicState('idle');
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

    rec.onstart = () => setMicState('listening');

    rec.onresult = (e) => {
      // Reconstrói SEMPRE a partir do índice 0 (evita texto duplicado no Android)
      let transcript = '';
      for (let i = 0; i < e.results.length; i++) {
        transcript += e.results[i][0].transcript;
      }
      setInput((baseText ? baseText + ' ' : '') + transcript.trim());
    };

    rec.onerror = (e) => {
      // Silêncio ou corte automático: ignora e deixa o onend reiniciar
      if (e.error === 'no-speech' || e.error === 'aborted') return;

      // Erro real: para de vez
      wantListening = false;

      const msgs = {
        'not-allowed': 'Permissão do microfone negada. Permite o acesso nas definições do navegador.',
        'service-not-allowed': 'O navegador bloqueou o reconhecimento de voz.',
        'audio-capture': 'Nenhum microfone encontrado.',
        'network': 'Sem ligação à internet (o reconhecimento de voz precisa dela).',
        'language-not-supported': 'Idioma de voz não suportado: ' + CONFIG.VOICE_LANG,
      };
      toast(msgs[e.error] || 'Erro de voz: ' + e.error);

      // Plano B automático
      if (CONFIG.VOICE_MODE === 'auto' && canRecord &&
          ['network', 'service-not-allowed'].includes(e.error)) {
        voiceEngine = 'recorder';
        toast('A usar gravação de áudio como alternativa. Toca no microfone outra vez.');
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
      setMicState('idle');
    }
  }

  /* ---- Motor 2: gravar áudio e transcrever no servidor ---- */
  async function startRecorder() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      toast('Permissão do microfone negada ou microfone indisponível.');
      return;
    }

    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
      .find((m) => window.MediaRecorder.isTypeSupported(m));
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];

    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };

    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
      const type = recorder.mimeType || 'audio/webm';
      recorder = null;
      if (!chunks.length) { finishVoice(); return; }

      setMicState('processing');
      try {
        const fd = new FormData();
        fd.append('audio', new Blob(chunks, { type }), 'voz.' + (type.includes('mp4') ? 'mp4' : 'webm'));
        fd.append('lang', CONFIG.VOICE_LANG);

        const res = await fetch(CONFIG.TRANSCRIBE_URL, { method: 'POST', body: fd });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const text = (data.text || '').trim();
        if (text) setInput((input.value.trim() + ' ' + text).trim());
        else toast('Não consegui perceber o áudio.');
      } catch (err) {
        console.error('[Angie] transcrição falhou:', err);
        toast('Transcrição indisponível no servidor.');
      }
      finishVoice();
    };

    recorder.start();
    setMicState('listening');
  }

  function stopVoice() {
    wantListening = false;
    if (rec) { try { rec.stop(); } catch (_) {} }
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  micBtn.addEventListener('click', () => {
    if (listening) { stopVoice(); return; }

    if (!window.isSecureContext) {
      toast('O microfone só funciona em HTTPS ou em localhost.');
      return;
    }
    if (voiceEngine === 'none') {
      toast('Este navegador não suporta voz. Usa o Chrome ou Edge.');
      return;
    }
    if (voiceEngine === 'speech') startSpeech();
    else startRecorder();
  });

  if (voiceEngine === 'none') micBtn.classList.add('unsupported');

  /* ========= System Info ========= */
  function renderSystemInfo() {
    const list = $('#systemList');
    const rows = [
      ['Navegador', navigator.userAgent],
      ['Plataforma', navigator.userAgentData?.platform || navigator.platform || '—'],
      ['Idioma', navigator.language],
      ['Ecrã', `${screen.width}×${screen.height} @${window.devicePixelRatio}x`],
      ['Janela', `${window.innerWidth}×${window.innerHeight}`],
      ['Núcleos de CPU', navigator.hardwareConcurrency ?? '—'],
      ['Memória (aprox.)', navigator.deviceMemory ? navigator.deviceMemory + ' GB' : '—'],
      ['Ligação', navigator.onLine ? 'Online' : 'Offline'],
      ['Contexto seguro (HTTPS)', window.isSecureContext ? 'Sim' : 'Não'],
      ['Motor de voz', voiceEngine === 'speech' ? 'Reconhecimento do navegador'
                     : voiceEngine === 'recorder' ? 'Gravação + servidor' : 'Indisponível'],
    ];
    list.innerHTML = '';
    rows.forEach(([k, v]) => {
      const row = document.createElement('div');
      row.className = 'info-row';
      const a = document.createElement('span'); a.textContent = k;
      const b = document.createElement('span'); b.textContent = v;
      row.append(a, b);
      list.appendChild(row);
    });
  }

  /* ========= Estado online/offline (sidebar) ========= */
  function updateOnline() {
    const on = navigator.onLine;
    $$('.status-text').forEach((el) => (el.textContent = on ? 'Online' : 'Offline'));
    $$('.dot').forEach((d) => d.classList.toggle('offline', !on));
  }
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();

  // Ajuste inicial da altura do campo
  autoResize();
})();