const KEY = 'secretary-tab';

function createClientId(): string {
  try {
    const stored = sessionStorage.getItem(KEY);
    if (stored) return stored;
    const id = crypto.randomUUID();
    sessionStorage.setItem(KEY, id);
    return id;
  } catch {
    // Хранилище вкладки недоступно — идентификатор живёт до перезагрузки страницы
    return crypto.randomUUID();
  }
}

/** Идентификатор вкладки: сервер не присылает ей сигнал об её собственных изменениях. */
export const CLIENT_ID: string = createClientId();
