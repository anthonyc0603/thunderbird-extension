const { runtime } = require('../runtime');
const { createChatCompletion } = require('./openrouterService');
const { searchEmail } = require('./emailToolService');

const REACT_MODEL = 'google/gemini-3-flash-preview';

const SYSTEM_PROMPT = [
  'You are a professional personal assistant.',
  'You are excellent at organizing documents, retrieving relevant details from documents efficiently, and gathering relevant information from email accounts.',
  'When solving a user request, reason step-by-step and use tools whenever useful.',
  'Tool result quality matters more than speed. Be accurate and concise in final answers.',
  'When searching email, use simple fullText search queries (keywords and phrases only - no boolean operators or complex syntax).',
  'Each email in search results has a "ref" field (e.g. ref:1, ref:2). When your final answer mentions a specific email, append its reference marker immediately after in the format [ref:N]. Example: "The invoice was sent on March 5th [ref:3]."',
].join(' ');

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'search_email',
      description: 'Search email inbox and sent folders using a fullText search query. Returns matching messages with subject, author, recipients, date, folder, and a body snippet.',
      parameters: {
        type: 'object',
        properties: {
          filter: {
            type: 'string',
            description: 'Simple fullText search query (keywords and phrases, no boolean operators).'
          }
        },
        required: ['filter']
      }
    }
  }
];

function parseToolArguments(rawArgs) {
  if (!rawArgs) {
    return {};
  }

  try {
    return JSON.parse(rawArgs);
  } catch {
    return {};
  }
}

async function runQuestion(questionId, question) {
  const openrouterApiKey = runtime.clientSettings.openrouterApiKey;
  if (!openrouterApiKey) {
    throw new Error('OpenRouter API key is not set in extension settings');
  }

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: question }
  ];

  // Running ref counter and map: { [N]: { subject, author, date, glodaId } }
  let refCounter = 0;
  const emailRefs = {};

  for (let round = 0; round < 6; round += 1) {
    const assistantMessage = await createChatCompletion({
      apiKey: openrouterApiKey,
      model: REACT_MODEL,
      messages,
      tools: TOOLS,
      temperature: 0.2
    });

    const toolCalls = assistantMessage.tool_calls || [];

    if (toolCalls.length === 0) {
      const finalText = assistantMessage.content || 'No answer returned.';
      runtime.reactBroadcast?.({
        type: 'react-final',
        questionId,
        answer: finalText,
        emailRefs,
        sentAt: new Date().toISOString()
      });

      return finalText;
    }

    messages.push({
      role: 'assistant',
      content: assistantMessage.content || '',
      tool_calls: toolCalls
    });

    for (const toolCall of toolCalls) {
      const toolName = toolCall.function?.name;
      const toolArgs = parseToolArguments(toolCall.function?.arguments);

      if (toolName !== 'search_email') {
        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: JSON.stringify({ error: `Unknown tool: ${toolName}` })
        });
        continue;
      }

      const filter = String(toolArgs.filter || '').trim();
      runtime.reactBroadcast?.({
        type: 'react-step',
        questionId,
        stepNumber: round + 1,
        message: `Searching email with filter: ${filter || '(empty)'}`,
        sentAt: new Date().toISOString()
      });

      let toolResult;
      try {
        toolResult = await searchEmail(filter);
        // Assign sequential ref numbers to each message so Gemini can cite them
        if (Array.isArray(toolResult.messages)) {
          toolResult.messages = toolResult.messages.map((m) => {
            refCounter += 1;
            const ref = refCounter;
            emailRefs[ref] = {
              subject: m.subject || '',
              author: m.author || '',
              date: m.date || null,
              glodaId: m.glodaId || null,
            };
            return { ...m, ref };
          });
        }
      } catch (error) {
        toolResult = { error: error.message };
      }

      messages.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content: JSON.stringify(toolResult)
      });
    }
  }

  const fallback = 'I could not complete the full reasoning loop in time.';
  runtime.reactBroadcast?.({
    type: 'react-final',
    questionId,
    answer: fallback,
    emailRefs,
    sentAt: new Date().toISOString()
  });
  return fallback;
}

module.exports = {
  runQuestion
};
