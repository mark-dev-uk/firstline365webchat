# API & Protocol Specification

This document provides the complete HTTP REST & Server-Sent Events (SSE) protocol specification for **Firstline Chat Community Edition**.

---

## 🌐 1. Public Widget Endpoints (Customer Facing)

These endpoints are called directly from the host website by `widget.js`.

### 1.1 `GET /api/widget/config`
Returns the visual styling, greeting text, and mode configuration for the widget.

* **Headers:**
  * `Origin`: `https://host-website.com`
* **Response (200 OK):**
  ```json
  {
    "isEnabled": true,
    "primaryColor": "#4f46e5",
    "position": "bottom-right",
    "headerTitle": "AI Assistant",
    "headerSubtitle": "Typically replies in seconds",
    "welcomeMessage": "Hello! How can we help you today?",
    "teaserMessage": "Have a question? Ask our team!",
    "quickReplies": ["Services & Pricing", "Opening Hours", "Location"],
    "chatMode": "ai",
    "operatorStatus": "online",
    "awayMessage": "Our team is currently away. Please leave your details."
  }
  ```

---

### 1.2 `POST /api/widget/session/init`
Initiates a new visitor chat session and returns an HMAC session token.

* **Request Body:**
  ```json
  {
    "originUrl": "https://host-website.com/contact",
    "referrerUrl": "https://google.com"
  }
  ```
* **Response (200 OK):**
  ```json
  {
    "sessionId": "a8f3b21c-4e92-4f81-8921-9e73b4d18204",
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "welcomeMessage": "Hello! How can we help you today?",
    "quickReplies": ["Services & Pricing", "Opening Hours", "Location"]
  }
  ```

---

### 1.3 `POST /api/widget/chat/stream` (SSE Streaming)
Streams the assistant's answer in real-time using Server-Sent Events (`text/event-stream`).

* **Abuse Protection Constraints:**
  * **IP Sliding Window:** Max 10 requests per minute per IP (prevents Denial of Wallet).
  * **Session Message Budget:** Max 25 messages per session before requiring email re-init.
  * **Input Clamping:** Hard ceiling at 500 characters. Rejects `message.length > 500` with HTTP 400.
  * **Concurrency Mutex:** Returns HTTP 429 if an SSE stream is already active for this session.
* **Headers:**
  * `X-Widget-Session-Token`: `<HMAC_TOKEN>`
  * `Content-Type`: `application/json`
* **Request Body:**
  ```json
  {
    "sessionId": "a8f3b21c-4e92-4f81-8921-9e73b4d18204",
    "message": "What time do you close today?"
  }
  ```
* **SSE Event Stream Response:**
  ```
  event: token
  data: {"text": "We are open "}

  event: token
  data: {"text": "today from 9:00 AM "}

  event: token
  data: {"text": "until 5:30 PM."}

  event: done
  data: {"sessionId": "a8f3b21c-4e92-4f81-8921-9e73b4d18204"}
  ```

---

### 1.4 `GET /api/widget/poll/{sessionId}`
Adaptive interval check for operator manual replies, typing indicator, and SLA auto-rescue.

* **Polling Strategy (Adaptive Backoff):**
  * **Active:** Poll every 3 seconds while staff are typing or when a message is pending.
  * **Idle:** If no operator activity occurs for > 2 minutes, back off to 10s, then 30s to conserve SQLite locks.
  * **Wake:** Immediately resumes 3-second polling as soon as visitor sends a new message.
* **Headers:**
  * `X-Widget-Session-Token`: `<HMAC_TOKEN>`
* **Response (200 OK):**
  ```json
  {
    "isOperatorTakenOver": true,
    "operatorName": "Mark H",
    "isOperatorTyping": true,
    "messages": [
      {
        "id": 14,
        "role": "operator",
        "content": "Hi there! I can book you in for 2:15 PM today.",
        "createdUtc": "2026-12-24T14:15:32Z"
      }
    ]
  }
  ```

---

### 1.5 `POST /api/widget/typing/{sessionId}`
Visitor typing heartbeat. Notifies the operator portal that the visitor is actively typing.

* **Request Body:** `{"isTyping": true}`
* **Response (200 OK):** `{"success": true}`

---

## 🔒 2. Operator Portal Endpoints (Authenticated)

All portal endpoints require authentication via a signed, HTTP-only cookie or Bearer token.

### 2.0 `POST /api/auth/login`
Authenticates the single-tenant operator using the `ADMIN_PASSWORD` environment variable.

* **Rate Limit:** Max 5 attempts per 15 minutes per IP (prevents brute-force).
* **Request Body:** `{"password": "your_secure_password"}`
* **Response (200 OK):** Sets `Set-Cookie: fl_admin_token=...; HttpOnly; Secure; SameSite=Strict; Max-Age=604800` (7 days).

---

### 2.1 `GET /api/portal/sessions`
Retrieves all active and historical chat conversations.

* **Query Parameters:**
  * `filter`: `all` | `waiting` | `unread`
* **Response (200 OK):**
  ```json
  [
    {
      "sessionId": "a8f3b21c-4e92-4f81-8921-9e73b4d18204",
      "startedUtc": "2026-12-24T14:10:00Z",
      "lastActivityUtc": "2026-12-24T14:15:32Z",
      "lastMessageRole": "user",
      "lastMessageContent": "Can I get a price for a checkup?",
      "customerName": "Sarah Jenkins",
      "customerPhone": "+447123456789",
      "isOperatorTakenOver": false,
      "messageCount": 4
    }
  ]
  ```

---

### 2.2 `POST /api/portal/sessions/{sessionId}/reply`
Operator sends a live message to the visitor. Resets SLA auto-rescue and marks conversation as answered.

* **Request Body:**
  ```json
  {
    "content": "Hello Sarah, our initial consultation is £65."
  }
  ```
* **Response (200 OK):** `{"success": true, "messageId": 18}`

---

### 2.3 `POST /api/portal/sessions/{sessionId}/takeover`
Sets `isOperatorTakenOver = true`, muting automated AI responses for this session.

* **Response (200 OK):** `{"success": true}`

---

### 2.4 `GET /api/portal/faqs` & `POST /api/portal/faqs`
Manages question-and-answer pairs used to train the AI.

* **POST Request Body:**
  ```json
  {
    "question": "Where are you located?",
    "answer": "We are at 12 High Street, St Albans, AL1 3LG with free parking at the rear."
  }
  ```
