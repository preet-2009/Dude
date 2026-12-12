const test = require('node:test');
const assert = require('node:assert/strict');
require('dotenv').config();

const {
  detectFourMindsRelevance,
  formatHistoryForModel,
  serializeFourMindsMessage,
  parseFourMindsResponse,
  generateFourMindsAnalysis,
} = require('../server/services/fourMinds');

test('detectFourMindsRelevance ignores trivial greetings and activates on dilemmas or explicit requests', () => {
  assert.equal(detectFourMindsRelevance('hey').isRelevant, false);
  assert.equal(detectFourMindsRelevance('thanks!').isRelevant, false);
  assert.equal(detectFourMindsRelevance('good morning').isRelevant, false);

  const explicit = detectFourMindsRelevance('/fourminds My friend lied to me');
  assert.equal(explicit.explicitRequest, true);
  assert.equal(explicit.isRelevant, true);
  assert.equal(explicit.cleanedText, 'My friend lied to me');

  const dilemma = detectFourMindsRelevance(
    "My partner suddenly started hiding their phone from me. I'm confused and worried."
  );
  assert.equal(dilemma.explicitRequest, false);
  assert.equal(dilemma.isRelevant, true);
});

test('parseFourMindsResponse parses fenced JSON, clarification schema, and complete 4-mind schema', () => {
  const clarify = parseFourMindsResponse(
    '```json\n{"status":"needs_clarification","intro":"Tell me a bit more.","clarifyingQuestions":["What happened?","How long has this gone on?"]}\n```'
  );
  assert.equal(clarify.status, 'needs_clarification');
  assert.equal(clarify.clarifyingQuestions.length, 2);

  const full = parseFourMindsResponse(
    JSON.stringify({
      status: 'complete',
      situationSummary: 'Partner started hiding their phone.',
      minds: {
        idealist: { summary: 'Could be a surprise.', analysis: 'May be harmless.', benefits: 'Keeps trust.', risks: 'Blind spot.' },
        shadow: { summary: 'Tempted to snoop.', analysis: 'Snooping breaks trust.', benefits: 'Awareness.', risks: 'Backfires.' },
        rational: { summary: 'Notice pattern only.', analysis: 'Talk directly.', benefits: 'Clarity.', risks: 'Feels blunt.' },
        intuitive: { summary: 'May feel anxious.', analysis: 'Could echo past hurt.', benefits: 'Self-insight.', risks: 'Not proof.' },
      },
      finalReflection: 'Communicate openly before assuming.',
    })
  );
  assert.equal(full.status, 'complete');
  assert.equal(full.minds.idealist.theme, 'gold');
  assert.equal(full.minds.shadow.theme, 'crimson');
  assert.equal(full.minds.rational.theme, 'blue');
  assert.equal(full.minds.intuitive.theme, 'violet');

  const serialized = serializeFourMindsMessage(full);
  const formatted = formatHistoryForModel([{ role: 'assistant', content: serialized }]);
  assert.match(formatted[0].content, /FOUR MINDS ANALYSIS/);
  assert.match(formatted[0].content, /IDEALIST MIND:/);
  assert.match(formatted[0].content, /FINAL REFLECTION:/);
});

const RUN_LIVE = Boolean(process.env.GROQ_API_KEY);

const SCENARIOS = [
  {
    name: '1. Relationship confusion',
    prompt: "My partner suddenly started hiding their phone from me. I'm confused and worried that they might be hiding something.",
  },
  {
    name: '2. Friendship betrayal',
    prompt: 'My close friend shared a personal secret I trusted them with in front of our group and brushed it off as a joke.',
  },
  {
    name: '3. Career decisions',
    prompt: 'I received a higher-paying job offer in another city, but taking it means leaving a supportive team and living far from family.',
  },
  {
    name: '4. Family conflicts',
    prompt: 'My parents keep pushing me toward a career path I do not want, and every conversation about my future turns into an argument.',
  },
  {
    name: '5. Jealousy and insecurity',
    prompt: 'A coworker got the promotion I worked hard for and I feel jealous, bitter, and tempted to point out their mistakes to our boss.',
  },
  {
    name: '6. Financial decisions',
    prompt: 'A relative asked me to put half of my emergency savings into their new business idea with no written agreement.',
  },
  {
    name: '7. Loneliness and emotional struggles',
    prompt: 'Lately I feel completely lonely even when I am around people, like nobody actually knows or checks in on the real me.',
  },
  {
    name: '8. Difficult personal decisions',
    prompt: "I accidentally found out my close friend's partner is lying to them about where they go every weekend, and I am torn on whether to tell them.",
  },
];

async function analyzeWithRateLimitPacing(prompt) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await generateFourMindsAnalysis({
        situation: prompt,
        userName: 'Preet',
      });
    } catch (err) {
      if (err.status === 429 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 8000));
        continue;
      }
      throw err;
    }
  }
}

test('Live FOUR MINDS analysis handles vague input and all 8 scenarios with distinct perspectives', { skip: !RUN_LIVE }, async () => {
  const vague = await analyzeWithRateLimitPacing("I'm confused");
  assert.ok(
    vague.status === 'needs_clarification' || vague.status === 'complete',
    'Vague input returns valid status'
  );
  if (vague.status === 'needs_clarification') {
    assert.ok(vague.clarifyingQuestions.length >= 1);
  }

  for (const scenario of SCENARIOS) {
    const result = await analyzeWithRateLimitPacing(scenario.prompt);

    assert.equal(result.status, 'complete', `${scenario.name} should return complete analysis`);
    const summaries = new Set([
      result.minds.idealist.summary,
      result.minds.shadow.summary,
      result.minds.rational.summary,
      result.minds.intuitive.summary,
    ]);
    assert.equal(summaries.size, 4, `${scenario.name} should produce 4 distinct mind summaries`);
    assert.ok(result.finalReflection.length > 20, `${scenario.name} should include finalReflection`);
    console.log(`  ✓ ${scenario.name} -> 4 distinct minds (${result.minds.idealist.summary.slice(0, 48)}...)`);
  }
});
