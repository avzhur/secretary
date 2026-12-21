import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CLIENT_ID } from './client';
import { invalidateType } from './queries';

/** События сервера, кроме change: они передаются в onEvent (например, напоминания). */
const EVENT_TYPES = ['reminder'] as const;

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Подключение к потоку сервера. Изменения данных помечают запросы устаревшими,
 * остальные события (например, напоминания) передаются в onEvent. Соединение восстанавливает браузер.
 */
export function useServerEvents(onEvent?: (event: string, data: unknown) => void) {
  const queryClient = useQueryClient();
  const handler = useRef(onEvent);

  useEffect(() => {
    handler.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const source = new EventSource(`/api/events/stream?client=${CLIENT_ID}`);
    source.addEventListener('change', (message: MessageEvent) => {
      const type = (safeParse(message.data) as { type?: string } | null)?.type;
      invalidateType(queryClient, type ?? 'all');
    });
    const onMessage = (message: MessageEvent) => handler.current?.(message.type, safeParse(message.data));
    for (const type of EVENT_TYPES) source.addEventListener(type, onMessage);
    return () => source.close();
  }, [queryClient]);
}
