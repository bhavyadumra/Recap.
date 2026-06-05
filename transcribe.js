/**
 * transcribe.js — OpenAI Whisper API integration for Recap.
 * Takes a Blob of audio data and returns a diarized transcript array.
 */

/**
 * Transcribe audio using OpenAI Whisper.
 * @param {Blob} audioBlob   — Audio blob (webm/opus or ogg)
 * @param {string} apiKey    — OpenAI API key
 * @param {string[]} speakers — Known speaker names scraped from DOM (optional)
 * @returns {Promise<import('./storage.js').TranscriptLine[]>}
 */
export async function transcribeAudio(audioBlob, apiKey, speakers = []) {
  if (!apiKey) throw new Error('No OpenAI API key configured. Please add your key in Recap Settings.');
  if (!audioBlob || audioBlob.size === 0) throw new Error('No audio recorded.');

  // Whisper expects a file — wrap the blob
  const formData = new FormData();
  formData.append('file', audioBlob, 'audio.webm');
  formData.append('model', 'whisper-1');
  formData.append('response_format', 'verbose_json');
  formData.append('timestamp_granularities[]', 'segment');
  if (speakers.length > 0) {
    // Hint Whisper about the participants; helps with proper nouns
    formData.append('prompt', `Participants: ${speakers.join(', ')}.`);
  }

  let response;
  try {
    response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData,
    });
  } catch (err) {
    throw new Error(`Whisper network error: ${err.message}`);
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => 'Unknown error');
    throw new Error(`Whisper API error ${response.status}: ${errText}`);
  }

  const data = await response.json();

  /**
   * Whisper verbose_json returns segments with start/end times and text.
   * We do simple speaker diarization heuristics:
   *   - If we have scraped DOM speakers, assign segments round-robin / by pattern matching.
   *   - Otherwise label them "Speaker 1", "Speaker 2" etc by detecting pauses > 1.5s.
   */
  return diarize(data.segments ?? [], speakers);
}

/**
 * Basic heuristic diarization over Whisper segments.
 * Groups segments into speaker turns based on silence gaps (>1.5s = new turn).
 * @param {Array} segments
 * @param {string[]} speakers
 * @returns {import('./storage.js').TranscriptLine[]}
 */
function diarize(segments, speakers) {
  if (segments.length === 0) return [];

  const SILENCE_THRESHOLD = 1.5; // seconds gap = potential speaker change
  const lines = [];
  let speakerIndex = 0;
  let currentSpeaker = speakers[speakerIndex] ?? `Speaker ${speakerIndex + 1}`;
  let prevEnd = 0;
  let buffer = '';
  let bufferStart = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const gap = seg.start - prevEnd;

    if (i > 0 && gap > SILENCE_THRESHOLD) {
      // Flush buffer as one transcript line
      if (buffer.trim()) {
        lines.push({
          speaker: currentSpeaker,
          timestamp: formatTimestamp(bufferStart),
          text: buffer.trim(),
        });
        buffer = '';
      }
      // Rotate speaker (simplified — real diarization needs embeddings)
      speakerIndex = (speakerIndex + 1) % Math.max(speakers.length, 2);
      currentSpeaker = speakers[speakerIndex] ?? `Speaker ${speakerIndex + 1}`;
      bufferStart = seg.start;
    }

    if (buffer === '') bufferStart = seg.start;
    buffer += (buffer ? ' ' : '') + seg.text.trim();
    prevEnd = seg.end;
  }

  // Flush remaining
  if (buffer.trim()) {
    lines.push({
      speaker: currentSpeaker,
      timestamp: formatTimestamp(bufferStart),
      text: buffer.trim(),
    });
  }

  return lines;
}

function formatTimestamp(seconds) {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${pad(h)}:${pad(m)}:${pad(sec)}`;
  return `${pad(m)}:${pad(sec)}`;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

/**
 * Merge small audio chunks into a single webm blob.
 * @param {Blob[]} chunks
 * @returns {Blob}
 */
export function mergeAudioChunks(chunks) {
  return new Blob(chunks, { type: 'audio/webm;codecs=opus' });
}
