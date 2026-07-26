const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_APP_TITLE = 'Thunderbird';

async function createChatCompletion({ apiKey, model, messages, tools, temperature = 0.2 }) {
  if (!apiKey) {
    throw new Error('OpenRouter API key is not configured');
  }

  const response = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-Title': OPENROUTER_APP_TITLE
    },
    body: JSON.stringify({
      model,
      messages,
      ...(tools ? { tools, tool_choice: 'auto' } : {}),
      temperature
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data?.error?.message || `OpenRouter request failed with ${response.status}`);
  }

  const choice = data?.choices?.[0]?.message;
  if (!choice) {
    throw new Error('OpenRouter returned no choices');
  }

  return choice;
}

module.exports = {
  createChatCompletion
};
