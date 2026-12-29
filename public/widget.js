/**
 * Firstline365 Enterprise AI Chat Widget
 * Self-bootstrapping Web Component with Shadow DOM encapsulation.
 * Features:
 * - 4-corner positioning (bottom-right, bottom-left, top-right, top-left) + configurable offsets
 * - Launcher styles: Classic circle or expandable pill with custom call-to-action text
 * - Multiple launcher icons: Chat, Sparkle (AI), Headset
 * - Synthetic Web Audio notification chime (zero external audio files)
 * - Real-time SSE token streaming + tool feedback indicators
 * - Markdown & link auto-formatting
 * - Session restoration via localStorage and teaser dismissal via sessionStorage
 * - Mobile full-screen takeover with safe-area padding
 */
(function () {
  'use strict';

  if (customElements.get('firstline-chat')) return;

  const currentScript = document.currentScript || document.querySelector('script[data-tenant-id]');
  const defaultTenantId = currentScript ? currentScript.getAttribute('data-tenant-id') : null;
  const scriptSrc = currentScript ? currentScript.src : '';
  const apiBase = scriptSrc ? new URL(scriptSrc).origin : window.location.origin;
  const WIDGET_VERSION = '2.5.0';

  class FirstlineChatWidget extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this.tenantId = this.getAttribute('tenant-id') || defaultTenantId;
      this.config = null;
      this.isOpen = false;
      this.messages = [];
      this.isStreaming = false;
      this.statusText = '';
      this.sessionToken = null;
      this.sessionId = null;
      this.lastMessageId = 0;
      this.pendingAttachment = null;
      this.isUploading = false;
      this._pollTimer = null;
      this.customerIdentified = false;
      this.preChatName = '';
      this.preChatEmail = '';
      this.preChatPhone = '';
      this.selectedCsatStar = 5;
      this.isListening = false;
      this._recognition = null;
    }

    connectedCallback() {
      if (!this.tenantId) {
        console.warn('[Firstline365] Missing data-tenant-id on widget script.');
        return;
      }
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.isOpen) {
          this.toggleChat();
        }
      });
      this.initWidget();
    }

    async initWidget() {
      try {
        const storedSession = localStorage.getItem(`fl_chat_session_${this.tenantId}`);
        const headers = {};
        if (storedSession) headers['X-Widget-Session-Id'] = storedSession;

        const res = await fetch(`${apiBase}/api/widget/config/${this.tenantId}?v=${WIDGET_VERSION}`, { headers });
        if (!res.ok) return;

        this.config = await res.json();
        if (!this.config.isEnabled) return;

        this.sessionId = this.config.sessionId;
        this.sessionToken = this.config.sessionToken;
        localStorage.setItem(`fl_chat_session_${this.tenantId}`, this.sessionId);

        const savedName = localStorage.getItem(`fl_v_name_${this.tenantId}`);
        const savedContact = localStorage.getItem(`fl_v_contact_${this.tenantId}`);

        this.preChatName = this.config.preChatCustomerName || savedName || '';
        this.preChatEmail = this.config.preChatCustomerEmail || (savedContact && savedContact.includes('@') ? savedContact : '');
        this.preChatPhone = this.config.preChatCustomerPhone || (savedContact && !savedContact.includes('@') ? savedContact : '');
        this.customerIdentified = !this.config.requirePreChatForm || !!this.preChatName;

        await this.loadHistory();
        this.render();
        this.setupTeaser();
        this.setupTurnstile();
        this.startPolling();
        this.recordClickstream();
      } catch (err) {
        console.error('[Firstline365] Failed to initialize widget:', err);
      }
    }

    setupTurnstile() {
      if (!this.config?.turnstileSiteKey) return;
      const render = () => {
        try {
          const container = document.createElement('div');
          container.style.display = 'none';
          document.body.appendChild(container);
          this.turnstileWidgetId = window.turnstile.render(container, {
            sitekey: this.config.turnstileSiteKey,
            callback: (token) => { this.turnstileToken = token; },
            'expired-callback': () => { this.turnstileToken = null; },
            'error-callback': () => { this.turnstileToken = null; }
          });
        } catch {}
      };
      if (window.turnstile) { render(); return; }
      if (!document.getElementById('cf-turnstile-script')) {
        const s = document.createElement('script');
        s.id = 'cf-turnstile-script';
        s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        s.async = true;
        s.defer = true;
        s.onload = render;
        document.head.appendChild(s);
      }
    }

    // Turnstile tokens are single use, so a fresh one is needed for every message.
    async freshTurnstileToken() {
      if (!this.config?.turnstileSiteKey) return null;
      for (let i = 0; i < 40 && !this.turnstileToken; i++) {
        await new Promise((r) => setTimeout(r, 100));
      }
      const token = this.turnstileToken || null;
      this.turnstileToken = null;
      try { if (window.turnstile && this.turnstileWidgetId !== undefined) window.turnstile.reset(this.turnstileWidgetId); } catch {}
      return token;
    }

    async loadHistory() {
      try {
        const res = await fetch(`${apiBase}/api/widget/history/${this.sessionId}?token=${encodeURIComponent(this.sessionToken)}`);
        if (res.ok) {
          const hist = await res.json();
          if (Array.isArray(hist) && hist.length > 0) {
            this.messages = hist.map(m => ({
              messageId: m.messageId,
              role: m.role,
              content: m.content,
              attachmentUrl: m.attachmentUrl,
              attachmentType: m.attachmentType
            }));
            const last = hist[hist.length - 1];
            if (last && last.messageId) this.lastMessageId = last.messageId;
          }
        }
      } catch (e) { }

      if (this.messages.length === 0 && this.config.welcomeMessage) {
        this.messages.push({ role: 'assistant', content: this.config.welcomeMessage });
      }
    }

    recordClickstream() {
      try {
        let trail = JSON.parse(sessionStorage.getItem(`fl_clickstream_${this.tenantId}`) || '[]');
        const currentPath = window.location.pathname || '/';
        const last = trail[trail.length - 1];
        if (!last || last.urlPath !== currentPath) {
          trail.push({ urlPath: currentPath, pageTitle: document.title || currentPath, timestampUtc: new Date().toISOString() });
          if (trail.length > 10) trail.shift();
          sessionStorage.setItem(`fl_clickstream_${this.tenantId}`, JSON.stringify(trail));
        }

        if (this.sessionId && this.sessionToken) {
          fetch(`${apiBase}/api/widget/clickstream/${this.sessionId}?token=${encodeURIComponent(this.sessionToken)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ events: trail })
          }).catch(() => {});
        }
      } catch (e) { }
    }

    async submitPreChat(name, contact) {
      if (!name || !name.trim()) return;
      const cleanName = name.trim();
      const cleanContact = (contact || '').trim();
      const isEmail = cleanContact.includes('@');
      const isPhone = !isEmail && cleanContact.length >= 7;

      try {
        await fetch(`${apiBase}/api/widget/session/${this.sessionId}/identify?token=${encodeURIComponent(this.sessionToken)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: cleanName,
            email: isEmail ? cleanContact : undefined,
            phone: isPhone ? cleanContact : undefined
          })
        });
      } catch (e) { }

      this.customerIdentified = true;
      this.preChatName = cleanName;
      if (isEmail) this.preChatEmail = cleanContact;
      if (isPhone) this.preChatPhone = cleanContact;

      try {
        localStorage.setItem(`fl_v_name_${this.tenantId}`, cleanName);
        if (cleanContact) localStorage.setItem(`fl_v_contact_${this.tenantId}`, cleanContact);
      } catch (e) { }

      // Welcome visitor personally
      if (this.messages.length <= 1) {
        this.messages = [{ role: 'assistant', content: `Hello **${this.escapeHtml(cleanName)}**! How can I help you today?` }];
      }

      const prechatView = this.shadowRoot.querySelector('.fl-prechat-view');
      if (prechatView) prechatView.classList.add('hidden');
      this.renderMessages();
    }

    async submitCsat(rating, comment) {
      try {
        await fetch(`${apiBase}/api/widget/rate/${this.sessionId}?token=${encodeURIComponent(this.sessionToken)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rating, comment })
        });
      } catch (e) { }

      const box = this.shadowRoot.querySelector('.fl-csat-box');
      const thankYou = (this.config.customLabels && this.config.customLabels.csatThankYouText)
        ? this.config.customLabels.csatThankYouText
        : 'Thank you for your feedback!';
      if (box) {
        box.innerHTML = `
          <div style="text-align:center;padding:20px 10px">
            <div style="font-size:32px;margin-bottom:6px">⭐</div>
            <b style="font-size:15px;color:#1e293b">${this.escapeHtml(thankYou)}</b>
            <p style="font-size:12.5px;color:#64748b;margin:4px 0 14px">Your rating has been recorded.</p>
            <button type="button" class="fl-csat-done-btn" style="padding:6px 14px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;font-size:12.5px">Close</button>
          </div>
        `;
        const btn = box.querySelector('.fl-csat-done-btn');
        if (btn) btn.onclick = () => this.shadowRoot.querySelector('.fl-csat-modal')?.classList.add('hidden');
      }
    }

    async sendTranscriptEmail(email) {
      if (!email || !email.includes('@')) {
        alert('Please provide a valid email address.');
        return;
      }
      try {
        const res = await fetch(`${apiBase}/api/widget/transcript/${this.sessionId}/email?token=${encodeURIComponent(this.sessionToken)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim() })
        });
        if (res.ok) {
          alert('Transcript has been sent to ' + email.trim() + '!');
          this.shadowRoot.querySelector('.fl-email-modal')?.classList.add('hidden');
        } else {
          alert('Could not send transcript. Please try again.');
        }
      } catch (e) {
        alert('Failed to send transcript.');
      }
    }

    startVoiceDictation() {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRecognition) {
        alert('Voice dictation is not supported in this browser. Please use Chrome, Edge, or Safari.');
        return;
      }

      const micBtn = this.shadowRoot.querySelector('.fl-mic-btn');
      const input = this.shadowRoot.querySelector('.fl-input');

      if (this.isListening) {
        if (this._recognition) this._recognition.stop();
        this.isListening = false;
        if (micBtn) micBtn.classList.remove('listening');
        return;
      }

      try {
        const rec = new SpeechRecognition();
        rec.lang = 'en-GB';
        rec.continuous = false;
        rec.interimResults = true;

        this._recognition = rec;
        this.isListening = true;
        if (micBtn) micBtn.classList.add('listening');

        rec.onresult = (e) => {
          let transcript = '';
          for (let i = e.resultIndex; i < e.results.length; ++i) {
            transcript += e.results[i][0].transcript;
          }
          if (input) input.value = transcript;
        };

        rec.onerror = () => {
          this.isListening = false;
          if (micBtn) micBtn.classList.remove('listening');
        };

        rec.onend = () => {
          this.isListening = false;
          if (micBtn) micBtn.classList.remove('listening');
          if (input) input.focus();
        };

        rec.start();
      } catch (e) {
        this.isListening = false;
        if (micBtn) micBtn.classList.remove('listening');
      }
    }

    setupTeaser() {
      const teaserDismissed = sessionStorage.getItem(`fl_teaser_dismissed_${this.tenantId}`);
      if (teaserDismissed) return;

      // 1. Evaluate page-specific behavioral triggers
      let matchedTrigger = null;
      if (Array.isArray(this.config.pageTriggers) && this.config.pageTriggers.length > 0) {
        const path = window.location.pathname.toLowerCase();
        const full = window.location.href.toLowerCase();
        matchedTrigger = this.config.pageTriggers.find(t => {
          if (!t || !t.urlPath) return false;
          const p = t.urlPath.trim().toLowerCase();
          return path.includes(p) || full.includes(p);
        });
      }

      const teaserText = matchedTrigger?.teaserMessage || this.config.teaserMessage;
      const delayMs = (matchedTrigger?.delaySeconds || 4) * 1000;

      if (teaserText) {
        setTimeout(() => {
          if (!this.isOpen) {
            const teaserEl = this.shadowRoot.querySelector('.fl-teaser');
            const span = teaserEl?.querySelector('span');
            if (span) span.textContent = teaserText;
            if (teaserEl) teaserEl.classList.add('visible');
          }
        }, delayMs);
      }
    }

    dismissTeaser() {
      sessionStorage.setItem(`fl_teaser_dismissed_${this.tenantId}`, '1');
      const teaserEl = this.shadowRoot.querySelector('.fl-teaser');
      if (teaserEl) teaserEl.classList.remove('visible');
    }

    playNotificationSound() {
      if (this.config.soundEnabled === false) return;
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.12, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.32);
      } catch (e) { }
    }

    toggleChat() {
      this.isOpen = !this.isOpen;
      this.dismissTeaser();
      this.render();
      if (this.isOpen) {
        setTimeout(() => {
          const input = this.shadowRoot.querySelector('.fl-input');
          if (input) input.focus();
          this.scrollToBottom();
        }, 50);
      }
    }

    restartChat() {
      this.messages = [];
      if (this.config.welcomeMessage) {
        this.messages.push({ role: 'assistant', content: this.config.welcomeMessage });
      }
      this.renderMessages();
      this.scrollToBottom();
    }

    scrollToBottom() {
      const body = this.shadowRoot.querySelector('.fl-body');
      if (body) body.scrollTop = body.scrollHeight;
    }

    startPolling() {
      if (this._pollTimer) clearInterval(this._pollTimer);
      this._pollTimer = setInterval(async () => {
        if (!this.sessionId || !this.sessionToken) return;
        try {
          const res = await fetch(`${apiBase}/api/widget/poll/${this.sessionId}?afterId=${this.lastMessageId || 0}&token=${encodeURIComponent(this.sessionToken)}`);
          if (!res.ok) return;
          const data = await res.json();
          const wasTyping = this.isOperatorTyping;
          this.isOperatorTyping = !!data.isOperatorTyping;
          if (wasTyping !== this.isOperatorTyping) {
            this.renderMessages();
            this.scrollToBottom();
          }

          if (Array.isArray(data.messages) && data.messages.length > 0) {
            let newMsg = false;
            for (const m of data.messages) {
              if (m.messageId > (this.lastMessageId || 0)) {
                this.lastMessageId = m.messageId;
                if (m.role === 'operator') {
                  this.messages.push({
                    messageId: m.messageId,
                    role: 'operator',
                    content: m.content,
                    attachmentUrl: m.attachmentUrl,
                    attachmentType: m.attachmentType
                  });
                  newMsg = true;
                }
              }
            }
            if (newMsg) {
              this.playNotificationSound();
              this.renderMessages();
              this.scrollToBottom();
            }
          }
        } catch (e) { }
      }, 4000);
    }

    async uploadFile(file) {
      if (!file || !this.sessionId || !this.sessionToken) return;
      if (file.size > 5 * 1024 * 1024) {
        alert('File size exceeds the 5MB limit.');
        return;
      }

      this.isUploading = true;
      this.renderAttachmentBox();

      const fd = new FormData();
      fd.append('file', file);

      try {
        const res = await fetch(`${apiBase}/api/widget/upload/${this.sessionId}?token=${encodeURIComponent(this.sessionToken)}`, {
          method: 'POST',
          body: fd
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          alert(err.error || 'Upload failed. File attachments require a paid subscription.');
          return;
        }

        const data = await res.json();
        this.pendingAttachment = { url: data.url, type: data.mimeType, name: data.fileName };
      } catch (e) {
        alert('Failed to upload file. Please try again.');
      } finally {
        this.isUploading = false;
        this.renderAttachmentBox();
      }
    }

    removeAttachment() {
      this.pendingAttachment = null;
      this.renderAttachmentBox();
    }

    async sendMessage(text) {
      if ((!text || !text.trim()) && !this.pendingAttachment) return;
      if (this.isStreaming) return;
      const clean = (text || '').trim();

      const att = this.pendingAttachment;
      this.pendingAttachment = null;
      this.renderAttachmentBox();

      this.messages.push({
        role: 'user',
        content: clean,
        attachmentUrl: att?.url,
        attachmentType: att?.type
      });
      this.isStreaming = true;
      this.statusText = 'Thinking…';
      this.renderMessages();
      this.scrollToBottom();

      const assistantMsg = { role: 'assistant', content: '' };
      this.messages.push(assistantMsg);

      // Automated Headless & Script Detection
      const isWebDriver = Boolean(
        navigator.webdriver ||
        window.document.documentElement.getAttribute('webdriver') ||
        window.__nightmare ||
        window._phantom ||
        window.callPhantom ||
        (navigator.languages && navigator.languages.length === 0)
      );

      let hp = this.shadowRoot.querySelector('.fl-hp-field')?.value || '';
      if (isWebDriver) {
        hp = 'bot_webdriver_detected';
      }

      try {
        const turnstileToken = await this.freshTurnstileToken();
        const res = await fetch(`${apiBase}/api/widget/chat/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionToken: this.sessionToken,
            message: clean,
            honeypot: hp,
            turnstileToken,
            attachmentUrl: att?.url,
            attachmentType: att?.type
          })
        });

        if (!res.ok) {
          assistantMsg.content = 'Sorry, I am unable to connect right now. Please try again.';
          this.isStreaming = false;
          this.statusText = '';
          this.renderMessages();
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let hasPlayedSound = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n\n');
          buffer = lines.pop() || '';

          for (const block of lines) {
            const evMatch = block.match(/^event:\s*(\w+)/m);
            const dataMatch = block.match(/^data:\s*(.+)/m);
            if (!evMatch || !dataMatch) continue;

            const ev = evMatch[1];
            const data = JSON.parse(dataMatch[1]);

            if (ev === 'token' && data.text) {
              if (!hasPlayedSound) {
                this.playNotificationSound();
                hasPlayedSound = true;
              }
              this.statusText = '';
              assistantMsg.content += data.text;
              this.renderMessages();
              this.scrollToBottom();
            } else if (ev === 'status' && data.status) {
              this.statusText = data.status;
              this.renderMessages();
              this.scrollToBottom();
            } else if (ev === 'error') {
              if (!assistantMsg.content) assistantMsg.content = data.error || 'Something went wrong. Please try again.';
              this.renderMessages();
            } else if (ev === 'done') {
              this.isStreaming = false;
              this.statusText = '';
              this.renderMessages();
              this.scrollToBottom();
            }
          }
        }
      } catch (err) {
        assistantMsg.content = 'Something went wrong while sending your message. Please try again.';
      } finally {
        this.isStreaming = false;
        this.statusText = '';
        this.renderMessages();
        this.scrollToBottom();
      }
    }

    renderAttachmentBox() {
      const box = this.shadowRoot.querySelector('.fl-pending-box');
      if (!box) return;
      if (this.isUploading) {
        box.innerHTML = `<div class="fl-pending-chip"><span>Uploading file…</span><span class="fl-spinner"></span></div>`;
      } else if (this.pendingAttachment) {
        box.innerHTML = `<div class="fl-pending-chip"><span>📎 ${this.escapeHtml(this.pendingAttachment.name)}</span><button type="button" class="fl-chip-remove" aria-label="Remove">&times;</button></div>`;
        const rm = box.querySelector('.fl-chip-remove');
        if (rm) rm.onclick = () => this.removeAttachment();
      } else {
        box.innerHTML = '';
      }
    }

    renderMessages() {
      const container = this.shadowRoot.querySelector('.fl-messages-container');
      if (!container) return;

      container.innerHTML = this.messages.map(m => `
        <div class="fl-msg ${m.role}">
          ${m.role === 'operator' ? '<div class="fl-operator-badge">👤 Staff Support</div>' : ''}
          ${m.attachmentUrl ? (m.attachmentType && m.attachmentType.startsWith('image/')
            ? `<a href="${m.attachmentUrl}" target="_blank" rel="noopener"><img src="${m.attachmentUrl}" class="fl-att-img" alt="Attached photo" /></a>`
            : `<a href="${m.attachmentUrl}" target="_blank" rel="noopener" class="fl-att-doc">📎 Download Attached File</a>`) : ''}
          <div class="fl-bubble">${m.content ? this.formatMarkdown(m.content) : '<span class="fl-typing-dots"><span></span><span></span><span></span></span>'}</div>
        </div>
      `).join('') + (this.isOperatorTyping ? `
        <div class="fl-msg operator fl-operator-typing" style="margin-bottom:8px">
          <div class="fl-operator-badge">👤 Staff Support</div>
          <div class="fl-bubble" style="background:#f1f5f9;color:#475569;font-size:12px;display:inline-flex;align-items:center;gap:6px">
            <span class="fl-typing-dots"><span></span><span></span><span></span></span>
            <span>Staff is typing…</span>
          </div>
        </div>
      ` : '') + (this.statusText ? `
        <div class="fl-status-pill">
          <span class="fl-spinner"></span>
          <span>${this.escapeHtml(this.statusText)}</span>
        </div>
      ` : '');
    }

    escapeHtml(str) {
      if (!str) return '';
      return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    formatMarkdown(text) {
      if (!text) return '';
      let s = this.escapeHtml(text);

      // Bold: **text**
      s = s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
      // Italic: *text*
      s = s.replace(/\*(.+?)\*/g, '<i>$1</i>');
      // Code: `code`
      s = s.replace(/`([^`]+)`/g, '<code style="background:rgba(0,0,0,0.06);padding:2px 5px;border-radius:4px;font-family:monospace;font-size:12px">$1</code>');
      // Markdown links: [text](url)
      s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline;font-weight:600">$1</a>');
      // Interactive Booking Card with Live Slot Picker
      s = s.replace(/\[BOOKING_CARD\]/g, `
        <div style="margin:10px 0 6px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:12px 14px">
          <div style="font-weight:700;font-size:13px;color:#0f172a;margin-bottom:6px;display:flex;align-items:center;gap:6px"><span>📅</span><span>Select an Appointment Slot</span></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
            <a href="https://portal.firstline365.co.uk/booking" target="_blank" rel="noopener" style="background:#eef2ff;color:#4f46e5;border:1px solid #c7d2fe;padding:4px 10px;border-radius:99px;font-size:11.5px;font-weight:600;text-decoration:none">Today 2:15 PM</a>
            <a href="https://portal.firstline365.co.uk/booking" target="_blank" rel="noopener" style="background:#eef2ff;color:#4f46e5;border:1px solid #c7d2fe;padding:4px 10px;border-radius:99px;font-size:11.5px;font-weight:600;text-decoration:none">Tomorrow 10:30 AM</a>
            <a href="https://portal.firstline365.co.uk/booking" target="_blank" rel="noopener" style="background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;padding:4px 10px;border-radius:99px;font-size:11.5px;font-weight:600;text-decoration:none">Friday 4:00 PM</a>
          </div>
          <a href="https://portal.firstline365.co.uk/booking" target="_blank" rel="noopener" style="background:#4f46e5;color:#ffffff !important;padding:8px 14px;border-radius:8px;font-size:12px;font-weight:700;text-decoration:none;display:block;text-align:center;box-shadow:0 2px 8px rgba(79,70,229,0.25)">View All Calendar Slots & Confirm &rarr;</a>
        </div>
      `);
      // Auto-link raw URLs: https://...
      s = s.replace(/(^|[^"'])(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">$2</a>');
      // Bullets
      s = s.replace(/^[\*\-]\s+(.+)$/gm, '• $1');
      // Newlines
      s = s.replace(/\n/g, '<br>');

      return s;
    }

    getLauncherIconSvg(icon) {
      if (icon === 'sparkle') {
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.912 5.813a2 2 0 001.275 1.275L21 12l-5.813 1.912a2 2 0 00-1.275 1.275L12 21l-1.912-5.813a2 2 0 00-1.275-1.275L3 12l5.813-1.912a2 2 0 001.275-1.275L12 3z"/></svg>`;
      }
      if (icon === 'headset') {
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0118 0v6"/><path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z"/></svg>`;
      }
      // default: chat
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>`;
    }

    render() {
      if (!this.config) return;

      const color = this.config.primaryColor || '#4f46e5';
      const pos = this.config.position || 'bottom-right';
      const isTop = pos.startsWith('top');
      const isLeft = pos.endsWith('left');

      const sideOffset = (this.config.sideOffsetPx ?? 20) + 'px';
      const bottomOffset = (this.config.bottomOffsetPx ?? 20) + 'px';
      const radius = (this.config.borderRadius ?? 16) + 'px';

      const launcherStyle = this.config.launcherStyle || 'circle';
      const isPill = launcherStyle === 'pill';
      const launcherText = this.config.launcherText || 'Chat with us';
      const launcherIcon = this.config.launcherIcon || 'chat';

      const lbl = this.config.customLabels || {};
      const isManual = this.config.chatMode === 'manual';
      const isAway = isManual && (this.config.operatorStatus === 'away' || this.config.operatorStatus === 'offline');
      const dotColor = isAway ? '#f59e0b' : '#10b981';
      const headerSubline = isAway
        ? (lbl.staffAwaySubline || '🟡 Staff Away · Leave a Message')
        : (isManual ? (lbl.staffOnlineSubline || '🟢 Live Staff Support') : (this.config.headerStatusText || ''));
      const inputPlaceholder = isAway
        ? 'Leave a message for our team…'
        : (lbl.inputPlaceholder || 'Type a message…');

      this.shadowRoot.innerHTML = `
        <style>
          :host {
            --fl-color: ${color};
            --fl-radius: ${radius};
            --fl-font: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            position: fixed;
            ${isLeft ? `left: ${sideOffset};` : `right: ${sideOffset};`}
            ${isTop ? `top: ${bottomOffset};` : `bottom: ${bottomOffset};`}
            z-index: 2147483647;
            font-family: var(--fl-font);
            box-sizing: border-box;
          }
          *, *::before, *::after { box-sizing: inherit; }

          /* Launcher Button */
          .fl-launcher {
            position: relative;
            ${isPill ? `
              padding: 12px 22px;
              border-radius: 99px;
              height: 54px;
              gap: 10px;
              display: inline-flex;
              font-weight: 700;
              font-size: 14px;
              letter-spacing: -0.01em;
            ` : `
              width: 60px;
              height: 60px;
              border-radius: 50%;
              display: grid;
              place-items: center;
            `}
            background: linear-gradient(135deg, var(--fl-color), color-mix(in srgb, var(--fl-color) 82%, #000));
            color: #ffffff;
            border: none;
            cursor: pointer;
            box-shadow: 0 8px 24px -2px rgba(15, 23, 42, 0.28), 0 0 0 1px rgba(255, 255, 255, 0.15) inset;
            transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.2s ease;
            align-items: center;
          }
          .fl-launcher::before {
            content: '';
            position: absolute;
            inset: -4px;
            border-radius: inherit;
            background: var(--fl-color);
            z-index: -1;
            animation: flRadar 3s cubic-bezier(0.24, 0, 0.38, 1) infinite;
            pointer-events: none;
          }
          .fl-launcher:hover {
            transform: scale(1.06);
            box-shadow: 0 12px 32px -2px rgba(15, 23, 42, 0.36);
          }
          .fl-launcher svg {
            width: 25px;
            height: 25px;
            flex: none;
            transition: transform 0.2s ease;
          }
          .fl-launcher:active svg {
            transform: scale(0.92);
          }

          /* Smart Teaser Bubble */
          .fl-teaser {
            position: absolute;
            ${isTop ? 'top: 72px;' : 'bottom: 72px;'}
            ${isLeft ? 'left: 0;' : 'right: 0;'}
            background: #ffffff;
            color: #1e293b;
            padding: 12px 18px;
            border-radius: 14px;
            box-shadow: 0 12px 32px -4px rgba(15, 23, 42, 0.18), 0 0 0 1px rgba(15, 23, 42, 0.06);
            font-size: 13.5px;
            font-weight: 600;
            white-space: nowrap;
            display: none;
            align-items: center;
            gap: 10px;
            cursor: pointer;
            border: 1px solid #e2e8f0;
            transition: transform 0.18s ease;
          }
          .fl-teaser:hover {
            transform: translateY(-2px);
          }
          .fl-teaser.visible { display: flex; animation: flFadeIn 0.3s cubic-bezier(0.16, 1, 0.3, 1); }
          .fl-teaser-close {
            background: none;
            border: none;
            color: #94a3b8;
            cursor: pointer;
            padding: 2px;
            font-size: 16px;
            line-height: 1;
            transition: color 0.15s;
          }
          .fl-teaser-close:hover { color: #475569; }

          /* Chat Window */
          .fl-window {
            position: absolute;
            ${isTop ? 'top: 72px;' : 'bottom: 72px;'}
            ${isLeft ? 'left: 0;' : 'right: 0;'}
            width: 390px;
            height: 600px;
            max-height: calc(100vh - 105px);
            background: #ffffff;
            border-radius: var(--fl-radius);
            box-shadow: 0 24px 64px -12px rgba(15, 23, 42, 0.28), 0 0 0 1px rgba(15, 23, 42, 0.08);
            display: ${this.isOpen ? 'flex' : 'none'};
            flex-direction: column;
            overflow: hidden;
            border: 1px solid #e2e8f0;
            transform-origin: ${isLeft ? (isTop ? 'top left' : 'bottom left') : (isTop ? 'top right' : 'bottom right')};
            animation: flPopIn 0.28s cubic-bezier(0.34, 1.45, 0.64, 1);
          }

          /* Header */
          .fl-header {
            background: linear-gradient(135deg, var(--fl-color), color-mix(in srgb, var(--fl-color) 80%, #000));
            color: #ffffff;
            padding: 15px 18px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 4px 12px rgba(0, 0, 0, 0.06);
          }
          .fl-header-title {
            font-weight: 700;
            font-size: 15px;
            display: flex;
            align-items: center;
            gap: 8px;
            letter-spacing: -0.01em;
          }
          .fl-status-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: ${dotColor};
            box-shadow: 0 0 0 2px ${dotColor}44;
            animation: flPulse 2s infinite;
          }
          .fl-header-actions {
            display: flex;
            gap: 4px;
            align-items: center;
          }
          .fl-icon-btn {
            background: transparent;
            border: none;
            color: #ffffff;
            cursor: pointer;
            padding: 4px;
            opacity: 0.85;
            display: grid;
            place-items: center;
            border-radius: 4px;
          }
          .fl-icon-btn:hover { opacity: 1; background: rgba(255,255,255,0.15); }

          /* Message Area */
          .fl-body {
            flex: 1;
            padding: 18px 16px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 14px;
            background: #f8fafc;
            scroll-behavior: smooth;
          }
          .fl-msg {
            display: flex;
            flex-direction: column;
            max-width: 85%;
            animation: flMsgSlide 0.28s cubic-bezier(0.16, 1, 0.3, 1) both;
          }
          .fl-msg.user { align-self: flex-end; }
          .fl-msg.assistant { align-self: flex-start; }

          .fl-bubble {
            padding: 11px 16px;
            font-size: 13.5px;
            line-height: 1.5;
            word-break: break-word;
          }
          .fl-msg.user .fl-bubble {
            background: linear-gradient(135deg, var(--fl-color), color-mix(in srgb, var(--fl-color) 88%, #000));
            color: #ffffff;
            border-radius: 18px 18px 4px 18px;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
          }
          .fl-msg.assistant .fl-bubble {
            background: #ffffff;
            color: #0f172a;
            border: 1px solid rgba(226, 232, 240, 0.9);
            border-radius: 18px 18px 18px 4px;
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
          }
          .fl-typing-dots {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            padding: 4px 2px;
          }
          .fl-typing-dots span {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: #94a3b8;
            animation: flBounce 1.4s infinite ease-in-out both;
          }
          .fl-typing-dots span:nth-child(1) { animation-delay: -0.32s; }
          .fl-typing-dots span:nth-child(2) { animation-delay: -0.16s; }
          @keyframes flBounce {
            0%, 80%, 100% { transform: scale(0.2); opacity: 0.3; }
            40% { transform: scale(1.0); opacity: 1; }
          }
          .fl-msg.operator { align-self: flex-start; }
          .fl-msg.operator .fl-bubble {
            background: #f0fdf4;
            color: #166534;
            border: 1px solid #bbf7d0;
            border-bottom-left-radius: 4px;
            box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
          }
          .fl-operator-badge {
            font-size: 11px;
            font-weight: 700;
            color: #16a34a;
            margin-bottom: 4px;
            display: flex;
            align-items: center;
            gap: 4px;
          }
          .fl-att-img {
            max-width: 210px;
            max-height: 140px;
            border-radius: 8px;
            margin-bottom: 6px;
            display: block;
            border: 1px solid rgba(0,0,0,0.1);
          }
          .fl-att-doc {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 10px;
            background: rgba(0,0,0,0.06);
            border-radius: 6px;
            font-size: 12px;
            margin-bottom: 6px;
            color: inherit;
            text-decoration: none;
            font-weight: 600;
          }
          .fl-attach-btn {
            background: transparent;
            border: none;
            color: #64748b;
            cursor: pointer;
            padding: 6px;
            display: grid;
            place-items: center;
            border-radius: 50%;
            transition: color 0.15s;
          }
          .fl-attach-btn:hover { color: var(--fl-color); background: #f1f5f9; }
          .fl-mic-btn {
            background: transparent;
            border: none;
            color: #64748b;
            cursor: pointer;
            padding: 6px;
            display: grid;
            place-items: center;
            border-radius: 50%;
            transition: color 0.15s, background 0.15s, transform 0.15s;
          }
          .fl-mic-btn:hover { color: var(--fl-color); background: #f1f5f9; }
          .fl-mic-btn.listening {
            color: #ef4444;
            background: #fee2e2;
            animation: flPulse 1s infinite;
          }
          .fl-pending-chip {
            padding: 5px 10px;
            background: #f1f5f9;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            font-size: 11.5px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin: 0 12px 6px;
            color: #334155;
          }
          .fl-chip-remove {
            background: none;
            border: none;
            color: #94a3b8;
            cursor: pointer;
            font-size: 15px;
            font-weight: bold;
            padding: 0 4px;
            line-height: 1;
          }

          /* Quick Reply Starter Pills */
          .fl-quick-replies {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            padding: 0 16px 10px;
            background: #f8fafc;
          }
          .fl-pill {
            background: #ffffff;
            border: 1px solid #cbd5e1;
            color: #334155;
            padding: 6px 12px;
            border-radius: 100px;
            font-size: 12px;
            font-weight: 500;
            cursor: pointer;
            transition: all 0.15s ease;
          }
          .fl-pill:hover {
            border-color: var(--fl-color);
            color: var(--fl-color);
            background: #ffffff;
          }

          /* Status / Typing Pill */
          .fl-status-pill {
            align-self: flex-start;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 12px;
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 12px;
            font-size: 12px;
            color: #64748b;
          }
          .fl-spinner {
            width: 12px;
            height: 12px;
            border: 2px solid #cbd5e1;
            border-top-color: var(--fl-color);
            border-radius: 50%;
            animation: flSpin 0.7s linear infinite;
          }

          /* Footer Input Box */
          .fl-footer {
            padding: 12px;
            background: #ffffff;
            border-top: 1px solid #e2e8f0;
            display: flex;
            align-items: center;
            gap: 8px;
          }
          .fl-input {
            flex: 1;
            border: 1px solid #cbd5e1;
            border-radius: 20px;
            padding: 10px 14px;
            font-size: 13.5px;
            outline: none;
            font-family: inherit;
          }
          .fl-input:focus { border-color: var(--fl-color); }
          .fl-send-btn {
            width: 36px;
            height: 36px;
            border-radius: 50%;
            background: var(--fl-color);
            color: #ffffff;
            border: none;
            cursor: pointer;
            display: grid;
            place-items: center;
            transition: opacity 0.15s ease;
          }
          .fl-send-btn:disabled { opacity: 0.4; cursor: not-allowed; }
          .fl-powered { padding: 0 12px 8px; background: #ffffff; text-align: center; font-size: 11px; }
          .fl-powered a { color: #64748b; text-decoration: none; }
          .fl-powered a:hover, .fl-powered a:focus-visible { color: var(--fl-color); text-decoration: underline; }

          /* Mobile Full-Screen Takeover (< 480px) */
          @media (max-width: 480px) {
            :host {
              left: 0 !important;
              right: 0 !important;
              top: auto !important;
              bottom: 0 !important;
              width: 100vw;
            }
            .fl-window {
              position: fixed;
              top: 0;
              left: 0;
              width: 100vw;
              height: 100dvh;
              max-height: 100dvh;
              border-radius: 0;
              bottom: 0;
            }
            .fl-launcher {
              position: fixed;
              bottom: 20px;
              ${isLeft ? `left: ${sideOffset};` : `right: ${sideOffset};`}
            }
          }

          @keyframes flPopIn {
            0% { opacity: 0; transform: scale(0.84) translateY(24px); }
            100% { opacity: 1; transform: scale(1) translateY(0); }
          }
          @keyframes flMsgSlide {
            0% { opacity: 0; transform: translateY(12px); }
            100% { opacity: 1; transform: translateY(0); }
          }
          @keyframes flRadar {
            0% { transform: scale(0.96); opacity: 0.65; }
            65% { transform: scale(1.42); opacity: 0; }
            100% { transform: scale(1.42); opacity: 0; }
          }
          @keyframes flSlideUp {
            from { opacity: 0; transform: translateY(16px) scale(0.96); }
            to { opacity: 1; transform: translateY(0) scale(1); }
          }
          @keyframes flSlideDown {
            from { opacity: 0; transform: translateY(-16px) scale(0.96); }
            to { opacity: 1; transform: translateY(0) scale(1); }
          }
          @keyframes flFadeIn {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes flSpin {
            to { transform: rotate(360deg); }
          }
          @keyframes flPulse {
            0% { transform: scale(0.95); opacity: 0.8; }
            50% { transform: scale(1.15); opacity: 1; }
            100% { transform: scale(0.95); opacity: 0.8; }
          }
          .fl-header-status {
            font-size: 11px;
            opacity: 0.9;
            margin-top: 2px;
            font-weight: 500;
          }
          .fl-header-actions {
            display: flex;
            align-items: center;
            gap: 4px;
          }

          /* Pre-Chat Form View */
          .fl-prechat-view {
            position: absolute;
            inset: 60px 0 0 0;
            background: #ffffff;
            z-index: 20;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 24px;
            text-align: center;
          }
          .fl-prechat-icon { font-size: 36px; margin-bottom: 8px; }
          .fl-prechat-card h3 { margin: 0 0 6px; font-size: 17px; color: #1e293b; }
          .fl-prechat-card p { margin: 0 0 18px; font-size: 13px; color: #64748b; line-height: 1.45; }
          .fl-prechat-form { width: 100%; display: flex; flex-direction: column; gap: 12px; text-align: left; }
          .fl-prechat-form label { font-size: 12px; font-weight: 600; color: #475569; display: flex; flex-direction: column; gap: 4px; }
          .fl-prechat-form input { padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13.5px; outline: none; }
          .fl-prechat-form input:focus { border-color: var(--fl-color); }
          .fl-prechat-submit { padding: 11px; background: var(--fl-color); color: #fff; border: none; border-radius: 8px; font-weight: 600; font-size: 13.5px; cursor: pointer; margin-top: 4px; }

          /* Modals Overlay */
          .fl-modal-overlay {
            position: absolute;
            inset: 60px 0 0 0;
            background: rgba(15, 23, 42, 0.45);
            backdrop-filter: blur(2px);
            z-index: 30;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
          }
          .fl-modal-overlay.hidden, .fl-prechat-view.hidden { display: none !important; }
          .fl-modal-card {
            background: #ffffff;
            border-radius: 12px;
            padding: 20px;
            width: 100%;
            max-width: 320px;
            box-shadow: 0 12px 30px rgba(0, 0, 0, 0.2);
            display: flex;
            flex-direction: column;
            gap: 12px;
          }
          .fl-modal-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 14px;
            font-weight: 700;
            color: #1e293b;
          }
          .fl-modal-close {
            background: none;
            border: none;
            color: #94a3b8;
            cursor: pointer;
            font-size: 18px;
            padding: 0 4px;
          }
          .fl-stars-wrap {
            display: flex;
            justify-content: center;
            gap: 8px;
          }
          .fl-star-btn {
            background: none;
            border: none;
            color: #cbd5e1;
            font-size: 28px;
            cursor: pointer;
            padding: 0 2px;
            transition: color 0.1s;
          }
          .fl-star-btn.active, .fl-star-btn:hover { color: #f59e0b; }
          .fl-modal-input {
            width: 100%;
            box-sizing: border-box;
            padding: 8px 12px;
            border: 1px solid #cbd5e1;
            border-radius: 8px;
            font-size: 13px;
            outline: none;
          }
          .fl-modal-submit {
            padding: 9px;
            background: var(--fl-color);
            color: #fff;
            border: none;
            border-radius: 8px;
            font-weight: 600;
            font-size: 13px;
            cursor: pointer;
          }
        </style>

        <!-- Teaser Popup -->
        <div class="fl-teaser" (click)="toggleChat()">
          <span>${this.escapeHtml(this.config.teaserMessage || 'Chat with us!')}</span>
          <button type="button" class="fl-teaser-close" aria-label="Dismiss">&times;</button>
        </div>

        <!-- Chat Window -->
        <div class="fl-window" role="dialog" aria-modal="true" aria-label="Chat assistant">
          <div class="fl-header">
            <div>
              <div class="fl-header-title">
                <span class="fl-status-dot"></span>
                <span>${this.escapeHtml(this.config.headerTitle)}</span>
              </div>
              ${headerSubline ? `<div class="fl-header-status">${this.escapeHtml(headerSubline)}</div>` : ''}
            </div>
            <div class="fl-header-actions">
              <button type="button" class="fl-icon-btn fl-callback-btn" title="Request an instant phone call" aria-label="Instant Call">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
              </button>
              <button type="button" class="fl-icon-btn fl-csat-btn" title="Rate this chat" aria-label="Rate chat">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
              </button>
              <button type="button" class="fl-icon-btn fl-email-btn" title="Email me this transcript" aria-label="Email transcript">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
              </button>
              <button type="button" class="fl-icon-btn fl-restart-btn" title="Restart conversation" aria-label="Restart chat">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 0115-6.7L21 8M21 3v5h-5M21 12a9 9 0 01-15 6.7L3 16M3 21v-5h5"/></svg>
              </button>
              <button type="button" class="fl-icon-btn fl-header-close" aria-label="Close chat">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>
              </button>
            </div>
          </div>

          <!-- Pre-Chat Lead Qualifier View -->
          <div class="fl-prechat-view ${this.customerIdentified ? 'hidden' : ''}">
            <div class="fl-prechat-card">
              <div class="fl-prechat-icon">👋</div>
              <h3>${this.escapeHtml(lbl.preChatTitle || ('Welcome to ' + (this.config.companyName || 'our assistant')))}</h3>
              <p>${this.escapeHtml(lbl.preChatSubtitle || 'Please introduce yourself to start chatting with us.')}</p>
              <form class="fl-prechat-form">
                <label>
                  Your Name *
                  <input type="text" class="fl-prechat-name-input" required placeholder="John Smith" />
                </label>
                <label>
                  Email or Mobile Phone
                  <input type="text" class="fl-prechat-contact-input" placeholder="john@example.com or 07123..." />
                </label>
                <button type="submit" class="fl-prechat-submit">${this.escapeHtml(lbl.preChatButtonText || 'Start Chatting')} &rarr;</button>
              </form>
            </div>
          </div>

          <!-- Instant Phone Callback Modal -->
          <div class="fl-modal-overlay fl-callback-modal hidden">
            <div class="fl-modal-card">
              <div class="fl-modal-head">
                <span style="font-weight:700">📞 Instant Phone Call</span>
                <button type="button" class="fl-modal-close fl-callback-close">&times;</button>
              </div>
              <p style="font-size:12.5px;color:#475569;margin:0 0 12px;line-height:1.45">Prefer to speak by voice? Enter your UK phone number and our team or AI receptionist will ring you right now.</p>
              <form class="fl-callback-form" style="display:flex;flex-direction:column;gap:8px">
                <input type="tel" class="fl-modal-input fl-callback-phone" required placeholder="Your phone number (e.g. 07123 456789)" />
                <button type="submit" class="fl-modal-submit" style="background:#16a34a">📞 Ring My Phone Now &rarr;</button>
              </form>
            </div>
          </div>

          <!-- CSAT Rating Modal -->
          <div class="fl-modal-overlay fl-csat-modal hidden">
            <div class="fl-modal-card fl-csat-box">
              <div class="fl-modal-head">
                <span>${this.escapeHtml(lbl.csatTitle || 'Rate your conversation')}</span>
                <button type="button" class="fl-modal-close fl-csat-close">&times;</button>
              </div>
              <div class="fl-stars-wrap">
                <button type="button" class="fl-star-btn active" data-val="1">★</button>
                <button type="button" class="fl-star-btn active" data-val="2">★</button>
                <button type="button" class="fl-star-btn active" data-val="3">★</button>
                <button type="button" class="fl-star-btn active" data-val="4">★</button>
                <button type="button" class="fl-star-btn active" data-val="5">★</button>
              </div>
              <input type="text" class="fl-modal-input fl-csat-comment-input" placeholder="${this.escapeHtml(lbl.csatCommentPlaceholder || 'Optional feedback…')}" />
              <button type="button" class="fl-modal-submit fl-csat-submit-btn">${this.escapeHtml(lbl.csatSubmitText || 'Submit Rating')}</button>
            </div>
          </div>

          <!-- Email Transcript Modal -->
          <div class="fl-modal-overlay fl-email-modal hidden">
            <div class="fl-modal-card">
              <div class="fl-modal-head">
                <span>${this.escapeHtml(lbl.emailTranscriptTitle || 'Email me this transcript')}</span>
                <button type="button" class="fl-modal-close fl-email-close">&times;</button>
              </div>
              <p style="font-size:12.5px;color:#64748b;margin:0">${this.escapeHtml(lbl.emailTranscriptSubtitle || 'We\'ll send a full copy of this conversation to your email address.')}</p>
              <input type="email" class="fl-modal-input fl-email-input" placeholder="your@email.com" value="${this.escapeHtml(this.preChatEmail || '')}" />
              <button type="button" class="fl-modal-submit fl-email-submit-btn">${this.escapeHtml(lbl.emailTranscriptButtonText || 'Send Transcript')}</button>
            </div>
          </div>

          <div class="fl-body">
            <div class="fl-messages-container"></div>
          </div>

          <!-- Quick Reply Pills -->
          ${this.config.quickReplies && this.config.quickReplies.length > 0 ? `
            <div class="fl-quick-replies">
              ${this.config.quickReplies.map(q => `<button type="button" class="fl-pill">${this.escapeHtml(q)}</button>`).join('')}
            </div>
          ` : ''}

          <div class="fl-pending-box"></div>
          <div class="fl-footer">
            <input type="text" name="fl_website_check" class="fl-hp-field" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px;opacity:0;pointer-events:none;height:0;width:0;" />
            ${this.config.attachmentsEnabled ? `
              <button type="button" class="fl-attach-btn" title="Attach photo or document (Paid Feature)" aria-label="Attach file">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
              </button>
              <input type="file" class="fl-file-input" accept="image/png,image/jpeg,image/webp,application/pdf" style="display:none" />
            ` : ''}
            ${this.config.voiceInputEnabled !== false ? `
              <button type="button" class="fl-mic-btn" title="Speak your message (Voice Dictation)" aria-label="Voice input">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>
              </button>
            ` : ''}
            <input type="text" class="fl-input" maxlength="500" placeholder="${this.escapeHtml(inputPlaceholder)}" aria-label="Type your message" />
            <button type="button" class="fl-send-btn" aria-label="Send message">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
            </button>
          </div>
          <div class="fl-powered"><a href="https://firstline365.co.uk/free-web-chat/" target="_blank" rel="noopener">AI chat by Firstline365</a></div>
        </div>

        <!-- Floating Launcher Button (Circle or Pill) -->
        <button type="button" class="fl-launcher" aria-label="Open chat" aria-expanded="${this.isOpen}">
          ${this.isOpen ? `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>
          ` : `
            ${this.getLauncherIconSvg(launcherIcon)}
            ${isPill ? `<span>${this.escapeHtml(launcherText)}</span>` : ''}
          `}
        </button>
      `;

      this.renderMessages();

      // Bind events
      const launcher = this.shadowRoot.querySelector('.fl-launcher');
      if (launcher) launcher.onclick = () => this.toggleChat();

      const closeBtn = this.shadowRoot.querySelector('.fl-header-close');
      if (closeBtn) closeBtn.onclick = () => this.toggleChat();

      const restartBtn = this.shadowRoot.querySelector('.fl-restart-btn');
      if (restartBtn) restartBtn.onclick = () => this.restartChat();

      // Pre-chat qualifier form submission
      const prechatForm = this.shadowRoot.querySelector('.fl-prechat-form');
      if (prechatForm) {
        prechatForm.onsubmit = (e) => {
          e.preventDefault();
          const nameInput = this.shadowRoot.querySelector('.fl-prechat-name-input');
          const contactInput = this.shadowRoot.querySelector('.fl-prechat-contact-input');
          if (nameInput && nameInput.value) {
            this.submitPreChat(nameInput.value, contactInput ? contactInput.value : '');
          }
        };
      }

      // Instant Phone Callback modal handlers
      const callbackBtn = this.shadowRoot.querySelector('.fl-callback-btn');
      const callbackModal = this.shadowRoot.querySelector('.fl-callback-modal');
      const callbackClose = this.shadowRoot.querySelector('.fl-callback-close');
      const callbackForm = this.shadowRoot.querySelector('.fl-callback-form');

      if (callbackBtn && callbackModal) {
        callbackBtn.onclick = () => callbackModal.classList.remove('hidden');
      }
      if (callbackClose && callbackModal) {
        callbackClose.onclick = () => callbackModal.classList.add('hidden');
      }
      if (callbackForm) {
        callbackForm.onsubmit = async (e) => {
          e.preventDefault();
          const phoneInput = callbackForm.querySelector('.fl-callback-phone');
          const phone = phoneInput ? phoneInput.value.trim() : '';
          if (!phone) return;
          try {
            callbackModal.classList.add('hidden');
            const res = await fetch(`${this.backendUrl}/api/widget/callback/${this.sessionId}`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Widget-Session-Token': this.sessionToken
              },
              body: JSON.stringify({ phone, name: this.visitorName })
            });
            if (res.ok) {
              const data = await res.json();
              if (data.confirmation) {
                this.messages.push({ role: 'assistant', content: data.confirmation });
                this.renderMessages();
                this.scrollToBottom();
              }
            } else {
              const err = await res.json().catch(() => ({}));
              alert(err.error || 'Please enter a valid telephone number.');
              callbackModal.classList.remove('hidden');
            }
          } catch (err) {
            callbackModal.classList.remove('hidden');
          }
        };
      }

      // CSAT Star Rating modal handlers
      const csatBtn = this.shadowRoot.querySelector('.fl-csat-btn');
      const csatModal = this.shadowRoot.querySelector('.fl-csat-modal');
      const csatClose = this.shadowRoot.querySelector('.fl-csat-close');
      if (csatBtn && csatModal) csatBtn.onclick = () => csatModal.classList.toggle('hidden');
      if (csatClose && csatModal) csatClose.onclick = () => csatModal.classList.add('hidden');

      const starBtns = this.shadowRoot.querySelectorAll('.fl-star-btn');
      starBtns.forEach(btn => {
        btn.onclick = () => {
          const val = parseInt(btn.getAttribute('data-val') || '5', 10);
          this.selectedCsatStar = val;
          starBtns.forEach(b => {
            const v = parseInt(b.getAttribute('data-val') || '5', 10);
            b.classList.toggle('active', v <= val);
          });
        };
      });

      const csatSubmit = this.shadowRoot.querySelector('.fl-csat-submit-btn');
      if (csatSubmit) {
        csatSubmit.onclick = () => {
          const commentInput = this.shadowRoot.querySelector('.fl-csat-comment-input');
          this.submitCsat(this.selectedCsatStar || 5, commentInput ? commentInput.value : '');
        };
      }

      // Email Transcript modal handlers
      const emailBtn = this.shadowRoot.querySelector('.fl-email-btn');
      const emailModal = this.shadowRoot.querySelector('.fl-email-modal');
      const emailClose = this.shadowRoot.querySelector('.fl-email-close');
      if (emailBtn && emailModal) emailBtn.onclick = () => emailModal.classList.toggle('hidden');
      if (emailClose && emailModal) emailClose.onclick = () => emailModal.classList.add('hidden');

      const emailSubmit = this.shadowRoot.querySelector('.fl-email-submit-btn');
      if (emailSubmit) {
        emailSubmit.onclick = () => {
          const input = this.shadowRoot.querySelector('.fl-email-input');
          if (input && input.value) this.sendTranscriptEmail(input.value);
        };
      }

      const teaserClose = this.shadowRoot.querySelector('.fl-teaser-close');
      if (teaserClose) teaserClose.onclick = (e) => { e.stopPropagation(); this.dismissTeaser(); };

      const teaser = this.shadowRoot.querySelector('.fl-teaser');
      if (teaser) teaser.onclick = () => this.toggleChat();

      const input = this.shadowRoot.querySelector('.fl-input');
      const sendBtn = this.shadowRoot.querySelector('.fl-send-btn');

      const doSend = () => {
        if (input && input.value) {
          const val = input.value;
          input.value = '';
          this.sendMessage(val);
        }
      };

      if (sendBtn) sendBtn.onclick = doSend;
      if (input) {
        input.oninput = () => {
          this.pingVisitorTyping(true);
          if (this._typingTimer) clearTimeout(this._typingTimer);
          this._typingTimer = setTimeout(() => this.pingVisitorTyping(false), 4000);
        };
        input.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            this.pingVisitorTyping(false);
            doSend();
          }
        };
      }

      const attachBtn = this.shadowRoot.querySelector('.fl-attach-btn');
      const fileInput = this.shadowRoot.querySelector('.fl-file-input');
      if (attachBtn && fileInput) {
        attachBtn.onclick = () => fileInput.click();
        fileInput.onchange = (e) => {
          if (e.target.files && e.target.files[0]) {
            this.uploadFile(e.target.files[0]);
            e.target.value = '';
          }
        };
      }

      const micBtn = this.shadowRoot.querySelector('.fl-mic-btn');
      if (micBtn) micBtn.onclick = () => this.startVoiceDictation();

      // Quick reply clicks
      const pills = this.shadowRoot.querySelectorAll('.fl-pill');
      pills.forEach(p => {
        p.onclick = () => this.sendMessage(p.textContent.trim());
      });
    }

    async pingVisitorTyping(isTyping) {
      if (!this.sessionId || !this.sessionToken) return;
      try {
        await fetch(`${this.backendUrl}/api/widget/typing/${this.sessionId}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Widget-Session-Token': this.sessionToken
          },
          body: JSON.stringify({ isTyping })
        });
      } catch (e) { }
    }

    async identifyUser(attrs) {
      if (!attrs) return;
      if (attrs.name) this.visitorName = attrs.name;
      if (attrs.email || attrs.phone) this.visitorContact = attrs.email || attrs.phone;

      if (!this.sessionToken) {
        this.pendingIdentify = attrs;
        return;
      }

      try {
        await fetch(`${this.backendUrl}/api/widget/session/${this.sessionId}/identify`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Widget-Session-Token': this.sessionToken
          },
          body: JSON.stringify({
            name: attrs.name || 'SaaS User',
            email: attrs.email,
            phone: attrs.phone,
            userId: attrs.userId || attrs.id,
            plan: attrs.plan,
            company: attrs.company,
            role: attrs.role,
            customAttributes: attrs.customAttributes || attrs
          })
        });
      } catch (e) {
        console.warn('Firstline365 identify failed:', e);
      }
    }
  }

  customElements.define('firstline-chat', FirstlineChatWidget);

  // Auto-bootstrap into host DOM
  if (defaultTenantId && !document.querySelector('firstline-chat')) {
    const el = document.createElement('firstline-chat');
    el.setAttribute('tenant-id', defaultTenantId);
    document.body.appendChild(el);
  }

  // ==========================================
  // Firstline365 In-App SaaS SDK, Tooltips & Tours
  // ==========================================
  let activeTour = null;
  let activeTooltip = null;

  function showInAppTooltip({ target, title, text, position = 'bottom', onDismiss }) {
    hideInAppTooltip();
    const el = typeof target === 'string' ? document.querySelector(target) : target;
    if (!el) return;

    const tip = document.createElement('div');
    tip.id = 'fl-inapp-tooltip';
    tip.style.cssText = `
      position: fixed;
      z-index: 2147483646;
      background: #0f172a;
      color: #ffffff;
      padding: 14px 18px;
      border-radius: 12px;
      box-shadow: 0 12px 28px rgba(0,0,0,0.25), 0 0 0 1px rgba(255,255,255,0.1);
      max-width: 320px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.5;
    `;

    tip.innerHTML = `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:6px">
        <strong style="font-size:14px;color:#38bdf8">${title || 'Tip'}</strong>
        <button type="button" style="background:transparent;border:none;color:#94a3b8;font-size:18px;line-height:1;cursor:pointer;padding:0 2px">&times;</button>
      </div>
      <p style="margin:0 0 12px;color:#e2e8f0;font-size:12.5px">${text || ''}</p>
      <div style="display:flex;justify-content:flex-end">
        <button type="button" style="background:#4f46e5;color:#fff;border:none;padding:5px 14px;border-radius:6px;font-size:12px;font-weight:600;cursor:pointer">Got it</button>
      </div>
    `;

    document.body.appendChild(tip);
    activeTooltip = tip;

    const rect = el.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();

    let top = rect.bottom + 10;
    let left = rect.left + (rect.width / 2) - (tipRect.width / 2);

    if (left < 10) left = 10;
    if (left + tipRect.width > window.innerWidth - 10) left = window.innerWidth - tipRect.width - 10;
    if (top + tipRect.height > window.innerHeight - 10) top = rect.top - tipRect.height - 10;

    tip.style.top = `${Math.max(10, top)}px`;
    tip.style.left = `${left}px`;

    const close = () => {
      hideInAppTooltip();
      if (typeof onDismiss === 'function') onDismiss();
    };

    tip.querySelector('button').onclick = close;
    tip.querySelectorAll('button')[1].onclick = close;
  }

  function hideInAppTooltip() {
    if (activeTooltip) {
      activeTooltip.remove();
      activeTooltip = null;
    }
  }

  function startInAppTour(steps) {
    if (!Array.isArray(steps) || steps.length === 0) return;
    let stepIndex = 0;

    const overlay = document.createElement('div');
    overlay.id = 'fl-tour-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.65);z-index:2147483645;transition:opacity 0.2s;backdrop-filter:blur(2px);';
    document.body.appendChild(overlay);

    function renderStep() {
      hideInAppTooltip();
      if (stepIndex >= steps.length) {
        endTour();
        return;
      }

      const s = steps[stepIndex];
      const targetEl = typeof s.target === 'string' ? document.querySelector(s.target) : s.target;

      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetEl.style.position = 'relative';
        targetEl.style.zIndex = '2147483646';
        targetEl.style.boxShadow = '0 0 0 4px #4f46e5, 0 8px 24px rgba(0,0,0,0.2)';
        targetEl.style.borderRadius = '8px';
        targetEl.style.transition = 'all 0.2s';
      }

      const card = document.createElement('div');
      card.id = 'fl-tour-card';
      card.style.cssText = `
        position: fixed;
        z-index: 2147483647;
        background: #ffffff;
        color: #0f172a;
        padding: 18px 22px;
        border-radius: 14px;
        box-shadow: 0 20px 35px -5px rgba(0,0,0,0.3);
        max-width: 360px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        line-height: 1.5;
        border: 1px solid #e2e8f0;
      `;

      card.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <span style="font-size:11px;font-weight:700;color:#6366f1;text-transform:uppercase;letter-spacing:0.05em">Step ${stepIndex + 1} of ${steps.length}</span>
          <button type="button" class="fl-tour-close" style="background:transparent;border:none;color:#94a3b8;font-size:20px;cursor:pointer;line-height:1">&times;</button>
        </div>
        <strong style="font-size:15px;color:#0f172a;display:block;margin-bottom:6px">${s.title || ''}</strong>
        <p style="margin:0 0 16px;color:#475569;font-size:13px">${s.text || ''}</p>
        <div style="display:flex;justify-content:space-between;align-items:center">
          ${stepIndex > 0 ? '<button type="button" class="fl-tour-prev" style="background:#f1f5f9;color:#334155;border:none;padding:6px 14px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer">Back</button>' : '<span></span>'}
          <button type="button" class="fl-tour-next" style="background:#4f46e5;color:#ffffff;border:none;padding:6px 18px;border-radius:8px;font-size:12.5px;font-weight:700;cursor:pointer">${stepIndex === steps.length - 1 ? 'Finish Tour' : 'Next Step &rarr;'}</button>
        </div>
      `;

      document.body.appendChild(card);
      activeTooltip = card;

      // Positioning
      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        let top = rect.bottom + 12;
        let left = rect.left + (rect.width / 2) - (cardRect.width / 2);
        if (left < 14) left = 14;
        if (left + cardRect.width > window.innerWidth - 14) left = window.innerWidth - cardRect.width - 14;
        if (top + cardRect.height > window.innerHeight - 14) top = rect.top - cardRect.height - 12;
        card.style.top = `${Math.max(14, top)}px`;
        card.style.left = `${left}px`;
      } else {
        card.style.top = '50%';
        card.style.left = '50%';
        card.style.transform = 'translate(-50%, -50%)';
      }

      card.querySelector('.fl-tour-close').onclick = endTour;
      const prevBtn = card.querySelector('.fl-tour-prev');
      if (prevBtn) prevBtn.onclick = () => { resetEl(targetEl); stepIndex--; renderStep(); };
      card.querySelector('.fl-tour-next').onclick = () => { resetEl(targetEl); stepIndex++; renderStep(); };
    }

    function resetEl(el) {
      if (el) {
        el.style.zIndex = '';
        el.style.boxShadow = '';
      }
    }

    function endTour() {
      hideInAppTooltip();
      overlay.remove();
      document.querySelectorAll('[style*="2147483646"]').forEach(el => resetEl(el));
      activeTour = null;
    }

    activeTour = { end: endTour };
    renderStep();
  }

  window.Firstline365 = function(cmd, ...args) {
    const chatEl = document.querySelector('firstline-chat');
    if (cmd === 'boot' || cmd === 'identify') {
      const attrs = args[0] || {};
      if (chatEl && typeof chatEl.identifyUser === 'function') {
        chatEl.identifyUser(attrs);
      }
    } else if (cmd === 'tooltip') {
      showInAppTooltip(args[0] || {});
    } else if (cmd === 'tour') {
      startInAppTour(args[0] || []);
    } else if (cmd === 'open') {
      if (chatEl && !chatEl.isOpen) chatEl.toggleChat();
    } else if (cmd === 'close') {
      if (chatEl && chatEl.isOpen) chatEl.toggleChat();
    } else if (cmd === 'toggle') {
      if (chatEl) chatEl.toggleChat();
    }
  };
  window.Firstline = window.Firstline365;
})();
