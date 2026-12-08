import React, { useCallback, useRef, useState } from 'react';
import { AppState, RefreshControl } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { supabase } from '@/services/supabase';
import { brand } from '@/constants/theme';

/**
 * Mantém um ecrã com resultados atualizado sem depender só do Realtime, que o Android corta em
 * segundo plano. Atualiza: ao entrar no ecrã, ao voltar a app a primeiro plano (e outra vez
 * 2,5 s depois, quando a rede já voltou) e, se `pollMs` for dado, de tempos a tempos enquanto
 * o ecrã está à vista.
 */
export function useAutoRefresh(refresh: () => unknown, pollMs?: number | null) {
  const latest = useRef(refresh);
  latest.current = refresh;

  useFocusEffect(
    useCallback(() => {
      latest.current();
      let later: ReturnType<typeof setTimeout> | undefined;

      const sub = AppState.addEventListener('change', (state) => {
        if (state !== 'active') return;
        // A ligação em direto morre muitas vezes em segundo plano: volta a ligar.
        if (!supabase.realtime.isConnected()) supabase.realtime.connect();
        latest.current();
        clearTimeout(later);
        later = setTimeout(() => latest.current(), 2500);
      });

      const poll = pollMs
        ? setInterval(() => {
            if (AppState.currentState === 'active') latest.current();
          }, pollMs)
        : undefined;

      return () => {
        sub.remove();
        clearTimeout(later);
        if (poll) clearInterval(poll);
      };
    }, [pollMs])
  );
}

/** "Puxar para baixo para atualizar": devolve o `refreshControl` de um ScrollView/FlatList. */
export function usePullToRefresh(refresh: () => unknown) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };
  return <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[brand.forest]} tintColor={brand.forest} />;
}
