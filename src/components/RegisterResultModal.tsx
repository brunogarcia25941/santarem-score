import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  ScrollView,
  useColorScheme,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Match } from '@/types';
import { supabase } from '@/services/supabase';
import { brand, getTheme } from '@/constants/theme';
import { useKeyboardHeight, useSheetBottomPadding } from '@/hooks/useKeyboardHeight';
import { track, trackError } from '@/services/analytics';
import { autofillName, parseShirtNumber, playerLabelFull } from '@/utils/eventPlayer';
import { LineupRow } from '@/components/LineupCard';

type EventType = 'GOAL' | 'OWN_GOAL' | 'YELLOW_CARD' | 'RED_CARD';

interface DraftEvent {
  clubId: string;
  eventType: EventType;
  minute: number;
  playerName: string;
  playerNumber: number | null;
  isPenalty: boolean;
}

interface Props {
  visible: boolean;
  match: Match;
  /** Eventos já guardados (linhas de `match_events`), para poderem ser editados sem se perderem. */
  existingEvents: any[];
  /** Onzes iniciais: escrever o número preenche o nome. */
  lineups: LineupRow[];
  onClose: () => void;
  onSaved: () => void;
  /** Abre o editor do onze inicial (o pai fecha este modal primeiro). */
  onOpenLineup: () => void;
}

const EVENT_LABEL: Record<EventType, string> = {
  GOAL: '⚽ Golo',
  OWN_GOAL: '⚽ Autogolo',
  YELLOW_CARD: '🟨 Amarelo',
  RED_CARD: '🔴 Vermelho',
};

/**
 * Registar / corrigir o resultado de um jogo (admin sempre; colaborador só até 1
 * hora depois do fim — a base de dados é que garante). O resultado é a
 * verdade; os acontecimentos são opcionais e podem estar incompletos (ex.:
 * só se conhece um dos marcadores). A função SQL `admin_register_match_result`
 * grava tudo numa transação e não deixa os golos somarem duas vezes.
 */
export function RegisterResultModal({ visible, match, existingEvents, lineups, onClose, onSaved, onOpenLineup }: Props) {
  const isDark = useColorScheme() === 'dark';
  const t = getTheme(isDark);
  const keyboardHeight = useKeyboardHeight();
  const sheetBottom = useSheetBottomPadding();
  const { height: windowHeight } = useWindowDimensions();

  const [homeScore, setHomeScore] = useState('0');
  const [awayScore, setAwayScore] = useState('0');
  const [events, setEvents] = useState<DraftEvent[]>([]);
  const [saving, setSaving] = useState(false);
  // Assinatura do que foi carregado ao abrir, para saber se há alterações por guardar.
  const [initialSignature, setInitialSignature] = useState<string | null>(null);

  // Formulário de novo acontecimento
  const [clubId, setClubId] = useState(match.homeClub.id);
  const [eventType, setEventType] = useState<EventType>('GOAL');
  const [minute, setMinute] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [playerNumber, setPlayerNumber] = useState('');
  const [isPenalty, setIsPenalty] = useState(false);
  // Posição do acontecimento que está no formulário para ser corrigido (null = a adicionar um novo)
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  // Sempre que o modal abre, parte do estado atual do jogo em vez de valores antigos.
  useEffect(() => {
    if (!visible) return;
    const loadedEvents: DraftEvent[] = [...existingEvents]
      .sort((a, b) => a.minute - b.minute)
      .map((e) => ({
        clubId: e.club_id,
        eventType: e.event_type as EventType,
        minute: e.minute ?? 0,
        playerName: e.player_name ?? '',
        playerNumber: e.player_number ?? null,
        isPenalty: Boolean(e.is_penalty),
      }));
    setHomeScore(String(match.homeScore ?? 0));
    setAwayScore(String(match.awayScore ?? 0));
    setEvents(loadedEvents);
    setInitialSignature(JSON.stringify([String(match.homeScore ?? 0), String(match.awayScore ?? 0), loadedEvents]));
    setClubId(match.homeClub.id);
    setEventType('GOAL');
    setMinute('');
    setPlayerName('');
    setPlayerNumber('');
    setIsPenalty(false);
    setEditingIndex(null);
  }, [visible, match.id]);

  const dirty =
    initialSignature !== null && JSON.stringify([homeScore, awayScore, events]) !== initialSignature;

  // Um jogo ainda não terminado pode ser registado tal como está (ex.: 0-0); um terminado só se houver alterações.
  const canSave = dirty || match.status !== 'finished';

  // Fechar com alterações por guardar pede confirmação (agora o "Guardar" está no topo).
  const confirmDiscard = (then: () => void) => {
    if (!dirty) {
      then();
      return;
    }
    Alert.alert('Descartar alterações?', 'Há alterações por guardar que vão perder-se.', [
      { text: 'Continuar a editar', style: 'cancel' },
      { text: 'Descartar', style: 'destructive', onPress: then },
    ]);
  };

  const clubName = (id: string) =>
    id === match.homeClub.id ? match.homeClub.shortName : match.awayClub.shortName;

  const clearForm = () => {
    setMinute('');
    setPlayerName('');
    setPlayerNumber('');
    setIsPenalty(false);
    setEditingIndex(null);
  };

  /** Adiciona o acontecimento do formulário, ou substitui o que está a ser editado. */
  const addEvent = () => {
    const min = parseInt(minute, 10);
    if (Number.isNaN(min) || min < 0 || min > 130) {
      Alert.alert('Minuto inválido', 'Indica um minuto entre 0 e 130.');
      return;
    }
    const number = parseShirtNumber(playerNumber);
    if (number === undefined) {
      Alert.alert('Número inválido', 'O número do jogador vai de 1 a 99.');
      return;
    }
    Haptics.selectionAsync();
    const draft: DraftEvent = {
      clubId,
      eventType,
      minute: min,
      playerName: playerName.trim(),
      playerNumber: number,
      isPenalty: eventType === 'GOAL' && isPenalty,
    };
    setEvents((prev) =>
      (editingIndex === null ? [...prev, draft] : prev.map((e, i) => (i === editingIndex ? draft : e))).sort(
        (a, b) => a.minute - b.minute
      )
    );
    clearForm();
  };

  const editEvent = (index: number) => {
    const e = events[index];
    Haptics.selectionAsync();
    setEditingIndex(index);
    setClubId(e.clubId);
    setEventType(e.eventType);
    setMinute(String(e.minute));
    setPlayerName(e.playerName);
    setPlayerNumber(e.playerNumber != null ? String(e.playerNumber) : '');
    setIsPenalty(e.isPenalty);
  };

  const removeEvent = (index: number) => {
    Haptics.selectionAsync();
    setEvents((prev) => prev.filter((_, i) => i !== index));
    clearForm();
  };

  const save = async () => {
    if (editingIndex !== null) {
      Alert.alert('Acontecimento a meio', 'Guarda ou cancela a alteração do acontecimento antes de guardar o resultado.');
      return;
    }
    const home = parseInt(homeScore, 10);
    const away = parseInt(awayScore, 10);
    if (Number.isNaN(home) || Number.isNaN(away) || home < 0 || away < 0) {
      Alert.alert('Resultado inválido', 'Indica os golos das duas equipas (0 ou mais).');
      return;
    }

    // Um golo conta para a equipa que marca; um autogolo conta para a adversária.
    const goalsFromEvents = (side: 'home' | 'away') =>
      events.filter((e) => {
        const isHome = e.clubId === match.homeClub.id;
        if (e.eventType === 'GOAL') return side === 'home' ? isHome : !isHome;
        if (e.eventType === 'OWN_GOAL') return side === 'home' ? !isHome : isHome;
        return false;
      }).length;

    if (goalsFromEvents('home') > home || goalsFromEvents('away') > away) {
      Alert.alert(
        'Marcadores a mais',
        'Há mais golos nos acontecimentos do que no resultado indicado. Corrige o resultado ou remove golos.'
      );
      return;
    }

    setSaving(true);
    const { error } = await supabase.rpc('admin_register_match_result', {
      p_match_id: match.id,
      p_home_score: home,
      p_away_score: away,
      p_events: events.map((e) => ({
        club_id: e.clubId,
        event_type: e.eventType,
        minute: e.minute,
        player_name: e.playerName || null,
        player_number: e.playerNumber,
        is_penalty: e.isPenalty,
      })),
    });
    setSaving(false);

    if (error) {
      trackError('collaborator.result', error, { match_id: match.id });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('Erro ao guardar', error.message);
      return;
    }
    track('collaborator.result', { match_id: match.id, home, away, events: events.length });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSaved();
    onClose();
  };

  const changeNumber = (number: string) => {
    setPlayerName((name) => autofillName(lineups, name, { clubId, number: playerNumber }, { clubId, number }));
    setPlayerNumber(number);
  };

  const changeClub = (next: string) => {
    setPlayerName((name) => autofillName(lineups, name, { clubId, number: playerNumber }, { clubId: next, number: playerNumber }));
    setClubId(next);
  };

  const inputStyle = [styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.base }];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => confirmDiscard(onClose)}>
      {/* O painel sobe com o teclado (margem = altura do teclado) e a lista rola dentro do espaço que sobra. */}
      <View style={[styles.overlay, { paddingBottom: sheetBottom }]}>
        <View
          style={[
            styles.container,
            { backgroundColor: t.surface, maxHeight: Math.max(windowHeight - keyboardHeight - 40, 240) },
          ]}
        >
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: t.text }]}>
                {match.status === 'finished' ? 'Corrigir resultado' : 'Registar resultado'}
              </Text>
              <Text style={[styles.subtitle, { color: t.textMuted }]} numberOfLines={1}>
                {match.round} • {match.homeClub.shortName} vs {match.awayClub.shortName}
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.saveBtn, (saving || !canSave) && { opacity: 0.5 }]}
              onPress={save}
              disabled={saving || !canSave}
            >
              <Text style={styles.saveBtnText}>{saving ? 'A guardar…' : 'Guardar'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => confirmDiscard(onClose)} hitSlop={10}>
              <Ionicons name="close" size={24} color={t.text} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {/* Resultado final */}
            <Text style={[styles.label, { color: t.textMuted }]}>Resultado final</Text>
            <View style={styles.scoreRow}>
              <View style={styles.scoreCol}>
                <Text style={[styles.scoreTeam, { color: t.text }]} numberOfLines={1}>
                  {match.homeClub.shortName}
                </Text>
                <TextInput
                  style={[...inputStyle, styles.scoreInput]}
                  keyboardType="number-pad"
                  maxLength={2}
                  value={homeScore}
                  onChangeText={setHomeScore}
                  selectTextOnFocus
                />
              </View>
              <Text style={[styles.dash, { color: t.textMuted }]}>–</Text>
              <View style={styles.scoreCol}>
                <Text style={[styles.scoreTeam, { color: t.text }]} numberOfLines={1}>
                  {match.awayClub.shortName}
                </Text>
                <TextInput
                  style={[...inputStyle, styles.scoreInput]}
                  keyboardType="number-pad"
                  maxLength={2}
                  value={awayScore}
                  onChangeText={setAwayScore}
                  selectTextOnFocus
                />
              </View>
            </View>

            <TouchableOpacity
              style={[styles.lineupBtn, { borderColor: t.border }]}
              onPress={() => confirmDiscard(onOpenLineup)}
            >
              <Ionicons name="people-outline" size={18} color={t.text} />
              <Text style={[styles.lineupBtnText, { color: t.text }]}>Onze inicial</Text>
              <Ionicons name="chevron-forward" size={16} color={t.textMuted} />
            </TouchableOpacity>

            {/* Acontecimentos já adicionados */}
            <Text style={[styles.label, { color: t.textMuted, marginTop: 20 }]}>
              Acontecimentos (opcional)
            </Text>
            {events.length === 0 ? (
              <Text style={[styles.empty, { color: t.textFaint }]}>
                Nenhum. Podes registar só o resultado, ou adicionar marcadores e cartões abaixo.
              </Text>
            ) : (
              events.map((e, i) => (
                <View key={`${i}-${e.minute}-${e.eventType}`} style={[styles.eventRow, { borderColor: t.border }]}>
                  <Text style={[styles.eventMinute, { color: brand.amber }]}>{e.minute}'</Text>
                  <TouchableOpacity style={{ flex: 1 }} onPress={() => editEvent(i)}>
                    <Text
                      style={[styles.eventText, { color: editingIndex === i ? brand.forest : t.text }]}
                      numberOfLines={2}
                    >
                      {EVENT_LABEL[e.eventType]} · {clubName(e.clubId)}
                      {playerLabelFull(e.playerName, e.playerNumber) ? ` · ${playerLabelFull(e.playerName, e.playerNumber)}` : ''}
                      {e.isPenalty ? ' (pen.)' : ''}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => editEvent(i)} hitSlop={10} accessibilityLabel="Editar">
                    <Ionicons name="pencil-outline" size={18} color={brand.forest} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => removeEvent(i)} hitSlop={10} accessibilityLabel="Apagar">
                    <Ionicons name="trash-outline" size={18} color={brand.red} />
                  </TouchableOpacity>
                </View>
              ))
            )}

            {/* Novo acontecimento (ou o que está a ser editado) */}
            <View style={[styles.newEvent, { borderColor: editingIndex !== null ? brand.forest : t.border }]}>
              {editingIndex !== null && (
                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: brand.forest, fontWeight: '800' }]}>A editar acontecimento</Text>
                  <TouchableOpacity onPress={clearForm} hitSlop={10}>
                    <Text style={[styles.switchLabel, { color: t.textMuted }]}>Cancelar</Text>
                  </TouchableOpacity>
                </View>
              )}
              <View style={styles.chipRow}>
                {[match.homeClub, match.awayClub].map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    style={[
                      styles.chip,
                      { borderColor: t.border },
                      clubId === c.id && { borderColor: brand.forest, backgroundColor: brand.forestMuted },
                    ]}
                    onPress={() => changeClub(c.id)}
                  >
                    <Text style={[styles.chipText, { color: t.text }]} numberOfLines={1}>
                      {c.shortName}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.chipRow}>
                {(Object.keys(EVENT_LABEL) as EventType[]).map((type) => (
                  <TouchableOpacity
                    key={type}
                    style={[
                      styles.chip,
                      { borderColor: t.border },
                      eventType === type && { borderColor: brand.forest, backgroundColor: brand.forestMuted },
                    ]}
                    onPress={() => setEventType(type)}
                  >
                    <Text style={[styles.chipText, { color: t.text }]}>{EVENT_LABEL[type]}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.inlineRow}>
                <View style={{ width: 68 }}>
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>Minuto</Text>
                  <TextInput
                    style={inputStyle}
                    keyboardType="number-pad"
                    maxLength={3}
                    value={minute}
                    onChangeText={setMinute}
                  />
                </View>
                <View style={{ width: 60 }}>
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>N.º</Text>
                  <TextInput
                    style={inputStyle}
                    placeholder="—"
                    placeholderTextColor={t.textFaint}
                    keyboardType="number-pad"
                    maxLength={2}
                    value={playerNumber}
                    onChangeText={changeNumber}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: t.textMuted }]}>Jogador (opcional)</Text>
                  <TextInput
                    style={inputStyle}
                    placeholder="Nome"
                    placeholderTextColor={t.textFaint}
                    value={playerName}
                    onChangeText={setPlayerName}
                  />
                </View>
              </View>

              {eventType === 'GOAL' && (
                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: t.text }]}>Penálti</Text>
                  <Switch value={isPenalty} onValueChange={setIsPenalty} />
                </View>
              )}

            </View>
          </ScrollView>

          {/* Fixo em baixo, onde o polegar espera o botão principal: adicionar o acontecimento do formulário. */}
          <TouchableOpacity style={styles.addBtn} onPress={addEvent}>
            <Ionicons name={editingIndex === null ? 'add' : 'checkmark'} size={20} color="#fff" />
            <Text style={styles.addBtnText}>
              {editingIndex === null ? 'Adicionar acontecimento' : 'Guardar acontecimento'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  container: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 12 },
  title: { fontSize: 18, fontWeight: '800' },
  subtitle: { fontSize: 13, marginTop: 2 },
  body: { paddingBottom: 12 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 8 },
  scoreRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 14 },
  scoreCol: { flex: 1, alignItems: 'center', gap: 6 },
  scoreTeam: { fontSize: 13, fontWeight: '700' },
  scoreInput: { width: 72, textAlign: 'center', fontSize: 24, fontWeight: '800', height: 56 },
  dash: { fontSize: 24, fontWeight: '700', paddingBottom: 12 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, height: 44, fontSize: 14 },
  empty: { fontSize: 12, fontStyle: 'italic', marginBottom: 4 },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  eventMinute: { width: 36, fontWeight: '800', fontSize: 13 },
  eventText: { fontSize: 13, fontWeight: '500' },
  newEvent: { marginTop: 14, padding: 12, borderWidth: 1, borderRadius: 12, gap: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1.5 },
  chipText: { fontSize: 12, fontWeight: '700' },
  inlineRow: { flexDirection: 'row', gap: 8 },
  fieldLabel: { fontSize: 11.5, fontWeight: '700', marginBottom: 4 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  switchLabel: { fontSize: 14, fontWeight: '500' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 50,
    borderRadius: 12,
    backgroundColor: brand.forest,
    marginTop: 10,
  },
  addBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  saveBtn: {
    backgroundColor: brand.amberDeep,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  lineupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
  },
  lineupBtnText: { flex: 1, fontSize: 14, fontWeight: '600' },
});
