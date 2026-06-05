/**
 * summarize.js — Claude API integration with structured JSON prompt.
 * Returns a structured MeetingSummary payload from a transcript.
 */

const CLAUDE_MODEL = 'claude-sonnet-4-20250514';
const CLAUDE_API   = 'https://api.anthropic.com/v1/messages';

/**
 * @param {import('./storage.js').TranscriptLine[]} transcript
 * @param {string} meetingTitle
 * @param {string} apiKey   — Anthropic API key
 * @returns {Promise<{overview: string, keyDecisions: string[], actionItems: import('./storage.js').ActionItem[]}>}
 */
export async function summarizeMeeting(transcript, meetingTitle, apiKey) {
  if (!apiKey) throw new Error('No Claude API key configured. Please add your key in Recap Settings.');
  if (!transcript || transcript.length === 0) throw new Error('Transcript is empty — nothing to summarize.');

  const transcriptText = transcript
    .map(l => `[${l.timestamp}] ${l.speaker}: ${l.text}`)
    .join('\n');

  const systemPrompt = `You are an expert meeting analyst. Your job is to analyze meeting transcripts and produce structured, actionable summaries.

Always respond with a single valid JSON object. No markdown fences, no extra text — pure JSON only.

JSON schema:
{
  "overview": "string — 3-5 sentence paragraph summarizing the meeting purpose, key topics, and outcome",
  "keyDecisions": ["string", ...],   // 3-8 concise bullet strings describing important decisions made
  "actionItems": [
    {
      "owner": "string — full name of person responsible (from transcript)",
      "initials": "string — 2-letter initials e.g. AR",
      "task": "string — clear, specific task description",
      "deadline": "string — day name like Mon/Tue/Wed/Thu/Fri, or a date, or 'TBD' if not mentioned"
    },
    ...
  ]
}

Rules:
- Action items MUST have real speaker names from the transcript. Never use 'Someone' or 'TBD' for owner.
- If no deadline is explicitly mentioned, use 'TBD'.
- Key decisions should be declarative statements (e.g. "Agreed to move launch to Q4").
- Be concise and professional. Avoid filler phrases.`;

  const userMessage = `Meeting: "${meetingTitle}"

Transcript:
${transcriptText}

Please analyze this meeting and return the structured JSON summary.`;

  let response;
  try {
    response = await fetch(CLAUDE_API, {
      method: 'POST',
      headers: {
        'Content-Type':            'application/json',
        'x-api-key':               apiKey,
        'anthropic-version':       '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: 2048,
        system: systemPrompt,
        messages: [{ role: 'user', content: userMessage }],
      }),
    });
  } catch (err) {
    throw new Error(`Claude network error: ${err.message}`);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => 'Unknown error');
    throw new Error(`Claude API error ${response.status}: ${errText}`);
  }

  const data = await response.json();
  const rawText = data.content?.[0]?.text ?? '';

  let parsed;
  try {
    // Strip any accidental markdown fences
    const clean = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    parsed = JSON.parse(clean);
  } catch (err) {
    throw new Error(`Failed to parse Claude response as JSON: ${rawText.slice(0, 200)}`);
  }

  // Hydrate action items with IDs and done=false
  const actionItems = (parsed.actionItems ?? []).map((a, i) => ({
    id:        `ai_${Date.now()}_${i}`,
    owner:     a.owner     ?? 'Unknown',
    initials:  a.initials  ?? toInitials(a.owner),
    task:      a.task      ?? '',
    deadline:  a.deadline  ?? 'TBD',
    done:      false,
  }));

  return {
    overview:     parsed.overview     ?? '',
    keyDecisions: parsed.keyDecisions ?? [],
    actionItems,
  };
}

function toInitials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0]?.toUpperCase() ?? '')
    .join('');
}
