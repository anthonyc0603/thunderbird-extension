const { createChatCompletion } = require('./openrouterService');

const MODEL = 'google/gemini-3-flash-preview';
const BATCH_SIZE = 40; // max emails per classification call

/**
 * Ask Gemini to classify a batch of emails as unsolicited or not.
 * Returns the indices (0-based) of emails it considers unsolicited.
 */
async function classifyBatch(emails, apiKey, hints = []) {
  const list = emails.map((e, i) => {
    const date = e.date ? new Date(e.date).toDateString() : '';
    return `${i}. From: ${e.author} | Subject: ${e.subject} | Date: ${date} | Folder: ${e.folderName}`;
  }).join('\n');

  const hintsSection = hints.length > 0
    ? [
        '',
        'Additional hints from the user about what to consider unsolicited:',
        ...hints.map((h) => `- ${h}`),
      ].join('\n')
    : '';

  const prompt = [
    'You are classifying emails as SOLICITED or UNSOLICITED.',
    'UNSOLICITED includes: spam, cold outreach, marketing, promotional offers, newsletters the user did not explicitly request, automated alerts from services, social network notifications, and any email the recipient did not actively request.',
    'SOLICITED includes: replies to emails the user sent, personal correspondence, transactional emails directly related to an action the user took (e.g. order confirmation they placed, password reset they requested).',
    hintsSection,
    '',
    'Here are the emails (index. From | Subject | Date | Folder):',
    list,
    '',
    'Respond with ONLY a JSON object in this exact format (no markdown, no explanation):',
    '{"unsolicited": [0, 2, 5]}',
    'where the array contains the 0-based indices of emails you classify as UNSOLICITED.',
    'If all are solicited respond with {"unsolicited": []}.',
  ].join('\n');

  const response = await createChatCompletion({
    apiKey,
    model: MODEL,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.1,
  });

  const text = (response.content || '').trim();

  // Strip markdown code fences if present
  const cleaned = text.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '').trim();

  try {
    const parsed = JSON.parse(cleaned);
    const indices = Array.isArray(parsed.unsolicited) ? parsed.unsolicited : [];
    return indices.filter((i) => Number.isInteger(i) && i >= 0 && i < emails.length);
  } catch {
    throw new Error(`Gemini returned unparseable response: ${text.slice(0, 200)}`);
  }
}

/**
 * Classify all messages, returning each annotated with { unsolicited: true/false }.
 */
async function classifyUnsolicited(messages, apiKey, hints = []) {
  if (!apiKey) {
    throw new Error('OpenRouter API key not set — configure it in the extension Settings tab');
  }

  const annotated = messages.map((m) => ({ ...m, unsolicited: false }));

  // Process in batches
  for (let start = 0; start < messages.length; start += BATCH_SIZE) {
    const batch = messages.slice(start, start + BATCH_SIZE);
    const unsolicitedIndices = await classifyBatch(batch, apiKey, hints);
    for (const idx of unsolicitedIndices) {
      annotated[start + idx].unsolicited = true;
    }
  }

  return annotated;
}

module.exports = { classifyUnsolicited };
