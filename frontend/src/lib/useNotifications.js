import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api/index.js';
import { qk } from './api/keys.js';
import { NOTIF_POLL_MS, markReadLocal } from './postSession.js';

export function useNotifications(enabled = true) {
  return useQuery({
    queryKey: qk.notifications,
    queryFn: ({ signal }) => api.get('/me/notifications', { signal }),
    enabled, refetchInterval: NOTIF_POLL_MS, refetchOnWindowFocus: true,
  });
}

/** Optimistic mark-read with rollback; the server stores readAt, so it survives reload. */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.post(`/me/notifications/${id}/read`),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: qk.notifications });
      const prev = qc.getQueryData(qk.notifications);
      qc.setQueryData(qk.notifications, (l) => markReadLocal(l, id));
      return { prev };
    },
    onError: (_e, _id, ctx) => { if (ctx?.prev) qc.setQueryData(qk.notifications, ctx.prev); },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}
