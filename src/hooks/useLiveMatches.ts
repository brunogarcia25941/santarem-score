import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '@/services/supabase';
import { mapClub } from '@/services/clubs';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { Match } from '@/types';

/** Campos que mudam durante um jogo (o resto — clubes, jornada — não muda). */
const LIVE_COLUMNS = 'id, home_score, away_score, status, minute, period_started_at, minute_offset, finished_at, match_date';

const liveFields = (m: any) => ({
  homeScore: m.home_score,
  awayScore: m.away_score,
  status: m.status,
  minute: m.minute,
  periodStartedAt: m.period_started_at,
  minuteOffset: m.minute_offset,
  finishedAt: m.finished_at,
  matchDate: m.match_date,
});

const IN_PLAY = ['live', 'halftime', 'interrupted'];

export function useLiveMatches() {
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  // Só a resposta mais recente conta: uma lenta e antiga não pode sobrepor-se a uma nova.
  const sequence = useRef(0);

  /** Lê tudo (arranque e "puxar para atualizar"). */
  const fetchMatches = useCallback(async () => {
    const mine = ++sequence.current;
    const { data, error } = await supabase
      .from('matches')
      .select(`
        id,
        competition,
        round,
        home_score,
        away_score,
        status,
        minute,
        period_started_at,
        minute_offset,
        finished_at,
        match_date,
        home_club:clubs!matches_home_club_id_fkey(*),
        away_club:clubs!matches_away_club_id_fkey(*)
      `)
      .order('match_date', { ascending: true });

    if (!error && data && mine === sequence.current) {
      setMatches(
        data.map((m: any) => ({
          id: m.id,
          competition: m.competition,
          round: m.round,
          homeClub: mapClub(Array.isArray(m.home_club) ? m.home_club[0] : m.home_club),
          awayClub: mapClub(Array.isArray(m.away_club) ? m.away_club[0] : m.away_club),
          ...liveFields(m),
        }))
      );
    }
    setLoading(false);
  }, []);

  const merge = useCallback((rows: any[]) => {
    if (!rows.length) return;
    const byId = new Map(rows.map((r) => [r.id, r]));
    setMatches((prev) => prev.map((m) => (byId.has(m.id) ? { ...m, ...liveFields(byId.get(m.id)) } : m)));
  }, []);

  /**
   * Atualização leve e frequente: só os jogos que podem estar a mudar (em curso, de ontem a
   * amanhã ou acabados há pouco), em vez dos 550 da época.
   */
  const refreshLive = useCallback(async () => {
    const day = 24 * 60 * 60 * 1000;
    const from = new Date(Date.now() - day).toISOString();
    const to = new Date(Date.now() + day).toISOString();
    const { data, error } = await supabase
      .from('matches')
      .select(LIVE_COLUMNS)
      .or(`status.in.(${IN_PLAY.join(',')}),and(match_date.gte.${from},match_date.lte.${to}),finished_at.gte.${from}`);
    if (!error && data) merge(data);
  }, [merge]);

  useEffect(() => {
    fetchMatches();

    // Cria um identificador único para o canal evitar colisões no mount/unmount do React
    const channelId = `live-matches-${Math.random().toString(36).substring(2, 9)}`;
    const channel = supabase.channel(channelId);

    channel
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, (payload: any) => {
        // Uma alteração traz a linha nova: aplica-se logo, sem voltar a ler tudo.
        if (payload.eventType === 'UPDATE' && payload.new?.id) merge([payload.new]);
        else fetchMatches();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchMatches, merge]);

  // Rede de segurança: com um jogo em curso confirma de 20 em 20 s; sem, de minuto a minuto.
  const anyInPlay = matches.some((m) => IN_PLAY.includes(m.status));
  useAutoRefresh(refreshLive, anyInPlay ? 20_000 : 60_000);

  return { matches, loading, refresh: fetchMatches };
}
