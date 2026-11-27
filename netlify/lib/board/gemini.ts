import { GoogleGenAI } from '@google/genai';

export class AiNotConfiguredError extends Error {
  constructor() {
    super('AI drafting is not configured (GEMINI_API_KEY missing). You can still write minutes manually.');
    this.name = 'AiNotConfiguredError';
  }
}

export function geminiConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || '').trim());
}

export function minutesModel(): string {
  return process.env.GEMINI_MODEL_MINUTES || 'gemini-2.5-pro';
}

export function fastModel(): string {
  return process.env.GEMINI_MODEL_FAST || 'gemini-2.5-flash';
}

let client: GoogleGenAI | null = null;
function ai(): GoogleGenAI {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) throw new AiNotConfiguredError();
  if (!client) client = new GoogleGenAI({ apiKey: key });
  return client;
}

export interface JsonCallResult<T> {
  data: T;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
}

/**
 * Server-side Gemini call returning JSON that matches `schema` (standard JSON Schema).
 * Retries once on invalid JSON. Never logs prompt contents.
 */
export async function generateJson<T>(params: {
  model: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  temperature?: number;
  validate?: (raw: unknown) => T;
}): Promise<JsonCallResult<T>> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await ai().models.generateContent({
        model: params.model,
        contents: [{ role: 'user', parts: [{ text: params.user }] }],
        config: {
          systemInstruction: params.system,
          temperature: params.temperature ?? 0.2,
          responseMimeType: 'application/json',
          responseJsonSchema: params.schema,
        },
      });
      const text = res.text || '';
      const parsed = JSON.parse(text);
      const data = params.validate ? params.validate(parsed) : (parsed as T);
      return {
        data,
        model: params.model,
        inputTokens: res.usageMetadata?.promptTokenCount,
        outputTokens: res.usageMetadata?.candidatesTokenCount,
      };
    } catch (err) {
      if (err instanceof AiNotConfiguredError) throw err;
      lastErr = err;
    }
  }
  throw new Error(`AI response could not be used: ${lastErr instanceof Error ? lastErr.message.slice(0, 200) : 'unknown error'}`);
}
