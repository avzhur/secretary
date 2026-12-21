import type { Response } from 'express';

interface SseClient {
  res: Response;
  /** Идентификатор вкладки, если она представилась при подключении */
  clientId: string | null;
}

/** Раздача Server-Sent Events: напоминания и сигнал «данные изменились» для вкладок. */
export class SseHub {
  private clients = new Map<number, SseClient>();
  private nextId = 1;

  add(res: Response, clientId: string | null = null): number {
    const id = this.nextId++;
    this.clients.set(id, { res, clientId });
    res.on('close', () => {
      this.clients.delete(id);
    });
    return id;
  }

  broadcast(event: string, data: unknown): void {
    if (this.clients.size === 0) return;
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const [id, client] of this.clients) {
      this.send(id, client, payload);
    }
  }

  /**
   * Сообщает вкладкам, что нужно обновить данные (type — task | event | note | project | habit | settings | all).
   * Вкладка, из которой пришло изменение (exceptClientId), обновляет данные сама — ей сигнал не нужен.
   */
  changed(type: string, exceptClientId: string | null = null): void {
    if (this.clients.size === 0) return;
    const payload = `event: change\ndata: ${JSON.stringify({ type, at: new Date().toISOString() })}\n\n`;
    for (const [id, client] of this.clients) {
      if (client.clientId && client.clientId === exceptClientId) continue;
      this.send(id, client, payload);
    }
  }

  private send(id: number, client: SseClient, payload: string): void {
    try {
      client.res.write(payload);
    } catch {
      this.clients.delete(id);
    }
  }

  get size(): number {
    return this.clients.size;
  }
}
