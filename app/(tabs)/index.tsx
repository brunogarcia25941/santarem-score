import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  Dimensions,
  TouchableOpacity,
  ActivityIndicator,
  useColorScheme,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useFavorites } from '@/context/FavoritesContext';
import { useClubs } from '@/hooks/useClubs';
import { useLiveMatches } from '@/hooks/useLiveMatches';
import { useStandings } from '@/hooks/useStandings';
import { MatchCard } from '@/components/MatchCard';
import { ClubBadgeLink } from '@/components/ClubBadgeLink';
import { formatMatchDateFull } from '@/utils/dateFormat';
import { Match, Club } from '@/types';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StadiumTexture } from '@/components/StadiumTexture';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useSwipeableTabs } from '@/hooks/useSwipeableTabs';
import { Ionicons } from '@expo/vector-icons';
import { groupMatches, defaultGroupIndex } from '@/utils/matchGroups';
import { currentMinute } from '@/utils/matchClock';
import { useNow } from '@/hooks/useNow';
import { useAutoRefresh, usePullToRefresh } from '@/hooks/useAutoRefresh';
import { track } from '@/services/analytics';
import { EmptyState } from '@/components/EmptyState';
import { MatchCardSkeleton } from '@/components/Skeleton';

const { width } = Dimensions.get('window');

const COMPETITIONS_FILTER = [
  'Todas',
  '1.ª Divisão',
  '2.ª Divisão - Série A',
  '2.ª Divisão - Série B',
  'Taça Ribatejo',
];

function lastResultLabel(club: Club, match: Match): string {
  const isHome = match.homeClub.id === club.id;
  const own = isHome ? match.homeScore : match.awayScore;
  const rival = isHome ? match.awayScore : match.homeScore;
  const letter = own > rival ? 'V' : own === rival ? 'E' : 'D';
  return `${letter} ${own}-${rival}`;
}

export default function HomeScreen() {
  const router = useRouter();
  const isDark = useColorScheme() === 'dark';
  const { favoriteClubIds, isOnboardingCompleted, isLoading: favoritesLoading } = useFavorites();
  const { clubs } = useClubs();
  const { matches, loading, refresh } = useLiveMatches();
  const { getClubStanding, refresh: refreshStandings } = useStandings();
  useAutoRefresh(refreshStandings);
  const refreshControl = usePullToRefresh(() => Promise.all([refresh(), refreshStandings()]));
  const now = useNow(matches.some((m) => m.status === 'live'));
  const [selectedComp, setSelectedComp] = useState('Todas');
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  // null = ainda não escolhida à mão, usa a jornada/semana atual
  const [groupIndexOverride, setGroupIndexOverride] = useState<number | null>(null);

  // Permite arrastar o dedo sobre a lista de jogos para percorrer as
  // competições, de forma circular, sem precisar de tocar nos separadores.
  const selectedCompIndex = COMPETITIONS_FILTER.indexOf(selectedComp);
  const { panGesture, animatedStyle } = useSwipeableTabs({
    length: COMPETITIONS_FILTER.length,
    currentIndex: selectedCompIndex === -1 ? 0 : selectedCompIndex,
    onChangeIndex: (index) => {
      Haptics.selectionAsync();
      track('home.filter', { competition: COMPETITIONS_FILTER[index], via: 'swipe' });
      setSelectedComp(COMPETITIONS_FILTER[index]);
    },
  });

  React.useEffect(() => {
    // Só decide redirecionar depois de saber mesmo se o onboarding já
    // foi concluído — evita mostrar a Home por instantes antes de saltar
    // para a seleção de clubes.
    if (!favoritesLoading && !isOnboardingCompleted) {
      router.replace('/(onboarding)/select-clubs');
    }
  }, [favoritesLoading, isOnboardingCompleted]);

  const favoriteClubs = clubs.filter((c) => favoriteClubIds.includes(c.id));

  React.useEffect(() => {
    setGroupIndexOverride(null);
  }, [selectedComp]);

  const filteredMatches = matches.filter((m) => {
    if (selectedComp === 'Todas') return true;
    return m.competition.includes(selectedComp.replace(' - ', ' '));
  });

  const groups = groupMatches(filteredMatches, selectedComp === 'Todas');
  const groupIndex = Math.min(groupIndexOverride ?? defaultGroupIndex(groups), Math.max(groups.length - 1, 0));
  const currentGroup = groups[groupIndex];

  const goToGroup = (index: number) => {
    Haptics.selectionAsync();
    setGroupIndexOverride(Math.max(0, Math.min(groups.length - 1, index)));
  };

  if (favoritesLoading) {
    return (
      <SafeAreaView style={[styles.container, styles.centered, { backgroundColor: isDark ? '#1a1b1e' : '#eef0f2' }]}>
        <ActivityIndicator size="large" color="#2f6b4a" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: isDark ? '#1a1b1e' : '#eef0f2' }]}>
      <StadiumTexture variant="grass" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} refreshControl={refreshControl}>
        {/* Carrossel de Equipas Favoritas */}
        {favoriteClubs.length > 0 && (
          <View style={styles.carouselContainer}>
            <FlatList
              data={favoriteClubs}
              keyExtractor={(item) => item.id}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              snapToAlignment="center"
              decelerationRate="fast"
              onScroll={(e) => {
                const index = Math.round(e.nativeEvent.contentOffset.x / (width - 32));
                setActiveCardIndex(index);
              }}
              renderItem={({ item }) => {
                const clubMatches = matches.filter(
                  (m) => m.homeClub.id === item.id || m.awayClub.id === item.id
                );
                const lastFinished = [...clubMatches]
                  .filter((m) => m.status === 'finished')
                  .sort((a, b) => new Date(b.matchDate).getTime() - new Date(a.matchDate).getTime())[0];
                const liveNow = clubMatches.find((m) => m.status === 'live' || m.status === 'halftime');
                const nextScheduled = [...clubMatches]
                  // ignora jogos passados ainda por registar (senão apareciam como "próximo")
                  .filter((m) => m.status === 'scheduled' && new Date(m.matchDate).getTime() > Date.now() - 3 * 60 * 60 * 1000)
                  .sort((a, b) => new Date(a.matchDate).getTime() - new Date(b.matchDate).getTime())[0];

                const standing = getClubStanding(item.id, item.division);

                return (
                  <View
                    style={[
                      styles.favoriteCard,
                      {
                        width: width - 32,
                        backgroundColor: isDark ? '#202226' : '#ffffff',
                        borderColor: isDark ? '#2c2e33' : '#e2e5e8',
                      },
                    ]}
                  >
                    <View style={styles.cardHeader}>
                      <ClubBadgeLink club={item} size={40} />
                      <View style={styles.cardHeaderText}>
                        <Text style={[styles.clubTitle, { color: isDark ? '#eef0f2' : '#1a1b1e' }]}>
                          {item.shortName}
                        </Text>
                        <Text style={[styles.divisionLabel, { color: isDark ? '#a1a1aa' : '#71717a' }]}>
                          AF Santarém • {item.division === '1_divisao' ? '1.ª Divisão' : '2.ª Divisão'}
                        </Text>
                      </View>
                      {standing && (
                        <View style={styles.positionBadge}>
                          <Text style={styles.positionNumber}>{standing.position}.º</Text>
                          <Text style={styles.positionText}>Lugar</Text>
                        </View>
                      )}
                    </View>

                    <View style={styles.cardStatsRow}>
                      <View style={styles.statBox}>
                        <Text style={[styles.statLabel, { color: isDark ? '#71717a' : '#a1a1aa' }]}>Último Jogo</Text>
                        <Text style={[styles.statValue, { color: isDark ? '#eef0f2' : '#1a1b1e' }]}>
                          {lastFinished ? lastResultLabel(item, lastFinished) : 'Sem jogos'}
                        </Text>
                      </View>
                      <View style={styles.statBox}>
                        <Text style={[styles.statLabel, { color: isDark ? '#71717a' : '#a1a1aa' }]}>Próximo Jogo</Text>
                        {liveNow ? (
                          <Text style={[styles.statValue, { color: '#dc2626' }]}>
                            AO VIVO {liveNow.status === 'halftime' ? 'INT' : `${currentMinute(liveNow, now) ?? ''}'`}
                          </Text>
                        ) : (
                          <Text style={[styles.statValue, { color: isDark ? '#eef0f2' : '#1a1b1e' }]}>
                            {nextScheduled ? formatMatchDateFull(nextScheduled.matchDate) : 'Por agendar'}
                          </Text>
                        )}
                      </View>
                    </View>
                  </View>
                );
              }}
            />

            {favoriteClubs.length > 1 && (
              <View style={styles.paginationDots}>
                {favoriteClubs.map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.dot,
                      activeCardIndex === i ? styles.activeDot : null,
                      { backgroundColor: activeCardIndex === i ? '#2f6b4a' : isDark ? '#3f3f46' : '#d4d4d8' },
                    ]}
                  />
                ))}
              </View>
            )}
          </View>
        )}

        {/* Sem clubes favoritos: convite para os adicionar (em vez do carrossel) */}
        {favoriteClubIds.length === 0 && isOnboardingCompleted && (
          <View
            style={[
              styles.emptyFavCard,
              { backgroundColor: isDark ? '#202226' : '#ffffff', borderColor: isDark ? '#2c2e33' : '#e2e5e8' },
            ]}
          >
            <Ionicons name="star-outline" size={28} color="#eab308" />
            <View style={{ flex: 1 }}>
              <Text style={[styles.emptyFavTitle, { color: isDark ? '#eef0f2' : '#1a1b1e' }]}>Segue os teus clubes</Text>
              <Text style={[styles.emptyFavText, { color: isDark ? '#a1a1aa' : '#71717a' }]}>
                Adiciona favoritos para veres aqui o último e o próximo jogo e receberes avisos.
              </Text>
            </View>
            <TouchableOpacity style={styles.emptyFavBtn} onPress={() => router.push('/(onboarding)/select-clubs')}>
              <Text style={styles.emptyFavBtnText}>Adicionar</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Filtros */}
        <Text style={[styles.sectionTitle, { color: isDark ? '#eef0f2' : '#1a1b1e' }]}>Jogos do Distrito</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersScroll}>
          {COMPETITIONS_FILTER.map((comp) => {
            const isSelected = selectedComp === comp;
            return (
              <TouchableOpacity
                key={comp}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: isSelected ? '#2f6b4a' : isDark ? '#202226' : '#e2e5e8',
                  },
                ]}
                onPress={() => {
                  Haptics.selectionAsync();
                  track('home.filter', { competition: comp, via: 'tap' });
                  setSelectedComp(comp);
                }}
              >
                <Text
                  style={[
                    styles.filterText,
                    {
                      color: isSelected ? '#ffffff' : isDark ? '#a1a1aa' : '#52525b',
                      fontWeight: isSelected ? '700' : '500',
                    },
                  ]}
                >
                  {comp}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Lista com Supabase Realtime — arrastável para o lado para
            percorrer as competições */}
        <GestureDetector gesture={panGesture}>
          <Animated.View style={[styles.matchesList, animatedStyle]}>
          {loading ? (
            <View>
              {[0, 1, 2, 3].map((i) => (
                <MatchCardSkeleton key={i} />
              ))}
            </View>
          ) : filteredMatches.length === 0 ? (
            <EmptyState
              icon="football-outline"
              title={selectedComp === 'Todas' ? 'Ainda não há jogos' : 'Sem jogos nesta competição'}
              subtitle={
                selectedComp === 'Todas'
                  ? 'Quando houver jogos registados aparecem aqui.'
                  : `Não há jogos de "${selectedComp}" para mostrar.`
              }
              actionLabel={selectedComp !== 'Todas' ? 'Ver todas as competições' : undefined}
              onAction={selectedComp !== 'Todas' ? () => setSelectedComp('Todas') : undefined}
            />
          ) : (
            <>
              <View style={styles.groupNav}>
                <TouchableOpacity
                  onPress={() => goToGroup(groupIndex - 1)}
                  disabled={groupIndex === 0}
                  hitSlop={12}
                  style={{ opacity: groupIndex === 0 ? 0.3 : 1 }}
                >
                  <Ionicons name="chevron-back" size={22} color={isDark ? '#eef0f2' : '#1a1b1e'} />
                </TouchableOpacity>
                <Text style={[styles.groupLabel, { color: isDark ? '#eef0f2' : '#1a1b1e' }]}>
                  {currentGroup?.label}
                </Text>
                <TouchableOpacity
                  onPress={() => goToGroup(groupIndex + 1)}
                  disabled={groupIndex >= groups.length - 1}
                  hitSlop={12}
                  style={{ opacity: groupIndex >= groups.length - 1 ? 0.3 : 1 }}
                >
                  <Ionicons name="chevron-forward" size={22} color={isDark ? '#eef0f2' : '#1a1b1e'} />
                </TouchableOpacity>
              </View>
              {currentGroup?.matches.map((match) => <MatchCard key={match.id} match={match} />)}
            </>
          )}
          </Animated.View>
        </GestureDetector>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { alignItems: 'center', justifyContent: 'center' },
  scrollContent: { paddingBottom: 40 },
  carouselContainer: { marginTop: 12, paddingHorizontal: 16 },
  emptyFavCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
    marginHorizontal: 16,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  emptyFavTitle: { fontSize: 15, fontWeight: '800' },
  emptyFavText: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  emptyFavBtn: { backgroundColor: '#2f6b4a', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  emptyFavBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
  favoriteCard: { padding: 16, borderRadius: 16, borderWidth: 1, marginRight: 16 },
  cardHeader: { flexDirection: 'row', alignItems: 'center' },
  cardHeaderText: { flex: 1, marginLeft: 12 },
  clubTitle: { fontSize: 16, fontWeight: '700' },
  divisionLabel: { fontSize: 12, marginTop: 2 },
  positionBadge: {
    alignItems: 'center',
    backgroundColor: 'rgba(47, 107, 74, 0.1)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  positionNumber: { color: '#2f6b4a', fontSize: 16, fontWeight: '800' },
  positionText: { color: '#2f6b4a', fontSize: 10, fontWeight: '600' },
  cardStatsRow: {
    flexDirection: 'row',
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(150, 150, 150, 0.1)',
  },
  statBox: { flex: 1 },
  statLabel: { fontSize: 11, fontWeight: '500' },
  statValue: { fontSize: 14, fontWeight: '700', marginTop: 2 },
  paginationDots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, marginHorizontal: 3 },
  activeDot: { width: 14 },
  sectionTitle: { fontSize: 18, fontWeight: '800', marginTop: 20, marginBottom: 10, paddingHorizontal: 16 },
  filtersScroll: { paddingHorizontal: 16, marginBottom: 14 },
  filterPill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8 },
  filterText: { fontSize: 13 },
  matchesList: { paddingHorizontal: 16 },
  groupNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  groupLabel: { fontSize: 15, fontWeight: '700' },
});
