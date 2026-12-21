import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/notify';

/** Запрос или изменение с meta silent не показывает ошибки всплывашкой — их показывает форма. */
function isSilent(meta: unknown): boolean {
  return Boolean((meta as { silent?: boolean } | undefined)?.silent);
}

export const queryClient = new QueryClient({
  // Ошибки изменений видны сразу; ошибки чтения — только при сбое сервера,
  // отсутствие связи страницы показывают сами
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (!isSilent(query.meta) && error instanceof ApiError && error.status >= 500) {
        toast.error(errorMessage(error));
      }
    },
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (!isSilent(mutation.meta)) toast.error(errorMessage(error));
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => !(error instanceof ApiError && error.status < 500) && failureCount < 2,
    },
    mutations: { retry: false },
  },
});
