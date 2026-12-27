# Operator Portal Specification

This document specifies the user experience, screen wireframes, and functionality for the **Firstline Chat Community Edition Operator Portal**.

---

## 🎨 UI & Design Principles

* **Aesthetic:** Modern, minimalist, high-contrast typography (Inter / System UI), clean borders, and dark/light mode toggle.
* **Technology:** Standalone Single-Page Application (SvelteKit, Vue 3, or Angular standalone mini-build) or server-rendered HTML.
* **Responsive:** Full desktop two-column split view; fluid mobile navigation.

---

## 📱 Core Operator Screens

### 1. Live Chat Inbox (`/inbox`)
The primary real-time command center for answering website visitors.

```
┌───────────────────────────┬──────────────────────────────────────────────┐
│  CONVERSATIONS (3)        │  SARAH JENKINS · FROM GOOGLE SEARCH          │
│  [🔍 Search...]           │  Status: 🟢 Connected · Mode: Staff Manual    │
├───────────────────────────┼──────────────────────────────────────────────┤
│  🔴 Sarah Jenkins   14:15 │  [Visitor] 14:14                             │
│  "What are your prices?"  │  How much is an initial consultation?        │
│  ⏳ Awaiting reply (45s)  │                                              │
├───────────────────────────┤  [AI Assistant] 14:14                        │
│  Mark Taylor        13:40 │  Our initial consultation is £65. Would      │
│  "Thanks, see you then!"  │  you like to book a slot?                    │
│  ✓ Answered               │                                              │
├───────────────────────────┤  [Visitor] 14:15                             │
│  Anonymous Visitor  12:10 │  Do you have anything open this Thursday?    │
│  "Do you have parking?"   │                                              │
│  ✓ Answered               │  [🟢 Visitor is typing a message...]         │
│                           ├──────────────────────────────────────────────┤
│                           │  [⚡ Staff Takeover]  [🤖 Hand back to AI]   │
│                           │  ┌────────────────────────────────────────┐  │
│                           │  │ Type / for canned macros... (Enter)    │  │
│                           │  └────────────────────────────────────────┘  │
└───────────────────────────┴──────────────────────────────────────────────┘
```

#### Features:
* **Audio Chimes:** Native Web Audio two-tone chime when a new visitor message arrives.
* **Desktop Push Notifications:** Browser notification with click-to-focus deep link.
* **Flashing Tab Title:** `💬 (1) NEW CHAT WAITING!` when window is blurred.
* **Two-Way Typing Indicators:** Shows real-time `🟢 Visitor is typing...` strip.
* **Slash Commands (`/`):** Instant autocomplete popup:
  * `/hours` — Expands to opening times.
  * `/pricing` — Expands to treatment fees.
  * `/parking` — Expands to parking instructions.

---

### 2. Visual Widget Studio (`/widget-studio`)
A real-time visual customizer that lets operators brand the widget and copy embed codes.

* **Controls:**
  * **Brand Color:** Hex input + color picker with contrast ratio validation.
  * **Screen Position:** Bottom-Right vs. Bottom-Left.
  * **Header Title & Subtitle:** Customizable operator branding.
  * **Welcome Message:** The first greeting spoken when the window opens.
  * **Proactive Teaser Pill:** Custom callout text popping up after 5 seconds.
  * **Starter Quick-Reply Chips:** Up to 4 clickable chips (e.g. `[Pricing]`, `[Hours]`, `[Book]`).
  * **Allowed Domains Whitelist:** CORS domain protection (e.g. `https://myclinic.co.uk`).
* **Live Interactive Preview:** An interactive mockup on the right side of the screen updating instantly as inputs change.
* **1-Click Embed Snippet:**
  ```html
  <!-- Firstline Chat Community Edition -->
  <script src="https://chat.my-domain.com/widget.js" defer></script>
  ```

---

### 3. Knowledge Base Manager (`/knowledge`)
Where operators train the AI on business facts and rules.

* **Instant Search Filter:** Real-time keyword filter across questions and answers.
* **Add / Edit FAQ Modal:**
  * `Question`: What the visitor asks (e.g. *"Is parking free?"*).
  * `Answer`: The exact business answer (e.g. *"Yes, free customer parking at the rear."*).
* **System Prompt Instructions:** Custom personality guidelines (e.g. *"Tone: Warm, polite, British clinic receptionist. Always offer to take contact details if unsure."*).

---

### 4. Leads & Conversation Transcripts (`/leads`)
A structured CRM table of every visitor who provided contact info.

* **Columns:** Date, Visitor Name, Phone, Email, Inquiry Summary, Conversation Link.
* **Actions:**
  * Search by name/phone.
  * Filter by `Open` vs `Contacted`.
  * **Export to CSV** button for easy import into external CRMs.
  * View full transcript viewer modal.

---

### 5. AI Provider Configuration (`/settings/ai`)
Lets the operator choose their AI inference engine without modifying source code:

* **Provider Selector:**
  * **Local / Private (Zero Cost):** `Ollama` (`http://localhost:11434`), `vLLM`, or `LM Studio`.
  * **Cloud:** `Google Gemini` (`gemini-2.5-flash`), `OpenAI` (`gpt-4o-mini`), `Anthropic Claude` (`claude-3-5-haiku`).
* **API Key Input:** Stored securely in local environment variables or encrypted SQLite configuration.
