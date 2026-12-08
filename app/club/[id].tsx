import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  useColorScheme,
  ActivityIndicator,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useClubs } from '@/hooks/useClubs';
import { useFavorites } from '@/context/FavoritesContext';
import { useLiveMatches } from '@/hooks/useLiveMatches';
import { usePullToRefresh } from '@/hooks/useAutoRefresh';
import { MatchTabs } from '@/components/MatchTabs';
import { ClubStats } from '@/components/ClubStats';
import { track } from '@/services/analytics';
import { ClubBadge } from '@/components/ClubBadge';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StadiumTexture } from '@/components/StadiumTexture';

export default function ClubDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isDark = useColorScheme() === 'dark';
  const { clubs, loading } = useClubs();
  const { isFavorite, toggleFavorite } = useFavorites();
  const { matches, refresh } = useLiveMatches();
  const refreshControl = usePullToRefresh(refresh);
  const [section, setSection] = useState<'games' | 'stats'>('games');

  const club = useMemo(() => {
    return clubs.find((c) => c.id === id);
  }, [clubs, id]);

  // Jogos onde este clube participa
  const clubMatches = useMemo(() => {
    if (!club) return [];
    return matches.filter(
      (m) => m.homeClub.id === club.id || m.awayClub.id === club.id
    );
  }, [matches, club]);

  if (loading || !club) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: isDark ? '#1a1b1e' : '#eef0f2', justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color="#2f6b4a" />
      </SafeAreaView>
    );
  }

  const isFav = isFavorite(club.id);

  const openGoogleMaps = () => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${club.latitude},${club.longitude}`;
    Linking.openURL(url);
  };

  const openWaze = () => {
    const url = `https://waze.com/ul?ll=${club.latitude},${club.longitude}&navigate=yes`;
    Linking.openURL(url);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: isDark ? '#1a1b1e' : '#eef0f2' }]}>
      <StadiumTexture variant="grass" />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} refreshControl={refreshControl}>
        {/* Cartão de Apresentação do Clube */}
        <View style={[styles.clubHero, { backgroundColor: isDark ? '#202226' : '#ffffff' }]}>
          <ClubBadge club={club} size={72} />

          <Text style={[styles.clubNameTitle, { color: isDark ? '#eef0f2' : '#1a1b1e' }]}>
            {club.name}
          </Text>

          <Text style={[styles.divisionSubtitle, { color: isDark ? '#a1a1aa' : '#71717a' }]}>
            AF Santarém • {club.division === '1_divisao' ? '1.ª Divisão Distrital' : club.division === '2_divisao_a' ? '2.ª Divisão Distrital · Série A' : '2.ª Divisão Distrital · Série B'}
          </Text>

          {/* Botão de Favorito */}
          <TouchableOpacity
            style={[
              styles.favoriteToggleBtn,
              {
                backgroundColor: isFav ? 'rgba(234, 179, 8, 0.15)' : isDark ? '#2c2e33' : '#e2e5e8',
                borderColor: isFav ? '#eab308' : 'transparent',
              },
            ]}
            onPress={() => {
              Haptics.selectionAsync();
              toggleFavorite(club.id);
            }}
          >
            <Ionicons
              name={isFav ? 'star' : 'star-outline'}
              size={18}
              color={isFav ? '#eab308' : isDark ? '#a1a1aa' : '#52525b'}
            />
            <Text
              style={[
                styles.favoriteToggleText,
                { color: isFav ? '#eab308' : isDark ? '#eef0f2' : '#1a1b1e' },
              ]}
            >
              {isFav ? 'Clube Favorito' : 'Adicionar aos Favoritos'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Estádio & Coordenadas GPS */}
        <View style={[styles.stadiumCard, { backgroundColor: isDark ? '#202226' : '#ffffff' }]}>
          <View style={styles.stadiumHeader}>
            <Ionicons name="location" size={22} color="#2f6b4a" />
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={[styles.stadiumTitle, { color: isDark ? '#eef0f2' : '#1a1b1e' }]}>
                {club.stadiumName}
              </Text>
              <Text style={[styles.coordsText, { color: isDark ? '#a1a1aa' : '#71717a' }]}>
                {club.latitude.toFixed(4)}° N, {Math.abs(club.longitude).toFixed(4)}° W
              </Text>
            </View>
          </View>

          <View style={styles.gpsRow}>
            <TouchableOpacity style={styles.mapsBtn} onPress={openGoogleMaps}>
              <Ionicons name="map-outline" size={16} color="#ffffff" />
              <Text style={styles.gpsBtnText}>Google Maps</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.mapsBtn, { backgroundColor: '#33ccff' }]} onPress={openWaze}>
              <Ionicons name="navigate-outline" size={16} color="#ffffff" />
              <Text style={styles.gpsBtnText}>Waze</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Separadores da ficha: jogos ou estatísticas */}
        <View style={styles.sectionPills}>
          {([['games', 'Jogos e Resultados'], ['stats', 'Estatísticas']] as const).map(([id, label]) => {
            const selected = section === id;
            return (
              <TouchableOpacity
                key={id}
                style={[
                  styles.sectionPill,
                  { backgroundColor: selected ? '#2f6b4a' : isDark ? '#202226' : '#e2e5e8' },
                ]}
                onPress={() => {
                  Haptics.selectionAsync();
                  track('club.tab', { club_id: club.id, tab: id });
                  setSection(id);
                }}
              >
                <Text style={[styles.sectionPillText, { color: selected ? '#ffffff' : isDark ? '#9a9ca3' : '#5c6066' }]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {section === 'games' ? (
          <View style={styles.matchesList}>
            <MatchTabs
              matches={clubMatches}
              emptyResults="Este clube ainda não tem resultados."
              emptyFixtures="Este clube não tem jogos agendados."
            />
          </View>
        ) : (
          <ClubStats club={club} matches={clubMatches} />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  clubHero: {
    alignItems: 'center',
    padding: 20,
    borderRadius: 16,
    marginBottom: 16,
  },
  clubNameTitle: {
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 12,
  },
  divisionSubtitle: {
    fontSize: 13,
    marginTop: 4,
    marginBottom: 14,
  },
  favoriteToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    gap: 8,
  },
  favoriteToggleText: {
    fontSize: 13,
    fontWeight: '700',
  },
  stadiumCard: {
    padding: 16,
    borderRadius: 16,
    marginBottom: 20,
  },
  stadiumHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  stadiumTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  coordsText: {
    fontSize: 12,
    marginTop: 2,
  },
  gpsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  mapsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2f6b4a',
    paddingVertical: 10,
    borderRadius: 8,
    gap: 6,
  },
  gpsBtnText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 13,
  },
  sectionPills: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  sectionPill: { flex: 1, paddingVertical: 10, borderRadius: 20, alignItems: 'center' },
  sectionPillText: { fontSize: 13, fontWeight: '700' },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 12,
    marginLeft: 4,
  },
  matchesList: {
    gap: 4,
  },
});
