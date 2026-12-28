import type { AiStatus } from '../../shared/ask';

export interface AiRequest {
  system: string;
  user: string;
  /** JSON schema the reply must follow. */
  schema: Record<string, unknown>;
  signal: AbortSignal;
}

/**
 * The AI behind Ask AI. Version 1 is a free model on this computer (docs/07 section N). A paid service such as Claude
 * can be added later as another provider without changing `AskService`.
 */
export interface AiProvider {
  status(): Promise<AiStatus>;
  /** The reply as JSON text. Throws `AiUnavailableError` when the AI cannot be reached. */
  complete(request: AiRequest): Promise<string>;
  /** Downloads the model. Calls back with 0 to 100, or null while the size is not known. */
  download(onPercent: (percent: number | null) => void, signal: AbortSignal): Promise<void>;
}

export class AiUnavailableError extends Error {
  constructor() {
    super('The AI is not available.');
    this.name = 'AiUnavailableError';
  }
}
