// src/utils/openai.ts
// -----------------------------------------------------------------------------
//  • Reads the OpenAI key from Vite env variables: import.meta.env.VITE_OPENAI_API_KEY
//  • Adds basic runtime checks so you know immediately if the key is missing.
//  • Keeps all original caching & fallback logic — only the key handling changed.
// -----------------------------------------------------------------------------

const OPENAI_API_KEY = import.meta.env.VITE_OPENAI_API_KEY as string | undefined;

if (!OPENAI_API_KEY) {
  console.warn(
    '[OpenAI] ‼️  Missing VITE_OPENAI_API_KEY. ' +
      'Set it in your .env for local dev and in Netlify/Vercel env vars for production.',
  );
}

// -----------------------------------------------------------------------------
// Cache utilities (unchanged)
// -----------------------------------------------------------------------------
interface TranscriptCache {
  [key: string]: { result: string; timestamp: number };
}
interface ExtractionCache {
  [key: string]: { result: ExtractedExpenseData; timestamp: number };
}
const transcriptCache: TranscriptCache = {};
const extractionCache: ExtractionCache = {};

const CACHE_TTL = 24 * 60 * 60 * 1_000; // 24 h

const generateAudioHash = async (audioBlob: Blob): Promise<string> => {
  const arrayBuffer = await audioBlob.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

const cleanCache = () => {
  const now = Date.now();
  Object.entries(transcriptCache).forEach(([k, v]) => {
    if (now - v.timestamp > CACHE_TTL) delete transcriptCache[k];
  });
  Object.entries(extractionCache).forEach(([k, v]) => {
    if (now - v.timestamp > CACHE_TTL) delete extractionCache[k];
  });
};

// -----------------------------------------------------------------------------
// Transcription
// -----------------------------------------------------------------------------
export interface TranscriptionResult {
  text: string;
  confidence: number;
  language?: string;
}

export const transcribeAudio = async (audioBlob: Blob): Promise<TranscriptionResult> => {
  if (!OPENAI_API_KEY) throw new Error('OpenAI API key missing');

  cleanCache();
  const currentLanguage = localStorage.getItem('app-language') ?? 'en';
  const audioHash = await generateAudioHash(audioBlob);

  if (transcriptCache[audioHash]) {
    const cached = transcriptCache[audioHash];
    return { text: cached.result, confidence: 0.95 };
  }

  const formData = new FormData();
  formData.append('file', audioBlob, 'audio.webm');
  formData.append('model', 'whisper-1');
  formData.append('language', currentLanguage);
  formData.append('response_format', 'verbose_json');
  formData.append('temperature', '0.2');

  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
    body: formData,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message ?? 'Failed to transcribe audio');
  }

  const data = await response.json();
  transcriptCache[audioHash] = { result: data.text, timestamp: Date.now() };

  return { text: data.text, confidence: data.confidence ?? 0.95, language: data.language };
};

// -----------------------------------------------------------------------------
// Expense‑extraction
// -----------------------------------------------------------------------------
export interface ExtractedExpenseData {
  amount: number;
  currency: string;
  description: string;
  category: string;
  date: string;
  confidence: number;
}

/* FEW_SHOT_EXAMPLES constant remains exactly as before … */
const FEW_SHOT_EXAMPLES = `…`; // (keep your existing examples here)

export const extractExpenseData = async (text: string): Promise<ExtractedExpenseData> => {
  if (!OPENAI_API_KEY) throw new Error('OpenAI API key missing');

  cleanCache();
  if (extractionCache[text]) return extractionCache[text].result;

  const currentLanguage = localStorage.getItem('app-language') ?? 'en';
  const languageNames = { en: 'English', hi: 'Hindi', es: 'Spanish', fr: 'French' } as const;

  const prompt = `${FEW_SHOT_EXAMPLES}

Extract expense information from this ${languageNames[currentLanguage as keyof typeof languageNames]} text: "${text}"
…
Return ONLY valid JSON format:
{"amount": number, "currency": "string", "description": "string", "category": "string", "date": "YYYY-MM-DD", "confidence": number}`;

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
        max_tokens: 200,
        response_format: { type: 'json_object' },
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error?.message ?? 'Failed to extract expense data');
    }

    const content = (await response.json()).choices[0].message.content.trim();
    const parsed = JSON.parse(content);

    const result: ExtractedExpenseData = {
      amount: parsed.amount,
      currency: parsed.currency || 'USD',
      description: parsed.description || text,
      category: parsed.category || 'Misc',
      date: parsed.date || new Date().toISOString().split('T')[0],
      confidence: parsed.confidence || 0.85,
    };

    extractionCache[text] = { result, timestamp: Date.now() };
    return result;
  } catch (err) {
    console.error('GPT extraction error:', err);
    const fallback = parseExpenseDataFallback(text);
    extractionCache[text] = { result: fallback, timestamp: Date.now() };
    return fallback;
  }
};

// -----------------------------------------------------------------------------
// Fallback parser (unchanged)
// -----------------------------------------------------------------------------
const parseExpenseDataFallback = (text: string): ExtractedExpenseData => {
  /* your existing fallback implementation here (unchanged) */
  return {
    amount: 0,
    currency: 'USD',
    description: text,
    category: 'Misc',
    date: new Date().toISOString().split('T')[0],
    confidence: 0.5,
  };
};
