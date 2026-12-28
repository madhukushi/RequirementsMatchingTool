import { z } from 'zod';
import type { AiStatus } from '../../shared/ask';
import { AiUnavailableError, type AiProvider, type AiRequest } from './AiProvider';

/** A small free model that fits an office computer with 8 GB of memory and no graphics card (1.9 GB download). */
export const localModel = 'qwen3.5:2b-q4_K_M';
export const ollamaUrl = 'http://127.0.0.1:11434';
export const ollamaSite = 'https://ollama.com/download/windows';

const tagsSchema = z.object({ models: z.array(z.object({ name: z.string() })) });
const chatSchema = z.object({ message: z.object({ content: z.string() }) });
const pullSchema = z.object({
  status: z.string().optional(),
  error: z.string().optional(),
  total: z.number().optional(),
  completed: z.number().optional(),
});

/** Only this computer is ever contacted, so customer details cannot leave it even if the address is changed. */
export function isThisComputer(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  } catch {
    return false;
  }
}

/** Ollama (ollama.com): a free program that runs AI models on the computer itself. No key, no cost, works offline. */
export class OllamaProvider implements AiProvider {
  private readonly url: string;

  constructor(
    url: string = ollamaUrl,
    private readonly model: string = localModel,
  ) {
    this.url = isThisComputer(url) ? url.replace(/\/$/, '') : ollamaUrl;
  }

  async status(): Promise<AiStatus> {
    try {
      const res = await fetch(`${this.url}/api/tags`, {
        redirect: 'error',
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return { state: 'notRunning', model: this.model };
      const { models } = tagsSchema.parse(await res.json());
      return { state: models.some((m) => m.name === this.model) ? 'ready' : 'noModel', model: this.model };
    } catch {
      return { state: 'notRunning', model: this.model };
    }
  }

  async complete({ system, user, schema, signal }: AiRequest): Promise<string> {
    let res: Response;
    try {
      res = await this.post('/api/chat', signal, {
        model: this.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        format: schema,
        stream: false,
        // Thinking first would take minutes on an office computer.
        think: false,
        keep_alive: '10m',
        options: { temperature: 0, num_ctx: 4096, num_predict: 400 },
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new AiUnavailableError();
    }
    if (!res.ok) throw new AiUnavailableError();
    const parsed = chatSchema.safeParse(await res.json());
    if (!parsed.success) throw new AiUnavailableError();
    return parsed.data.message.content;
  }

  async download(onPercent: (percent: number | null) => void, signal: AbortSignal): Promise<void> {
    const res = await this.post('/api/pull', signal, { model: this.model, stream: true });
    if (!res.ok || !res.body) throw new AiUnavailableError();
    const decoder = new TextDecoder();
    let rest = '';
    let done = false;
    const read = (line: string) => {
      if (!line.trim()) return;
      const event = pullSchema.parse(JSON.parse(line));
      if (event.error) throw new AiUnavailableError();
      if (event.status === 'success') done = true;
      onPercent(event.total ? Math.floor(((event.completed ?? 0) / event.total) * 100) : null);
    };
    const reader = res.body.getReader();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      rest += decoder.decode(chunk.value, { stream: true });
      const lines = rest.split('\n');
      rest = lines.pop() ?? '';
      lines.forEach(read);
    }
    read(rest);
    if (!done) throw new AiUnavailableError();
  }

  private post(path: string, signal: AbortSignal, body: unknown): Promise<Response> {
    return fetch(`${this.url}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      signal,
    });
  }
}
