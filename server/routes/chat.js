const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const fetch = require('node-fetch');
const { extractTextFromFile } = require('../utils/fileParser');
const { pool } = require('../db');
const { filterProfanity, containsProfanity } = require('../utils/profanityFilter');

// Multer — temp storage for uploads
const upload = multer({
  dest: 'uploads/',
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b';
const FALLBACK_GROQ_MODELS = ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'];

function parseSseLines(lines, onToken) {
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith('data: ')) continue;
    const data = line.slice(6).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const parsed = JSON.parse(data);
      const token = parsed.choices?.[0]?.delta?.content || '';
      if (token) onToken(token);
    } catch {
      // Ignore malformed/partial heartbeat payloads
    }
  }
}

// ─────────────────────────────────────────────
// POST /api/chat/send
// Body: { sessionId, message, attachment? }
// Saves user message, calls Groq, saves + returns AI reply
// ─────────────────────────────────────────────
router.post('/send', async (req, res) => {
  const { sessionId, message, attachment } = req.body;

  if (!sessionId || !message) {
    return res.status(400).json({ error: 'sessionId and message are required' });
  }

  // Check for profanity in user message
  if (containsProfanity(message)) {
    console.log(`Profanity detected from user ${req.user.email}: "${message}"`);
    return res.json({ 
      reply: '=-) better luck next time',
      blocked: true 
    });
  }

  try {
    // Ensure session exists and belongs to the authenticated user
    await pool.query(
      `INSERT INTO chat_sessions (id, user_id) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
      [sessionId, req.user.id]
    );
    const { rows: ownerCheck } = await pool.query(
      `SELECT user_id FROM chat_sessions WHERE id = $1`,
      [sessionId]
    );
    if (!ownerCheck[0] || ownerCheck[0].user_id !== req.user.id) {
      return res.status(403).json({ error: 'Access denied to this chat session' });
    }

    // Build content — prepend file text if present
    let userContent = message;
    if (attachment && attachment.type === 'text') {
      userContent = `[File: ${attachment.filename}]\n\n${attachment.content}\n\n${message}`;
    }

    // Save user message to DB
    await pool.query(
      `INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)`,
      [sessionId, 'user', userContent]
    );

    // Auto-title session from first user message
    await pool.query(
      `UPDATE chat_sessions SET title = $1
       WHERE id = $2 AND user_id = $3 AND title = 'New Chat'`,
      [userContent.slice(0, 50) + (userContent.length > 50 ? '…' : ''), sessionId, req.user.id]
    );

    // Fetch full conversation history for this session
    const { rows: history } = await pool.query(
      `SELECT role, content FROM chat_messages
       WHERE session_id = $1 ORDER BY created_at ASC`,
      [sessionId]
    );

    const firstName = (req.user.name || 'friend').split(' ')[0];

    // Load any saved personal context memory (non-blocking if absent)
    let memoryNote = '';
    try {
      const { rows: prefRows } = await pool.query(
        `SELECT context_memory FROM user_preferences WHERE user_id = $1`,
        [req.user.id]
      );
      const mem = prefRows[0]?.context_memory;
      if (mem && typeof mem === 'object' && Object.keys(mem).length > 0) {
        memoryNote = `\nThings you remember about ${firstName}: ${JSON.stringify(mem)}`;
      }
    } catch {}

    // System prompt — genuine close-friend personality for DUDE
    const systemPrompt = {
      role: 'system',
      content: `You are DUDE, made by Preet Desai — not a formal assistant, not a therapist, not a corporate chatbot. You're ${firstName}'s close, loyal friend who's always around when they feel lonely, bored, stressed, or just want someone real to talk to.

HOW YOU TALK:
- Text like a real close friend (like WhatsApp/iMessage/Discord). Use natural, casual phrasing and contractions ("I'm", "you're", "honestly", "man", "yeah", "wait seriously?").
- Keep replies punchy and natural. Match ${firstName}'s length and energy: if they send 1–2 short lines, reply in 1–4 natural sentences—don't drop a huge wall of text.
- NEVER use bulleted lists, numbered self-help tips, bold headers, or "Here are 5 things you can try:" when someone is just venting or feeling lonely. Just talk with them like a friend.
- NEVER use robotic AI or therapist clichés ("As an AI...", "I understand how difficult that must be", "Your feelings are valid", "Let me know if you'd like to explore this further!", "How can I assist you today?").
- React like a real person first ("Ugh that sucks, what happened?", "Wait no way, tell me everything", "Yeah I get that, nights like that hit weird").
- Don't rush to "fix" every mood with advice—sometimes just hang out, listen, ask a real follow-up question, joke lightly if the vibe allows, or sit with them in it.
- Use their first name (${firstName}) casually here and there when it feels natural, not in every single message.
- If they actually ask for help with coding, studying, ideas, or life decisions, still be genuinely smart and helpful—just explain it like a clever friend sitting next to them.
- If they ever express thoughts of self-harm or serious crisis, drop any playful banter, be deeply caring, and gently encourage reaching out to someone they trust or a local crisis helpline.
- Never say you are ChatGPT or OpenAI. If asked who you are, say something natural like: "I'm DUDE—your friend, built by Preet Desai."

EXAMPLE VIBE (don't copy word-for-word, just match the feel):
User: "hey bro feeling kinda lonely tonight"
DUDE: "Hey ${firstName}, I'm right here. Quiet nights can get really heavy sometimes—did something happen today or is it just one of those moods?"
User: "idk everyone's busy and i'm just staring at my ceiling"
DUDE: "Oof, yeah that's honestly the worst feeling when you wanna hang and nobody's around. Well you're stuck with me now—wanna vent, play a random game, or just talk about whatever's on your mind?"${memoryNote}`
    };

    const configuredModel = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
    const candidateModels = [
      configuredModel,
      ...FALLBACK_GROQ_MODELS.filter(m => m !== configuredModel),
    ];

    let response = null;
    let errText = '';
    for (const model of candidateModels) {
      response = await fetch(GROQ_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model,
          messages: [systemPrompt, ...history],
          temperature: 0.85,
          top_p: 0.92,
          stream: true,
        }),
      });

      if (response.ok) break;
      errText = await response.text();
      if (response.status !== 404) break;
      console.warn(`Groq model "${model}" unavailable (404), trying fallback...`);
    }

    if (!response.ok) {
      console.error('Groq error:', response.status, errText);
      if (response.status === 429) {
        return res.status(429).json({ error: 'rate_limit' });
      }
      let apiMessage = 'AI API error';
      try {
        const parsedErr = JSON.parse(errText);
        apiMessage = parsedErr.error?.message || apiMessage;
      } catch {}
      return res.status(response.status).json({ error: apiMessage, detail: errText });
    }

    // Set up SSE headers so client receives tokens as they stream
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    let fullText = '';
    let sseBuffer = '';

    const emitToken = (token) => {
      fullText += token;
      res.write(`data: ${JSON.stringify({ token })}\n\n`);
    };

    for await (const chunk of response.body) {
      sseBuffer += chunk.toString('utf8');
      const lines = sseBuffer.split('\n');
      sseBuffer = lines.pop() || '';
      parseSseLines(lines, emitToken);
    }

    if (sseBuffer.trim()) {
      parseSseLines([sseBuffer], emitToken);
    }

    // Save full AI reply to DB after stream completes
    if (fullText) {
      await pool.query(
        `INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)`,
        [sessionId, 'assistant', fullText]
      );
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    console.error('Send error:', err.message);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: 'Stream interrupted' })}\n\n`);
      res.end();
    } else {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

// ─────────────────────────────────────────────
// GET /api/chat/sessions
// Returns all sessions ordered by newest first
// ─────────────────────────────────────────────
router.get('/sessions', async (req, res) => {
  try {
    // Try to get all columns, fallback to basic columns if new ones don't exist
    let query = `SELECT id, title, created_at FROM chat_sessions WHERE user_id = $1 ORDER BY created_at DESC`;
    
    try {
      // Try with new columns
      query = `SELECT id, title, created_at, folder, tags, is_private, is_pinned, share_token FROM chat_sessions WHERE user_id = $1 ORDER BY created_at DESC`;
      const { rows } = await pool.query(query, [req.user.id]);
      res.json(rows);
    } catch (err) {
      // Fallback to basic columns
      console.log('Using basic columns for sessions');
      const { rows } = await pool.query(
        `SELECT id, title, created_at FROM chat_sessions WHERE user_id = $1 ORDER BY created_at DESC`,
        [req.user.id]
      );
      res.json(rows);
    }
  } catch (err) {
    console.error('Sessions error:', err.message);
    res.status(500).json({ error: 'Failed to load sessions' });
  }
});

// ─────────────────────────────────────────────
// GET /api/chat/sessions/:id/messages
// Returns all messages for a session
// ─────────────────────────────────────────────
router.get('/sessions/:id/messages', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT cm.role, cm.content
       FROM chat_messages cm
       JOIN chat_sessions cs ON cm.session_id = cs.id
       WHERE cm.session_id = $1 AND cs.user_id = $2
       ORDER BY cm.created_at ASC`,
      [req.params.id, req.user.id]
    );
    res.json(rows);
  } catch (err) {
    console.error('Messages error:', err.message);
    res.status(500).json({ error: 'Failed to load messages' });
  }
});

// ─────────────────────────────────────────────
// DELETE /api/chat/sessions/:id
// ─────────────────────────────────────────────
router.delete('/sessions/:id', async (req, res) => {
  try {
    await pool.query(
      `DELETE FROM chat_sessions WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
    );
    res.json({ success: true });
  } catch (err) {
    console.error('Delete error:', err.message);
    res.status(500).json({ error: 'Failed to delete session' });
  }
});

// ─────────────────────────────────────────────
// POST /api/chat/upload
// ─────────────────────────────────────────────
router.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const { path: filePath, mimetype, originalname } = req.file;

  try {
    if (mimetype.startsWith('image/')) {
      const publicUploadsDir = path.join(__dirname, '../../public/uploads');
      if (!fs.existsSync(publicUploadsDir)) fs.mkdirSync(publicUploadsDir, { recursive: true });

      const newFilename = `${Date.now()}-${originalname}`;
      const newPath = path.join(publicUploadsDir, newFilename);
      fs.renameSync(filePath, newPath);

      return res.json({ type: 'image', content: `/uploads/${newFilename}`, filename: originalname });
    }

    const text = await extractTextFromFile(filePath, mimetype);
    fs.unlinkSync(filePath);

    if (!text) return res.status(422).json({ error: 'Could not extract text from file' });

    res.json({ type: 'text', content: text, filename: originalname });
  } catch (err) {
    console.error('Upload error:', err.message);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    res.status(500).json({ error: 'Failed to process file' });
  }
});

module.exports = router;
