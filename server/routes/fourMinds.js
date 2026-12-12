const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const { containsProfanity } = require('../utils/profanityFilter');
const { parseSseLines } = require('../utils/groqClient');
const {
  MINDS_META,
  serializeFourMindsMessage,
  generateFourMindsAnalysis,
  streamMindFollowUp,
} = require('../services/fourMinds');

async function ensureUserSession(sessionId, userId, titleSeed) {
  await pool.query(
    `INSERT INTO chat_sessions (id, user_id) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
    [sessionId, userId]
  );

  const { rows: ownerCheck } = await pool.query(
    `SELECT user_id FROM chat_sessions WHERE id = $1`,
    [sessionId]
  );

  if (!ownerCheck[0] || ownerCheck[0].user_id !== userId) {
    const err = new Error('Access denied to this chat session');
    err.status = 403;
    throw err;
  }

  if (titleSeed) {
    const title = titleSeed.slice(0, 50) + (titleSeed.length > 50 ? '…' : '');
    await pool.query(
      `UPDATE chat_sessions SET title = $1 WHERE id = $2 AND user_id = $3 AND title = 'New Chat'`,
      [title, sessionId, userId]
    );
  }
}

async function getUserMemory(userId) {
  try {
    const { rows } = await pool.query(
      `SELECT context_memory FROM user_preferences WHERE user_id = $1`,
      [userId]
    );
    return rows[0]?.context_memory || null;
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────
// POST /api/four-minds/analyze
// Body: { sessionId, situation, attachment? }
// ─────────────────────────────────────────────
router.post('/analyze', async (req, res) => {
  const { sessionId, situation, attachment } = req.body || {};

  if (!sessionId || !situation || typeof situation !== 'string' || !situation.trim()) {
    return res.status(400).json({ error: 'sessionId and situation are required' });
  }

  const trimmedSituation = situation.trim();

  if (containsProfanity(trimmedSituation)) {
    return res.json({
      reply: '=-) better luck next time',
      blocked: true,
    });
  }

  try {
    let userContent = trimmedSituation;
    if (attachment && attachment.type === 'text' && attachment.content) {
      userContent = `[File: ${attachment.filename}]\n\n${attachment.content}\n\n${trimmedSituation}`;
    }

    await ensureUserSession(sessionId, req.user.id, trimmedSituation);

    await pool.query(
      `INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)`,
      [sessionId, 'user', userContent]
    );

    const { rows: history } = await pool.query(
      `SELECT role, content FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC`,
      [sessionId]
    );

    const firstName = (req.user.name || 'friend').split(' ')[0];
    const memory = await getUserMemory(req.user.id);

    const result = await generateFourMindsAnalysis({
      situation: userContent,
      history,
      userName: firstName,
      memory,
    });

    const serialized = serializeFourMindsMessage(result);
    const { rows: savedRows } = await pool.query(
      `INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3) RETURNING id`,
      [sessionId, 'assistant', serialized]
    );

    res.json({
      messageId: savedRows[0]?.id,
      ...result,
    });
  } catch (err) {
    console.error('Four Minds analyze error:', err.message);
    if (err.status === 429) {
      return res.status(429).json({ error: 'rate_limit' });
    }
    res.status(err.status || 500).json({
      error: err.status === 403 ? err.message : 'Failed to run Four Minds analysis. Please try again.',
    });
  }
});

// ─────────────────────────────────────────────
// POST /api/four-minds/follow-up
// Body: { sessionId, mindKey, question }
// Streams a focused reply from one Mind's perspective
// ─────────────────────────────────────────────
router.post('/follow-up', async (req, res) => {
  const { sessionId, mindKey, question } = req.body || {};

  if (!sessionId || !mindKey || !question || !MINDS_META[mindKey]) {
    return res.status(400).json({ error: 'Valid sessionId, mindKey, and question are required' });
  }

  const trimmedQuestion = String(question).trim();
  if (!trimmedQuestion) {
    return res.status(400).json({ error: 'Question cannot be empty' });
  }

  if (containsProfanity(trimmedQuestion)) {
    return res.json({
      reply: '=-) better luck next time',
      blocked: true,
    });
  }

  try {
    await ensureUserSession(sessionId, req.user.id);

    const mindTitle = MINDS_META[mindKey].title;
    await pool.query(
      `INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)`,
      [sessionId, 'user', `[${mindTitle}] ${trimmedQuestion}`]
    );

    const { rows: history } = await pool.query(
      `SELECT role, content FROM chat_messages WHERE session_id = $1 ORDER BY created_at ASC`,
      [sessionId]
    );

    const firstName = (req.user.name || 'friend').split(' ')[0];
    const memory = await getUserMemory(req.user.id);

    const { response } = await streamMindFollowUp({
      mindKey,
      question: trimmedQuestion,
      history,
      userName: firstName,
      memory,
    });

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

    if (fullText) {
      await pool.query(
        `INSERT INTO chat_messages (session_id, role, content) VALUES ($1, $2, $3)`,
        [sessionId, 'assistant', fullText]
      );
    }

    res.write(`data: ${JSON.stringify({ done: true, mindKey })}\n\n`);
    res.end();
  } catch (err) {
    console.error('Four Minds follow-up error:', err.message);
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: 'Stream interrupted' })}\n\n`);
      res.end();
    } else if (err.status === 429) {
      res.status(429).json({ error: 'rate_limit' });
    } else {
      res.status(err.status || 500).json({ error: 'Failed to continue Four Minds exploration' });
    }
  }
});

module.exports = router;
