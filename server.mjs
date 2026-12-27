import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '8080', 10);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin';
const JWT_SECRET = process.env.JWT_SECRET || 'firstline_secret_key_change_in_production_32_chars';
const LLM_PROVIDER = (process.env.LLM_PROVIDER || 'gemini').toLowerCase();
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'llama3.2:3b';

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_FILE = path.join(DATA_DIR, 'chat_store.json');

let store = {
  config: {
    isEnabled: true,
    primaryColor: '#4f46e5',
    position: 'bottom-right',
    headerTitle: 'AI Clinic Assistant',
    headerSubtitle: 'Typically replies in seconds',
    welcomeMessage: 'Hello! Welcome to our website. How can we assist you today?',
    teaserMessage: 'Have a question? Ask our team!',
    quickReplies: ['Services & Pricing', 'Opening Hours', 'Location & Parking', 'Contact Staff'],
    chatMode: 'ai',
    operatorStatus: 'online',
    awayMessage: 'Our staff are currently assisting other clients. Please leave your details.',
    slaFallbackSeconds: 90
  },
  faqs: [
    { id: 1, question: 'What are your opening hours?', answer: 'We are open Monday to Friday from 8:30 AM to 6:00 PM, and Saturday from 9:00 AM to 1:00 PM.' },
    { id: 2, question: 'What are your consultation prices?', answer: 'Our initial in-depth consultation is £65 (45 minutes). Follow-up treatment sessions are £48 (30 minutes).' },
    { id: 3, question: 'Is there parking available?', answer: 'Yes! We have dedicated free customer parking directly at the rear of our premises.' },
    { id: 4, question: 'Do you accept insurance?', answer: 'Yes, we accept major private health insurance plans including Bupa, AXA Health, and Aviva.' }
  ],
  sessions: {},
  leads: []
};

if (fs.existsSync(DB_FILE)) {
  try {
    store = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (err) {
    console.warn('[Store] Could not read existing DB file:', err.message);
  }
}

function persistStore() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.error('[Store] Failed to save DB:', err.message);
  }
}

const ipRateLimits = new Map();
function checkRateLimit(ip, maxPerMinute = 12) {
  const now = Date.now();
  let entry = ipRateLimits.get(ip);
  if (!entry || now - entry.resetTime > 60000) {
    entry = { count: 1, resetTime: now };
    ipRateLimits.set(ip, entry);
    return true;
  }
  entry.count++;
  return entry.count <= maxPerMinute;
}

function createSessionToken(sessionId) {
  const payload = Buffer.from(JSON.stringify({ sid: sessionId, exp: Date.now() + 86400000 * 7 })).toString('base64url');
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}

async function* generateAiStream(sessionId, userMessage) {
  const session = store.sessions[sessionId];
  const knowledgeText = store.faqs.map(f => 'Q: ' + f.question + '\nA: ' + f.answer).join('\n\n');

  const systemPrompt = 'You are a helpful customer support assistant for ' + store.config.headerTitle + '.\n' +
    'Answer in 1 to 2 punchy, helpful sentences (max 120 words).\n' +
    'Use ONLY verified facts. If unsure, offer to take contact details.\n\n' +
    '<VERIFIED_BUSINESS_KNOWLEDGE>\n' + knowledgeText + '\n</VERIFIED_BUSINESS_KNOWLEDGE>';

  if (LLM_PROVIDER === 'gemini' && GEMINI_API_KEY) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?key=' + GEMINI_API_KEY + '&alt=sse';
    const contents = [
      { role: 'user', parts: [{ text: systemPrompt }] },
      { role: 'model', parts: [{ text: 'Understood.' }] }
    ];
    for (const m of (session?.messages || []).slice(-6)) {
      if (m.role === 'user') contents.push({ role: 'user', parts: [{ text: m.content }] });
      else if (m.role === 'assistant') contents.push({ role: 'model', parts: [{ text: m.content }] });
    }
    contents.push({ role: 'user', parts: [{ text: userMessage }] });

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents, generationConfig: { temperature: 0.15, maxOutputTokens: 180 } })
    });

    if (resp.ok && resp.body) {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const parsed = JSON.parse(line.slice(6));
              const text = parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
              if (text) yield text;
            } catch {}
          }
        }
      }
      return;
    }
  }

  // Built-in intelligent local responder (instant testing without API keys!)
  const lower = userMessage.toLowerCase();
  let answer = 'Thank you for contacting us! Our team is on hand to help. How can we assist you today?';
  if (lower.includes('hour') || lower.includes('open') || lower.includes('close') || lower.includes('time')) {
    answer = 'We are open Monday to Friday from 8:30 AM to 6:00 PM, and Saturday from 9:00 AM to 1:00 PM.';
  } else if (lower.includes('price') || lower.includes('cost') || lower.includes('fee') || lower.includes('how much')) {
    answer = 'Our initial consultation is £65 (45 minutes) and follow-up sessions are £48.';
  } else if (lower.includes('park') || lower.includes('car')) {
    answer = 'Yes, we provide dedicated free customer parking directly at the rear of our clinic.';
  } else if (lower.includes('book') || lower.includes('appointment')) {
    answer = 'I can help arrange an appointment! What day or time works best for you?';
  }

  for (const word of answer.split(' ')) {
    yield word + ' ';
    await new Promise(r => setTimeout(r, 45));
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://' + req.headers.host);
  const clientIp = req.socket.remoteAddress || '127.0.0.1';

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Widget-Session-Token, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const readJson = async () => new Promise(resolve => {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 50000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve({}); } });
  });

  const serveFile = (filePath, contentType) => {
    try {
      if (fs.existsSync(filePath)) {
        res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
        fs.createReadStream(filePath).pipe(res);
        return true;
      }
    } catch {}
    return false;
  };

  if (url.pathname === '/widget.js') {
    if (serveFile(path.join(__dirname, 'public', 'widget.js'), 'application/javascript; charset=utf-8')) return;
  }

  if (url.pathname === '/' || url.pathname.startsWith('/portal')) {
    if (serveFile(path.join(__dirname, 'public', 'portal', 'index.html'), 'text/html; charset=utf-8')) return;
  }

  if (url.pathname === '/api/widget/config' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(store.config));
    return;
  }

  if (url.pathname === '/api/widget/session/init' && req.method === 'POST') {
    const sid = crypto.randomUUID();
    store.sessions[sid] = {
      sessionId: sid,
      startedUtc: new Date().toISOString(),
      lastActivityUtc: new Date().toISOString(),
      isOperatorTakenOver: false,
      messages: []
    };
    persistStore();

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      sessionId: sid,
      token: createSessionToken(sid),
      welcomeMessage: store.config.welcomeMessage,
      quickReplies: store.config.quickReplies
    }));
    return;
  }

  if (url.pathname === '/api/widget/chat/stream' && req.method === 'POST') {
    if (!checkRateLimit(clientIp)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
      return;
    }

    const b = await readJson();
    const msg = (b.message || '').trim();
    const sid = b.sessionId;
    const session = store.sessions[sid];

    if (!session || !msg || msg.length > 500) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid message or session' }));
      return;
    }

    session.lastActivityUtc = new Date().toISOString();
    session.messages.push({ id: Date.now(), role: 'user', content: msg, createdUtc: new Date().toISOString() });

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });

    let fullReply = '';
    try {
      for await (const token of generateAiStream(sid, msg)) {
        fullReply += token;
        res.write('event: token\ndata: ' + JSON.stringify({ text: token }) + '\n\n');
      }
      session.messages.push({ id: Date.now() + 1, role: 'assistant', content: fullReply.trim(), createdUtc: new Date().toISOString() });
      persistStore();
      res.write('event: done\ndata: ' + JSON.stringify({ sessionId: sid }) + '\n\n');
    } catch (err) {
      res.write('event: error\ndata: ' + JSON.stringify({ error: err.message }) + '\n\n');
    }
    res.end();
    return;
  }

  if (url.pathname.startsWith('/api/widget/poll/') && req.method === 'GET') {
    const sid = url.pathname.split('/').pop();
    const session = store.sessions[sid];
    if (!session) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      isOperatorTakenOver: session.isOperatorTakenOver || false,
      isOperatorTyping: session.isOperatorTyping || false,
      messages: session.messages || []
    }));
    return;
  }

  if (url.pathname.startsWith('/api/widget/callback/') && req.method === 'POST') {
    const sid = url.pathname.split('/').pop();
    const b = await readJson();
    if (b.phone) {
      store.leads.push({
        id: Date.now(),
        sessionId: sid,
        name: b.name || 'Website Visitor',
        phone: b.phone,
        reason: 'Instant phone callback request',
        createdUtc: new Date().toISOString()
      });
      persistStore();
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true }));
    return;
  }

  if (url.pathname === '/api/portal/sessions' && req.method === 'GET') {
    const list = Object.values(store.sessions).map(s => ({
      sessionId: s.sessionId,
      startedUtc: s.startedUtc,
      lastActivityUtc: s.lastActivityUtc,
      lastMessageContent: s.messages[s.messages.length - 1]?.content || '',
      messageCount: s.messages.length,
      isOperatorTakenOver: s.isOperatorTakenOver || false
    }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(list));
    return;
  }

  if (url.pathname.startsWith('/api/portal/sessions/') && url.pathname.endsWith('/reply') && req.method === 'POST') {
    const sid = url.pathname.split('/')[4];
    const session = store.sessions[sid];
    const b = await readJson();
    if (session && b.content) {
      session.messages.push({ id: Date.now(), role: 'operator', content: b.content.trim(), createdUtc: new Date().toISOString() });
      persistStore();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
      return;
    }
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Bad request' }));
    return;
  }

  if (url.pathname === '/api/portal/config') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(store.config));
      return;
    }
    if (req.method === 'PUT') {
      const b = await readJson();
      store.config = { ...store.config, ...b };
      persistStore();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, config: store.config }));
      return;
    }
  }

  if (url.pathname === '/api/portal/faqs') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(store.faqs));
      return;
    }
    if (req.method === 'POST') {
      const b = await readJson();
      const faq = { id: Date.now(), question: (b.question || '').trim(), answer: (b.answer || '').trim() };
      store.faqs.push(faq);
      persistStore();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(faq));
      return;
    }
  }

  if (url.pathname === '/api/portal/leads' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(store.leads));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

server.listen(PORT, () => {
  console.log('⚡ Firstline Chat Community Edition running at http://localhost:' + PORT);
  console.log('👉 Operator Portal: http://localhost:' + PORT + '/portal');
  console.log('👉 Embeddable Widget: http://localhost:' + PORT + '/widget.js');
});