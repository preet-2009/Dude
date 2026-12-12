const fetch = require('node-fetch');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b';
const FALLBACK_GROQ_MODELS = ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'];

/**
 * Call Groq Chat Completions with automatic model fallback on 404 (model_not_found).
 * Returns the raw node-fetch Response on success or the last error details.
 */
async function callGroqWithFallback({
  messages,
  temperature = 0.7,
  top_p = 0.92,
  max_tokens,
  stream = false,
  response_format,
}) {
  if (!process.env.GROQ_API_KEY) {
    const err = new Error('GROQ_API_KEY is not configured');
    err.status = 500;
    throw err;
  }

  const configuredModel = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
  const candidateModels = [
    configuredModel,
    ...FALLBACK_GROQ_MODELS.filter((m) => m !== configuredModel),
  ];

  let response = null;
  let errText = '';
  let usedModel = configuredModel;

  for (const model of candidateModels) {
    usedModel = model;
    const payload = {
      model,
      messages,
      temperature,
      top_p,
      stream,
    };
    if (model.startsWith('openai/gpt-oss')) {
      payload.reasoning_effort = 'low';
    }
    if (typeof max_tokens === 'number') payload.max_tokens = max_tokens;
    if (response_format) payload.response_format = response_format;

    response = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      return { response, model: usedModel };
    }

    errText = await response.text();
    // Retry next model if model is missing/unavailable (404) or rate-limited (429)
    if (response.status !== 404 && response.status !== 429) break;
    console.warn(`Groq model "${model}" returned ${response.status}, trying fallback...`);
  }

  let apiMessage = 'AI API error';
  try {
    const parsedErr = JSON.parse(errText);
    apiMessage = parsedErr.error?.message || apiMessage;
  } catch {}

  const err = new Error(apiMessage);
  err.status = response ? response.status : 500;
  err.detail = errText;
  throw err;
}

/**
 * Parse SSE lines from a streaming Groq response and emit text tokens.
 */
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
      // Ignore partial or heartbeat lines
    }
  }
}

module.exports = {
  GROQ_URL,
  DEFAULT_GROQ_MODEL,
  FALLBACK_GROQ_MODELS,
  callGroqWithFallback,
  parseSseLines,
};
