# Architecture & Component Separation

This document specifies the technical architecture, data model, and strict boundary separation between **Firstline Chat Community Edition (Open Source)** and the **Firstline365 Enterprise Cloud Platform**.

---

## 🏛️ Boundary Model: Open Source vs. Commercial SaaS

To ensure zero confusion between your open-source offering and your commercial business, the platform boundary is strictly defined:

| Capability / Feature | **Community Edition (Open Source)** | **Firstline365 Cloud (Commercial SaaS)** |
| :--- | :---: | :---: |
| **License** | **MIT License** | Proprietary Commercial SaaS |
| **Deployment** | Self-hosted (Docker, VPS, Localhost) | Fully Managed Cloud (AWS Lightsail + Cloudflare) |
| **Web Chat Widget** | ✅ Included (`widget.js`) | ✅ Included (with Multi-tenant CDN) |
| **Operator Portal** | ✅ Streamlined Single-Tenant Dashboard | ✅ Enterprise Multi-Tenant Cockpit with Roles & Billing |
| **AI LLM Support** | Pluggable (Ollama, Gemini, OpenAI, Claude) | Managed Enterprise Gemini 2.5 + Fine-Tuned System Prompts |
| **Knowledge Base** | Flat FAQ list & custom system instructions | Automated Web Scraping + Document Ingestion + PDF RAG |
| **Dedicated Inbound UK Phone Lines** | ❌ None (Self-hosters must connect Cloud) | ✅ Native 01, 02, 03, 07 Carrier Inbound Lines |
| **24/7 British Voice AI Receptionist** | ❌ None | ✅ Real-time Bidirectional ElevenLabs + Gemini Live Voice |
| **Returning Caller Memory & Name Greeting**| ❌ None | ✅ Native Caller CLI Recognition & History |
| **2-Way Google & Outlook Calendar Booking**| ❌ None | ✅ Multi-Clinician Resource Engine & Stripe Prepayments |
| **Conversational SMS & WhatsApp AI** | ❌ None | ✅ Vonage Messages & Meta Business WhatsApp Buttons |
| **Automated Google Review Chaser** | ❌ None | ✅ Background Worker with 2-Hour Post-Visit Delay |
| **Per-AI-Resolution Fees** | **£0.00 (Free)** | **£0.00 (Zero Resolution Surcharge)** |

---

## 🔄 Data Flow Topology

```
┌────────────────────────────────────────────────────────────────────────┐
│                        HOST WEBSITE VISITOR                            │
│  [ Host Page: WordPress / Wix / Shopify / Webflow / Custom HTML ]       │
│                                  │                                     │
│                Loads standalone script (<75KB):                        │
│             <script src="https://my-chat.com/widget.js">               │
│                                  │                                     │
│                     ┌────────────▼─────────────┐                       │
│                     │   SHADOW DOM CONTAINER   │                       │
│                     │   Isolated UI & CSS      │                       │
│                     └────────────┬─────────────┘                       │
└──────────────────────────────────┼─────────────────────────────────────┘
                                   │ HTTP REST & SSE Streaming
                                   ▼
┌────────────────────────────────────────────────────────────────────────┐
│                   COMMUNITY BACKEND API (SELF-HOSTED)                  │
│                                                                        │
│  ┌───────────────────────────────┐   ┌──────────────────────────────┐  │
│  │   Widget Handshake & Config   │   │   Operator Takeover & Poll   │  │
│  │   /api/widget/config          │   │   /api/widget/poll/{sid}     │  │
│  └───────────────┬───────────────┘   └──────────────┬───────────────┘  │
│                  │                                  │                  │
│  ┌───────────────▼───────────────┐                  │                  │
│  │     SSE Chat Stream Router    │                  │                  │
│  │     /api/widget/chat/stream   │                  │                  │
│  └───────────────┬───────────────┘                  │                  │
└──────────────────┼──────────────────────────────────┼──────────────────┘
                   │                                  │
      ┌────────────▼───────────┐         ┌────────────▼───────────┐
      │   PLUGGABLE LLM ADAPTER│         │  OPERATOR PORTAL (SPA) │
      │  ┌───────────────────┐ │         │                        │
      │  │ Local: Ollama     │ │         │ • Live Chat Inbox      │
      │  ├───────────────────┤ │         │ • Slash Commands       │
      │  │ Cloud: Gemini     │ │         │ • Widget Studio        │
      │  ├───────────────────┤ │         │ • FAQ Knowledge Base   │
      │  │ Cloud: OpenAI     │ │         │ • Lead Transcripts     │
      │  ├───────────────────┤ │         └────────────────────────┘
      │  │ Cloud: Claude     │ │
      │  └───────────────────┘ │
      └────────────────────────┘
```

---

## 🗄️ Database Schema & Concurrency Hardening (SQLite / PostgreSQL)

The Community Edition uses a clean, non-clustered, single-tenant relational schema optimized for **SQLite** (out-of-the-box zero setup) or **PostgreSQL** (for production clusters).

### ⚙️ Mandatory SQLite Connection Pragmas (Concurrency Protection)
To prevent `SqliteException: database is locked (error code 5)` under concurrent web chat writes, the connection factory **must** execute these pragmas upon opening:
```sql
PRAGMA journal_mode = WAL;          -- Write-Ahead Logging allows concurrent readers during writes
PRAGMA busy_timeout = 5000;         -- Wait up to 5,000ms for write locks to clear instead of throwing
PRAGMA synchronous = NORMAL;        -- High performance with durable WAL frames
PRAGMA foreign_keys = ON;          -- Enforce referential integrity
```

### 🧹 Automated Background Sweeper (Disk & Retention Protection)
To prevent disk inode exhaustion from millions of anonymous visitor bounces, the server runs an hourly sweeper:
```sql
DELETE FROM chat_sessions 
WHERE last_activity_utc < datetime('now', '-30 days')
  AND customer_email IS NULL 
  AND customer_phone IS NULL;
```

---

### 1. `widget_config`
```sql
CREATE TABLE widget_config (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    primary_color TEXT NOT NULL DEFAULT '#4f46e5',
    position TEXT NOT NULL DEFAULT 'bottom-right', -- 'bottom-right' | 'bottom-left'
    header_title TEXT NOT NULL DEFAULT 'AI Assistant',
    header_subtitle TEXT NOT NULL DEFAULT 'Typically replies in seconds',
    welcome_message TEXT NOT NULL DEFAULT 'Hello! How can we help you today?',
    teaser_message TEXT DEFAULT 'Have a question? We are here to help!',
    allowed_domains_json TEXT DEFAULT '[]', -- JSON array of allowed origins
    quick_replies_json TEXT DEFAULT '["Services & Pricing", "Opening Hours", "Contact Team"]',
    chat_mode TEXT NOT NULL DEFAULT 'ai', -- 'ai' | 'manual' | 'offline'
    operator_status TEXT NOT NULL DEFAULT 'online', -- 'online' | 'away' | 'offline'
    away_message TEXT DEFAULT 'Our team is away. Leave your name and number below and we will follow up promptly.',
    sla_fallback_seconds INTEGER NOT NULL DEFAULT 90,
    updated_utc DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### 2. `chat_sessions`
```sql
CREATE TABLE chat_sessions (
    session_id TEXT PRIMARY KEY,
    started_utc DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_activity_utc DATETIME DEFAULT CURRENT_TIMESTAMP,
    customer_name TEXT,
    customer_email TEXT,
    customer_phone TEXT,
    is_operator_taken_over INTEGER NOT NULL DEFAULT 0,
    sla_rescued INTEGER NOT NULL DEFAULT 0,
    visitor_typing_utc DATETIME,
    operator_typing_utc DATETIME
);
```

### 3. `chat_messages`
```sql
CREATE TABLE chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES chat_sessions(session_id) ON DELETE CASCADE,
    role TEXT NOT NULL, -- 'user' | 'assistant' | 'operator'
    content TEXT NOT NULL,
    created_utc DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_chat_messages_session ON chat_messages(session_id, id ASC);
```

### 4. `knowledge_faqs`
```sql
CREATE TABLE knowledge_faqs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_utc DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

### 5. `operator_macros`
```sql
CREATE TABLE operator_macros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slash_command TEXT NOT NULL UNIQUE, -- e.g. '/hours', '/pricing', '/directions'
    title TEXT NOT NULL,
    content TEXT NOT NULL
);
```

### 6. `captured_leads`
```sql
CREATE TABLE captured_leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT REFERENCES chat_sessions(session_id),
    name TEXT,
    phone TEXT,
    email TEXT,
    inquiry_summary TEXT,
    status TEXT NOT NULL DEFAULT 'Open', -- 'Open' | 'Contacted' | 'Closed'
    created_utc DATETIME DEFAULT CURRENT_TIMESTAMP
);
```
