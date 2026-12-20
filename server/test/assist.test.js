// Unit tests for the AI-assist features: parsing model output and building prompts (no network, no database).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import './helpers.js';

const { parseJSONLoose, cleanDraft, formatTranscript } = await import('../src/services/assist/llm.js');
const { buildSuggestReplyPrompt, buildPolishPrompt } = await import('../src/services/assist/copilot.js');
const { normalizeInsights } = await import('../src/services/assist/insights.js');
const { buildQuestionItems, selectItems, buildGapsPrompt, normalizeGaps } = await import('../src/services/assist/gaps.js');
const { normalizeQuestions } = await import('../src/services/assist/questions.js');

const at = (minute) => new Date(Date.UTC(2026, 11, 1, 10, minute));

describe('model output parsing', () => {
  it('finds JSON inside code fences or surrounding chatter', () => {
    assert.deepEqual(parseJSONLoose('{"a":1}'), { a: 1 });
    assert.deepEqual(parseJSONLoose('Sure! Here it is:\n```json\n{"gaps": [{"q": "x"}]}\n```\nAnything else?'), { gaps: [{ q: 'x' }] });
    assert.deepEqual(parseJSONLoose('["one", "two"]'), ['one', 'two']);
    assert.equal(parseJSONLoose('no json here'), null);
    assert.equal(parseJSONLoose(undefined), null);
  });

  it('cleans labels and quotes around drafted replies', () => {
    assert.equal(cleanDraft('Reply: "Thanks for waiting, Priya!"'), 'Thanks for waiting, Priya!');
    assert.equal(cleanDraft('  Plain answer.  '), 'Plain answer.');
  });

  it('formats a transcript, skipping system notes and errors and keeping the newest lines', () => {
    const transcript = formatTranscript([
      { role: 'ai', content: 'Hi! How can I help?', isGreeting: true },
      { role: 'visitor', content: 'My order\n arrived damaged' },
      { role: 'system', content: 'Transferred to a human agent' },
      { role: 'ai', content: 'Sorry, something broke', isError: true },
      { role: 'agent', content: 'I will send a replacement.', agent: { name: 'Asha' } },
    ]);
    assert.equal(transcript, 'AI assistant: Hi! How can I help?\nCustomer: My order arrived damaged\nAgent (Asha): I will send a replacement.');
    const long = formatTranscript(
      Array.from({ length: 50 }, (_, i) => ({ role: 'visitor', content: `message ${i}` })),
      { maxChars: 40 },
    );
    assert.ok(long.endsWith('message 49') && !long.includes('message 0\n'));
  });
});

describe('agent copilot prompts', () => {
  const bot = { tone: 'professional', instructions: 'Never promise delivery dates.' };

  it('grounds the drafted reply in knowledge and the customer language', () => {
    const { system, messages } = buildSuggestReplyPrompt({
      bot,
      orgName: 'Acme',
      agentName: 'Asha',
      contexts: [{ title: 'Refund policy', text: 'Refunds within 30 days.' }],
      transcript: 'Customer: Refund?',
    });
    assert.match(system, /Asha at Acme/);
    assert.match(system, /do not introduce the agent/);
    assert.match(system, /polite and professional/);
    assert.match(system, /same language and script \(alphabet\) the customer/);
    assert.match(system, /Never promise delivery dates/);
    assert.match(system, /\[1\] Refund policy\nRefunds within 30 days\./);
    assert.match(messages[0].content, /Customer: Refund\?/);
  });

  it('says so when no knowledge matched, and polishing keeps facts', () => {
    assert.match(buildSuggestReplyPrompt({ bot, orgName: 'Acme', contexts: [], transcript: '' }).system, /Nothing relevant was found/);
    const polish = buildPolishPrompt({ draft: 'pls wait 2 days', transcript: 'Customer: kyare aavse?' });
    assert.match(polish.system, /Keep the meaning, facts, numbers/);
    assert.match(polish.messages[0].content, /Draft reply:\npls wait 2 days$/);
  });
});

describe('conversation insights', () => {
  it('validates the summary JSON', () => {
    assert.deepEqual(normalizeInsights({ summary: ' Wants a refund ', sentiment: 'Frustrated', topic: 'Refund', nextStep: 'Approve it' }), {
      summary: 'Wants a refund',
      sentiment: 'frustrated',
      topic: 'Refund',
      nextStep: 'Approve it',
    });
    assert.equal(normalizeInsights({ summary: 'x', sentiment: 'furious' }).sentiment, 'neutral');
    assert.equal(normalizeInsights({ sentiment: 'neutral' }), null);
  });
});

describe('knowledge gaps', () => {
  const conversations = [{ _id: 'c1', handedOffAt: at(5) }, { _id: 'c2' }];
  const messages = [
    { _id: 'm1', conversation: 'c1', role: 'ai', content: 'Welcome!', isGreeting: true, createdAt: at(0) },
    { _id: 'm2', conversation: 'c1', role: 'visitor', content: 'Do you ship to Dubai?', createdAt: at(1) },
    { _id: 'm3', conversation: 'c1', role: 'ai', content: "I don't have that information.", createdAt: at(2) },
    { _id: 'm4', conversation: 'c1', role: 'system', content: 'Transferred', createdAt: at(5) },
    { _id: 'm5', conversation: 'c1', role: 'agent', content: 'Yes, we ship to the UAE in 7 days.', createdAt: at(6) },
    { _id: 'm6', conversation: 'c2', role: 'visitor', content: 'hi', createdAt: at(1) },
    { _id: 'm7', conversation: 'c2', role: 'visitor', content: 'What are your store hours?', createdAt: at(2) },
    { _id: 'm8', conversation: 'c2', role: 'ai', content: 'We are open 9 to 7.', feedback: 'up', createdAt: at(3) },
  ];

  it('pairs questions with what happened next and flags the handoff trigger', () => {
    const items = buildQuestionItems(messages, conversations);
    assert.equal(items.length, 2); // "hi" is skipped
    const [dubai, hours] = items;
    assert.equal(dubai.question, 'Do you ship to Dubai?');
    assert.equal(dubai.handedOff, true);
    assert.equal(dubai.agent, 'Yes, we ship to the UAE in 7 days.');
    assert.equal(hours.feedback, 'up');
    assert.equal(hours.handedOff, false);
    // Questions with warning signs are analysed first.
    assert.equal(selectItems(items, 1)[0].question, 'Do you ship to Dubai?');
  });

  it('leaves out questions the team already answered or dismissed', () => {
    const reviewed = messages.map((m) => (m._id === 'm2' ? { ...m, gapReviewedAt: at(30) } : m));
    const items = buildQuestionItems(reviewed, conversations);
    assert.deepEqual(
      items.map((i) => [i.question, i.ai]),
      [['What are your store hours?', 'We are open 9 to 7.']],
    );
  });

  it('builds a numbered prompt with signals', () => {
    const { system, prompt } = buildGapsPrompt({ orgName: 'Acme', items: buildQuestionItems(messages, conversations) });
    assert.match(system, /find knowledge gaps/);
    assert.match(prompt, /\[1\] Customer: Do you ship to Dubai\?\n {4}AI: I don't have that information\.\n {4}Agent: Yes, we ship/);
    assert.match(prompt, /Signals: handed to a human/);
  });

  it('keeps only gaps grounded in real chats and maps examples back', () => {
    const items = buildQuestionItems(messages, conversations);
    const gaps = normalizeGaps(
      {
        gaps: [
          { topic: 'Shipping abroad', question: 'Do you ship internationally?', examples: [1, 1, '1'], draftAnswer: 'Yes — UAE in 7 days.' },
          { topic: 'Invented', question: 'Made up?', examples: [99] },
          { question: '', examples: [1] },
        ],
      },
      items,
    );
    assert.equal(gaps.length, 1);
    assert.deepEqual(gaps[0], {
      topic: 'Shipping abroad',
      question: 'Do you ship internationally?',
      examples: ['Do you ship to Dubai?'],
      count: 1,
      draftAnswer: 'Yes — UAE in 7 days.',
      messageIds: ['m2'],
    });
  });
});

describe('suggested questions', () => {
  it('cleans numbering, duplicates and empties', () => {
    assert.deepEqual(normalizeQuestions({ questions: ['1. How long is shipping?', 'how long is shipping?', '', '- Can I return items?', 'x'] }), [
      'How long is shipping?',
      'Can I return items?',
    ]);
    const five = ['Shipping cost?', 'Return policy?', 'Store hours?', 'Payment options?', 'Gift wrap?'];
    assert.deepEqual(normalizeQuestions(five, 4), five.slice(0, 4));
  });
});
