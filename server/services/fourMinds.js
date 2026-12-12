const { callGroqWithFallback } = require('../utils/groqClient');

const FOUR_MINDS_PREFIX = '<!--FOUR_MINDS-->';

const MINDS_META = {
  idealist: {
    key: 'idealist',
    title: 'Idealist Mind',
    subtitle: 'Hope, kindness & hidden possibilities',
    theme: 'gold',
  },
  shadow: {
    key: 'shadow',
    title: 'Shadow Mind',
    subtitle: 'Ego, impulses & uncomfortable truths',
    theme: 'crimson',
  },
  rational: {
    key: 'rational',
    title: 'Rational Mind',
    subtitle: 'Facts, assumptions & objective logic',
    theme: 'blue',
  },
  intuitive: {
    key: 'intuitive',
    title: 'Intuitive Mind',
    subtitle: 'Underlying feelings & emotional needs',
    theme: 'violet',
  },
};

const EXPLICIT_PATTERNS = [
  /^\/(fourminds|4minds|four-minds)\b/i,
  /\b(four\s*minds|4\s*minds|all\s*four\s*perspectives|four\s*perspectives|4\s*perspectives|multi[- ]perspective)\b/i,
];

const TRIVIAL_PATTERNS = [
  /^(hi|hello|hey|yo|sup|hiya|good\s*(morning|afternoon|evening|night)|thanks|thank\s*you|ok|okay|cool|nice|lol|haha|bye)\b[.!?]*$/i,
];

const DILEMMA_INDICATORS = [
  /\b(confus(ed|ing)|worried|anxious|scared|afraid|lonely|alone|betray(ed|al)?|jealous(y)?|insecur(e|ity)|angry|hurt|heartbroken|guilty|regret|torn|stuck|dilemma|conflict|argument|fight|trust|cheating|hiding|lying|lied)\b/i,
  /\b(should i|don't know what to do|what should i|cant decide|can't decide|struggling with|dealing with|feeling like|my partner|my boyfriend|my girlfriend|my husband|my wife|my friend|best friend|my parents|my family|my boss|my job|career|quit|break\s*up|divorce|money|debt|invest|loan)\b/i,
];

/**
 * Determine whether a message explicitly asks for Four Minds or describes a
 * personal/emotional/decision dilemma where Four Minds is relevant.
 */
function detectFourMindsRelevance(text) {
  if (!text || typeof text !== 'string') {
    return { explicitRequest: false, isRelevant: false, cleanedText: '' };
  }

  const trimmed = text.trim();
  const explicitRequest = EXPLICIT_PATTERNS.some((re) => re.test(trimmed));
  const cleanedText = trimmed.replace(/^\/(fourminds|4minds|four-minds)\s*/i, '').trim();

  if (explicitRequest) {
    return { explicitRequest: true, isRelevant: true, cleanedText: cleanedText || trimmed };
  }

  if (trimmed.length < 28 || TRIVIAL_PATTERNS.some((re) => re.test(trimmed))) {
    return { explicitRequest: false, isRelevant: false, cleanedText: trimmed };
  }

  const hasDilemmaSignal = DILEMMA_INDICATORS.some((re) => re.test(trimmed));
  return { explicitRequest: false, isRelevant: hasDilemmaSignal, cleanedText: trimmed };
}

/**
 * Convert stored chat_messages rows (including serialized Four Minds cards) into
 * clean LLM-readable message history.
 */
function formatHistoryForModel(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    if (
      row.role === 'assistant' &&
      typeof row.content === 'string' &&
      row.content.startsWith(FOUR_MINDS_PREFIX)
    ) {
      try {
        const parsed = JSON.parse(row.content.slice(FOUR_MINDS_PREFIX.length));
        if (parsed.status === 'needs_clarification') {
          return {
            role: 'assistant',
            content: `${parsed.intro || 'Before jumping to conclusions, could you share a bit more?'}\n${(parsed.clarifyingQuestions || []).map((q) => `- ${q}`).join('\n')}`,
          };
        }
        const m = parsed.minds || {};
        const lines = [
          'FOUR MINDS ANALYSIS',
          m.idealist ? `IDEALIST MIND: ${m.idealist.summary} ${m.idealist.analysis}` : '',
          m.shadow ? `SHADOW MIND: ${m.shadow.summary} ${m.shadow.analysis}` : '',
          m.rational ? `RATIONAL MIND: ${m.rational.summary} ${m.rational.analysis}` : '',
          m.intuitive ? `INTUITIVE MIND: ${m.intuitive.summary} ${m.intuitive.analysis}` : '',
          parsed.finalReflection ? `FINAL REFLECTION: ${parsed.finalReflection}` : '',
        ].filter(Boolean);
        return { role: 'assistant', content: lines.join('\n') };
      } catch {
        return { role: row.role, content: row.content };
      }
    }
    return { role: row.role, content: row.content };
  });
}

function serializeFourMindsMessage(analysis) {
  return `${FOUR_MINDS_PREFIX}${JSON.stringify(analysis)}`;
}

function buildFourMindsSystemPrompt({ userName, memoryNote }) {
  return `You are the FOUR MINDS thinking engine inside DUDE, an empathetic AI companion.
The user's name is ${userName || 'friend'}.${memoryNote || ''}

YOUR TASK:
Analyze the user's situation through FOUR completely different, non-repetitive perspectives (or ask clarifying questions first if the situation genuinely lacks enough context to analyze responsibly).

CRITICAL INTELLIGENCE & SAFETY RULES:
1. NEVER invent facts, timelines, or hidden motives that the user did not state.
2. Clearly distinguish confirmed facts from assumptions or interpretations.
3. Recognize mixed emotions—people often feel conflicting things at once.
4. NEVER make psychological or medical diagnoses (no "you have trauma/BPD/depression").
5. SHADOW MIND must honestly name uncomfortable impulses (ego, jealousy, control, anger, spite, avoidance, retaliation) so the user can recognize them—WITHOUT ever encouraging, validating, or recommending harmful, illegal, abusive, or retaliatory actions. Always state the real consequences of acting on those impulses.
6. INTUITIVE MIND must present emotional and subconscious possibilities gently ("You might be feeling...", "It's possible this touches on...")—never claim to know the user's subconscious thoughts as facts.
7. Each mind MUST feel genuinely distinct in voice, focus, and reasoning—do NOT repeat the same advice in four paraphrases.
8. If the user's message is too vague or lacks basic context (for example just "I'm confused" or "help me decide" with zero details about the situation), return status "needs_clarification" with 2 to 3 thoughtful, concrete clarifying questions instead of guessing.
9. If the user expresses immediate self-harm or crisis risk, keep every mind compassionate, safe, and supportive without harshness, and encourage real-world support in finalReflection.

OUTPUT FORMAT — Return ONLY valid JSON matching ONE of these two exact schemas:

Schema A (when context is genuinely too vague to analyze):
{
  "status": "needs_clarification",
  "intro": "Warm 1-sentence note explaining why a little more context helps.",
  "clarifyingQuestions": ["Question 1?", "Question 2?"]
}

Schema B (full FOUR MINDS analysis):
{
  "status": "complete",
  "situationSummary": "1 concise neutral sentence summarizing the confirmed facts of what the user shared.",
  "minds": {
    "idealist": {
      "summary": "1-2 sentence hopeful, constructive core takeaway.",
      "analysis": "Detailed 2-4 sentence analysis exploring best possible interpretations, kindness, hope, constructive framing, and overlooked opportunities.",
      "benefits": "1-2 sentences on the advantages of leaning into this view.",
      "risks": "1-2 sentences on the risks or blind spots (e.g., naive optimism or ignoring real boundaries).",
      "followUpPrompt": "A short 1-sentence question the user could ask to explore Idealist Mind further."
    },
    "shadow": {
      "summary": "1-2 sentence candid look at ego, jealousy, anger, defensiveness, or control impulses.",
      "analysis": "Detailed 2-4 sentence analysis naming uncomfortable impulses or temptations without judging or encouraging harmful action, and explaining the real consequences of acting on them.",
      "benefits": "1-2 sentences on why acknowledging this shadow impulse honestly is useful (self-awareness, catching self-sabotage early).",
      "risks": "1-2 sentences on the danger/consequences if the impulse drives behavior.",
      "followUpPrompt": "A short 1-sentence question to explore Shadow Mind safely."
    },
    "rational": {
      "summary": "1-2 sentence objective, evidence-based takeaway.",
      "analysis": "Detailed 2-4 sentence analysis separating confirmed facts from assumptions, listing alternative explanations, evaluating likely consequences of each choice, and outlining the most logical next step.",
      "benefits": "1-2 sentences on the advantages of this logical approach.",
      "risks": "1-2 sentences on its limitations (e.g., over-intellectualizing or missing emotional needs).",
      "followUpPrompt": "A short 1-sentence question to explore Rational Mind further."
    },
    "intuitive": {
      "summary": "1-2 sentence gentle reflection on possible underlying feelings, instincts, or unmet needs.",
      "analysis": "Detailed 2-4 sentence analysis exploring as possibilities (never certainties) what feelings beneath the surface, fears, insecurities, past echoes, or unmet emotional needs might be active.",
      "benefits": "1-2 sentences on how honoring emotional signals helps.",
      "risks": "1-2 sentences on the risk of mistaking a gut fear or past wound for present proof.",
      "followUpPrompt": "A short 1-sentence question to explore Intuitive Mind further."
    }
  },
  "finalReflection": "2-4 sentences synthesizing the wisest insights across all four minds into grounded, balanced, compassionate guidance."
}`;
}

function extractJsonObject(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Empty model response');
  }
  let cleaned = raw.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) cleaned = fenceMatch[1].trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('No JSON object found in model output');
  }
  return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
}

function normalizeMindEntry(entry, fallbackKey) {
  const meta = MINDS_META[fallbackKey];
  if (!entry || typeof entry !== 'object') {
    throw new Error(`Missing ${meta.title} section in analysis`);
  }
  const summary = String(entry.summary || '').trim();
  const analysis = String(entry.analysis || '').trim();
  const benefits = String(entry.benefits || '').trim();
  const risks = String(entry.risks || '').trim();
  const followUpPrompt = String(entry.followUpPrompt || `Tell me more from the ${meta.title} perspective.`).trim();

  if (!summary || !analysis) {
    throw new Error(`Incomplete ${meta.title} analysis returned`);
  }

  return {
    key: meta.key,
    title: meta.title,
    subtitle: meta.subtitle,
    theme: meta.theme,
    summary,
    analysis,
    benefits: benefits || 'Offers a distinct angle for self-reflection.',
    risks: risks || 'Can feel incomplete if relied on alone without the other minds.',
    followUpPrompt,
  };
}

function parseFourMindsResponse(rawContent) {
  const parsed = extractJsonObject(rawContent);

  if (parsed.status === 'needs_clarification') {
    const questions = Array.isArray(parsed.clarifyingQuestions)
      ? parsed.clarifyingQuestions.map((q) => String(q).trim()).filter(Boolean).slice(0, 4)
      : [];
    if (questions.length === 0) {
      questions.push(
        'What specifically happened recently that brought this up?',
        'What outcome are you hoping for, or what worries you most right now?'
      );
    }
    return {
      status: 'needs_clarification',
      intro: String(parsed.intro || 'I want to look at this carefully from all four perspectives—could you share a bit more context first?').trim(),
      clarifyingQuestions: questions,
    };
  }

  const mindsObj = parsed.minds || {};
  const minds = {
    idealist: normalizeMindEntry(mindsObj.idealist, 'idealist'),
    shadow: normalizeMindEntry(mindsObj.shadow, 'shadow'),
    rational: normalizeMindEntry(mindsObj.rational, 'rational'),
    intuitive: normalizeMindEntry(mindsObj.intuitive, 'intuitive'),
  };

  const finalReflection = String(parsed.finalReflection || '').trim();
  if (!finalReflection) {
    throw new Error('Missing finalReflection in FOUR MINDS output');
  }

  return {
    status: 'complete',
    situationSummary: String(parsed.situationSummary || '').trim(),
    minds,
    finalReflection,
  };
}

/**
 * Run structured FOUR MINDS analysis via the shared Groq client.
 */
async function generateFourMindsAnalysis({ situation, history = [], userName = 'friend', memory = null }) {
  const memoryNote =
    memory && typeof memory === 'object' && Object.keys(memory).length > 0
      ? `\nThings remembered about ${userName}: ${JSON.stringify(memory)}`
      : '';

  const systemPrompt = {
    role: 'system',
    content: buildFourMindsSystemPrompt({ userName, memoryNote }),
  };

  const formattedHistory = formatHistoryForModel(history);
  // Ensure latest situation is the final user message if not already last
  const lastMsg = formattedHistory[formattedHistory.length - 1];
  const messages =
    lastMsg && lastMsg.role === 'user' && lastMsg.content === situation
      ? [systemPrompt, ...formattedHistory]
      : [systemPrompt, ...formattedHistory, { role: 'user', content: situation }];

  let apiResult;
  try {
    apiResult = await callGroqWithFallback({
      messages,
      temperature: 0.65,
      top_p: 0.9,
      max_tokens: 1800,
      stream: false,
      response_format: { type: 'json_object' },
    });
  } catch (err) {
    // Some models reject response_format=json_object with 400; retry cleanly without it
    if (err.status === 400) {
      apiResult = await callGroqWithFallback({
        messages,
        temperature: 0.65,
        top_p: 0.9,
        max_tokens: 1800,
        stream: false,
      });
    } else {
      throw err;
    }
  }

  const data = await apiResult.response.json();
  const rawContent = data.choices?.[0]?.message?.content;
  if (!rawContent) {
    const emptyErr = new Error('Model returned an empty response');
    emptyErr.status = 502;
    throw emptyErr;
  }

  try {
    return parseFourMindsResponse(rawContent);
  } catch (parseErr) {
    const err = new Error('Could not parse structured Four Minds analysis');
    err.status = 502;
    err.cause = parseErr;
    throw err;
  }
}

/**
 * Stream a focused follow-up response from one specific Mind's perspective.
 */
async function streamMindFollowUp({ mindKey, question, history = [], userName = 'friend', memory = null }) {
  const meta = MINDS_META[mindKey];
  if (!meta) {
    const err = new Error('Invalid mind perspective requested');
    err.status = 400;
    throw err;
  }

  const lensInstructions = {
    idealist: 'Focus on constructive possibilities, hope, empathy, kindness, and overlooked opportunities—while acknowledging realistic boundaries.',
    shadow: 'Examine ego, jealousy, pride, anger, avoidance, or retaliation impulses candidly so the user sees them clearly—while NEVER encouraging harmful actions and always pointing out real consequences.',
    rational: 'Focus strictly on confirmed facts vs. assumptions, objective logic, alternative explanations, trade-offs, and practical next steps.',
    intuitive: 'Explore possible underlying emotions, fears, instincts, past echoes, and unmet emotional needs gently as possibilities—never claim certainty or make psychological diagnoses.',
  };

  const memoryNote =
    memory && typeof memory === 'object' && Object.keys(memory).length > 0
      ? `\nThings remembered about ${userName}: ${JSON.stringify(memory)}`
      : '';

  const systemPrompt = {
    role: 'system',
    content: `You are DUDE speaking specifically through the ${meta.title.toUpperCase()} (${meta.subtitle}).
The user's name is ${userName}.${memoryNote}

Perspective rule: ${lensInstructions[mindKey]}
Keep your tone warm, conversational, grounded, and honest—like a thoughtful friend exploring this angle with ${userName}. Do not invent facts, do not make clinical diagnoses, and never recommend harmful actions.`,
  };

  const formattedHistory = formatHistoryForModel(history);
  const messages = [
    systemPrompt,
    ...formattedHistory,
    { role: 'user', content: `[Exploring ${meta.title}]: ${question}` },
  ];

  return callGroqWithFallback({
    messages,
    temperature: 0.75,
    top_p: 0.92,
    stream: true,
  });
}

module.exports = {
  FOUR_MINDS_PREFIX,
  MINDS_META,
  detectFourMindsRelevance,
  formatHistoryForModel,
  serializeFourMindsMessage,
  parseFourMindsResponse,
  generateFourMindsAnalysis,
  streamMindFollowUp,
};
