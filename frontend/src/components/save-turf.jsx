import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart } from 'lucide-react';
import { api } from '../lib/api.js';
import { useUser } from '../lib/auth.js';

export function useSaved() {
  const { user } = useUser();
  return useQuery({ queryKey: ['saved'], queryFn: () => api('/players/me/turfs'), enabled: user?.role === 'player', staleTime: 60_000 });
}

/** The heart on a turf. Only players have one. */
export function SaveTurf({ turf, className = '' }) {
  const { user } = useUser(), { data } = useSaved(), qc = useQueryClient();
  const on = data?.includes(turf.turf_id) ?? false;
  const flip = useMutation({
    mutationFn: () => api(`/players/me/turfs/${turf.turf_id}`, { method: on ? 'DELETE' : 'PUT' }),
    onMutate: () => qc.setQueryData(['saved'], (ids = []) => (on ? ids.filter((i) => i !== turf.turf_id) : [turf.turf_id, ...ids])),
    onSettled: () => qc.invalidateQueries({ queryKey: ['saved'] }),
  });
  if (user?.role !== 'player') return null;
  return (
    <button type="button" aria-pressed={on} aria-label={`Save ${turf.name}`} disabled={!data} onClick={() => flip.mutate()} className={`grid size-12 place-items-center rounded-full bg-night/80 text-white transition-transform active:scale-85 ${className}`}>
      <Heart className={`size-5.5 transition-colors ${on ? 'fill-amber text-amber' : ''}`} aria-hidden="true" />
    </button>
  );
}
