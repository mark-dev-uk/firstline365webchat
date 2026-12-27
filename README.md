<div align="center">

# âš¡ Firstline Chat Community Edition

**The privacy-first, open-source AI customer service suite.**  
*Zero-dependency Shadow-DOM widget Â· Pluggable Local (Ollama) & Cloud AI Â· Streamlined Operator Portal Â· Free forever under MIT.*

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Docker Ready](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)](docker-compose.yml)
[![Client Size](https://img.shields.io/badge/Client-%3C75KB%20Vanilla%20JS-F7DF1E?logo=javascript&logoColor=black)](widget.js)
[![Zero Cookies](https://img.shields.io/badge/Privacy-Zero%20Tracking%20Cookies-00C853)](#-privacy--security-first)
[![Pluggable AI](https://img.shields.io/badge/AI-Ollama%20%7C%20Gemini%20%7C%20OpenAI%20%7C%20Claude-8A2BE2)](#-pluggable-ai-inference)

</div>

---

## ðŸŽ¯ Why Firstline Chat?

Commercial live chat tools have become bloated, proprietary, and punitively priced:
* **Intercom** charges $39â€“$139 per seat PLUS **$0.99 for every AI answer** ("Fin resolution fee"), while loading over 2MB of heavy tracker bundles that tank website Google PageSpeed and Core Web Vitals.
* **Tidio & Crisp** restrict brand customisation, message history, and custom LLM connections behind recurring monthly paywalls.
* **WordPress & Shopify plugins** bloat CMS database tables, cause PHP memory spikes, and break whenever themes update.

**Firstline Chat Community Edition** gives developers, digital agencies, and business owners a complete, modern customer chat suite they can **self-host for free in 60 seconds**:
* **Ultra-Lightweight Client (<75KB):** Written in pure vanilla JavaScript with 100% Shadow DOM CSS isolation. No React runtime, no Tailwind conflicts, and no third-party tracking cookies.
* **Pluggable AI (Local or Cloud):** Run 100% free with local offline models via **Ollama (`llama3.2:3b`)**, or connect your API key for **Google Gemini, OpenAI, or Anthropic Claude**.
* **Streamlined Operator Portal:** Live chat inbox, staff manual takeover, keyboard slash commands (`/hours`, `/pricing`), and real-time visual widget studio.
* **100% Open Source (MIT License):** Use it, modify it, whitelabel it, and embed it across unlimited client websites without restrictions.

---

## ðŸš€ 60-Second Turnkey Quickstart (Docker)

Get the complete stack running locally or on any $5/mo VPS in under a minute:

```bash
# 1. Clone the repository
git clone https://github.com/mark-dev-uk/firstline365webchat.git
cd firstline-chat

# 2. Copy environment configuration
cp .env.example .env

# 3. Launch with Docker Compose
docker compose up -d
```

* **Operator Portal:** Open `http://localhost:8080/portal`  
  *(Default password: `admin` â€” change this in your `.env` file)*
* **Widget JavaScript:** Available at `http://localhost:8080/widget.js`

---

## ðŸŒ 1-Line Embed Code (Host Websites)

Paste this single tag before the closing `</body>` tag of any website:

```html
<!-- Firstline Chat Community Edition -->
<script src="https://chat.your-domain.com/widget.js" defer></script>
```

Works seamlessly out of the box on:
* **WordPress & WooCommerce** (via Theme Customizer, Elementor, or Header & Footer Code)
* **Wix** (via Settings âž” Custom Code âž” Body - End)
* **Shopify** (via `theme.liquid` before `</body>`)
* **Squarespace** (via Website âž” Utilities âž” Code Injection)
* **Webflow, Framer, Astro, Next.js & Custom HTML**

---

## ðŸ“Š Feature Matrix: Community Edition vs. Commercial Alternatives

| Feature / Capability | **Firstline Chat (OSS)** | **Intercom (Fin)** | **Tidio (Lyro)** | **Chatwoot** |
| :--- | :---: | :---: | :---: | :---: |
| **License & Price** | **MIT (100% Free)** | $39â€“$139/seat | $29â€“$59/mo | Open Core / Paid |
| **Per-AI-Resolution Fee** | **Â£0.00 (Zero)** | **$0.99 per answer** | Add-on packs | Add-on |
| **Client Footprint** | **< 75KB (Vanilla JS)** | > 2,100 KB | > 800 KB | > 500 KB |
| **Tracking Cookies** | **0 (None)** | Multiple trackers | Multiple trackers | Minimal |
| **Shadow DOM CSS Isolation** | **âœ… 100% Isolated** | âš ï¸ Partial iframe | âŒ Global CSS leaks | âš ï¸ Iframe |
| **Local Private LLM (Ollama)** | **âœ… Native Support** | âŒ Cloud only | âŒ Cloud only | âš ï¸ Via plugin |
| **Staff Manual Chat Takeover** | **âœ… Built-in** | âœ… Yes | âœ… Yes | âœ… Yes |
| **Keyboard Slash Commands (`/`)**| **âœ… Built-in** | âœ… Paid tier only | âš ï¸ Basic | âœ… Yes |
| **SLA Chat Auto-Rescue (60â€“90s)** | **âœ… Built-in** | âŒ No | âŒ No | âŒ No |
| **1-Tap `ðŸ“ž Call Me` Voice Lead** | **âœ… Built-in** | âŒ No | âŒ No | âŒ No |
| **Whitelabelable (MIT License)** | **âœ… 100% Permissive** | âŒ Paid tier only | âŒ Paid tier only | âš ï¸ Paid license |

---

## ðŸ”’ Security & Usability by Design

Firstline Chat was architected to eliminate the common pitfalls of open-source software:

* **ðŸ›¡ï¸ Anti-DoS & Denial of Wallet Protection:** Built-in IP sliding-window rate limiting (max 10 msgs/min), input length clamping (max 500 chars), and session message caps prevent attackers from draining your LLM API credits.
* **ðŸ”’ Safe Prompt Isolation:** Uses structured XML boundary isolation (`<SYSTEM_MANDATE>` vs `<VERIFIED_BUSINESS_KNOWLEDGE>`) with negative prompt guardrails to resist jailbreaks and prompt leakage.
* **âš¡ Concurrency-Hardened SQLite:** Enforces `PRAGMA journal_mode = WAL` and `busy_timeout = 5000` out of the box, guaranteeing high concurrent read/write throughput without `database is locked` crashes.
* **ðŸ§¹ Auto-Retention Sweeper:** Automatically purges anonymous bounced chat sessions older than 30 days, preventing disk inode saturation.
* **ðŸ›¡ï¸ XSS Message Sanitization:** All chat messages render with strict HTML escaping and sanitization.

---

## ðŸ”Œ Pluggable AI Inference

Switch AI providers in seconds by editing `.env` or changing the dropdown in `/portal/settings/ai`:

| Provider | Model Example | Best For |
| :--- | :--- | :--- |
| **Ollama (Local)** | `llama3.2:3b`, `mistral:7b` | **100% Free, zero cloud token costs, complete data privacy** |
| **Google Gemini** | `gemini-2.5-flash` | **Sub-300ms speed, ultra-economical, highly factual** |
| **OpenAI** | `gpt-4o-mini` | Standard industry benchmark |
| **Anthropic** | `claude-3-5-haiku` | Nuanced conversational tone and strict prompt adherence |

---

## â“ Frequently Asked Questions (SEO & AI Search)

### Is Firstline Chat really 100% free and open source?
Yes. The widget, operator portal, and backend API are licensed under the permissive **MIT License**. You can inspect the source code, modify it, embed it on commercial client websites, and run it without licensing fees.

### How does this run for free with zero AI token charges?
By connecting it to **Ollama** running locally on your server or laptop (`OLLAMA_BASE_URL=http://localhost:11434`). It generates answers using local open-weight models like Llama 3.2 or Mistral without sending data to external APIs.

### Can I remove the Firstline branding or whitelabel it?
Yes. Under the MIT License, you are free to customize the branding, change the footer text, or replace it with your digital agency's name.

### Does the chat widget slow down WordPress or Shopify sites?
No. Firstline Chat is under 75KB and loads asynchronously (`defer`). It does not load heavy React or Vue frameworks, and it does not make blocking database queries on your WordPress or Shopify server.

### What if my client also needs real telephone calls answered and calendar booking?
Firstline Chat Community Edition focuses exclusively on **Web Chat & Lead Capture**. If your business or client requires:
* **Dedicated Inbound UK Phone Lines (01, 02, 03, 07)**
* **24/7 British Voice AI Receptionist** with returning caller memory
* **Live 2-Way Google Calendar & Outlook Diary Booking**
* **Conversational SMS & WhatsApp Rescheduling**
* **Automated Post-Visit Google Review Chaser**

## ⚡ Upgrade to Firstline365 Commercial Cloud

Firstline Chat Community Edition focuses exclusively on **Web Chat & Lead Capture**. If your business or client requires:
* **Dedicated Inbound UK Phone Lines (01, 02, 03, 07)**
* **24/7 British Voice AI Receptionist** with returning caller recognition
* **Live 2-Way Google Calendar & Outlook Diary Booking**
* **Conversational SMS & WhatsApp Rescheduling**
* **Automated Post-Visit Google Review Chaser**

Upgrade to the fully managed **[Firstline365 UK Cloud Platform (www.firstline365.co.uk)](https://www.firstline365.co.uk)** or **[Firstline365 International (www.firstline365.com)](https://www.firstline365.com)** with 1-click knowledge base sync starting at £19.95/month.

---

## 🤝 Contributing & Community

Contributions are welcome! Please feel free to submit issues, pull requests, or feature proposals.

* **GitHub Repository:** [https://github.com/mark-dev-uk/firstline365webchat](https://github.com/mark-dev-uk/firstline365webchat)
* **UK Commercial Cloud:** [https://www.firstline365.co.uk](https://www.firstline365.co.uk)
* **Global Site:** [https://www.firstline365.com](https://www.firstline365.com)
* **License:** [MIT License](LICENSE)
