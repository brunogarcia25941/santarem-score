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
import { submitMatchEvent } from '@/services/matchActions';
import { supabase } from '@/services/supabase';
import { brand, getTheme } from '@/constants/theme';
import { currentMinute } from '@/utils/matchClock';
import { useKeyboardHeight, useSheetBottomPadding } from '@/hooks/useKeyboardHeight';
import { track, trackError } from '@/services/analytics';
import { useNow } from '@/hooks/useNow';
import { autofillName, parseShirtNumber, playerLabelFull } from '@/utils/eventPlayer';
import { LineupRow } from '@/components/LineupCard';

type Tab = 'period' | 'goal' | 'card' | 'events';
type EventType = 'GOAL' | 'OWN_GOAL' | 'YELLOW_CARD' | 'RED_CARD';

/** Cópia editável de um acontecimento (o original só muda ao guardar). */
interface EditDraft {
  id: string;
  clubId: string;
  eventType: EventType;
  minute: string;
  playerName: string;
  playerNumber: string;
  isPenalty: boolean;
}
type PeriodAction = 'start_first_half' | 'end_first_half' | 'start_second_half' | 'end_match';

interface ColaboradorPanelModalProps {
  visible: boolean;
  match: Match;
  /** Linhas de `match_events` deste jogo (para listar, editar e apagar). */
  events: any[];
  /** Onzes iniciais: escrever o número preenche o nome. */
  lineups: LineupRow[];
  onClose: () => void;
  /** Chamado depois de qualquer alteração, para o ecrã do jogo recarregar. */
  onChanged: () => void;
  /** Abre o editor do onze inicial (o pai fecha este painel primeiro). */
  onOpenLineup: () => void;
  /** Texto do botão de registar/corrigir resultado; null quando esta pessoa não tem acesso. */
  resultLabel: string | null;
  onOpenResult: () => void;
}

const EVENT_LABEL: Record<string, string> = {
  GOAL: '⚽ Golo',
  OWN_GOAL: '⚽ Autogolo',
  YELLOW_CARD: '🟨 Amarelo',
  RED_CARD: '🟥 Vermelho',
};

export function ColaboradorPanelModal({
  visible,
  match,
  events,
  lineups,
  onClose,
  onChanged,
  onOpenLineup,
  resultLabel,
  onOpenResult,
}: ColaboradorPanelModalProps) {
  const isDark = useColorScheme() === 'dark';
  const t = getTheme(isDark);
  const keyboardHeight = useKeyboardHeight();
  const sheetBottom = useSheetBottomPadding();
  const { height: windowHeight } = useWindowDimensions();
  const now = useNow(visible && match.status === 'live');

  // Só se registam acontecimentos com o jogo já começado e ainda por terminar.
  const canAddEvents = ['live', 'halftime', 'interrupted'].includes(match.status);

  const [activeTab, setActiveTab] = useState<Tab>('period');
  const [busy, setBusy] = useState(false);

  // Formulário de golo / cartão
  const [selectedClubId, setSelectedClubId] = useState<string>(match.homeClub.id);
  const [playerName, setPlayerName] = useState('');
  const [playerNumber, setPlayerNumber] = useState('');
  const [isPenalty, setIsPenalty] = useState(false);
  const [isOwnGoal, setIsOwnGoal] = useState(false);

  // Acontecimento a ser editado na lista (null = a ver a lista)
  const [editing, setEditing] = useState<EditDraft | null>(null);

  // Ao abrir, parte do estado atual do jogo: separador certo e minuto do relógio.
  useEffect(() => {
    if (!visible) return;
    setActiveTab(canAddEvents ? 'goal' : 'period');
    setSelectedClubId(match.homeClub.id);
    setPlayerName('');
    setPlayerNumber('');
    setIsPenalty(false);
    setIsOwnGoal(false);
    setEditing(null);
  }, [visible, match.id]);

  const switchTab = (tab: Tab) => {
    Haptics.selectionAsync();
    setEditing(null);
    setActiveTab(tab);
  };

  // --- Relógio do jogo -------------------------------------------------------
  const periodStep: { action: PeriodAction; label: string; confirm: string; color: string } | null =
    match.status === 'scheduled' || match.status === 'postponed'
      ? { action: 'start_first_half', label: 'Iniciar jogo (1.ª parte)', confirm: 'O relógio começa a contar agora.', color: brand.forest }
      : match.status === 'live' && (match.minuteOffset ?? 0) === 0
        ? { action: 'end_first_half', label: 'Terminar 1.ª parte (intervalo)', confirm: 'O relógio pára até começares a 2.ª parte.', color: brand.amberDeep }
        : match.status === 'halftime'
          ? { action: 'start_second_half', label: 'Iniciar 2.ª parte', confirm: 'O relógio retoma aos 45 minutos.', color: brand.forest }
          : match.status === 'live'
            ? { action: 'end_match', label: 'Terminar jogo', confirm: 'O jogo fica terminado e conta para a classificação.', color: brand.red }
            : null;

  const statusText =
    match.status === 'scheduled' || match.status === 'postponed'
      ? 'Por começar'
      : match.status === 'halftime'
        ? 'Intervalo'
        : match.status === 'finished'
          ? 'Jogo terminado'
          : match.status === 'live'
            ? `${(match.minuteOffset ?? 0) === 0 ? '1.ª parte' : '2.ª parte'} · ${currentMinute(match, now)}'`
            : 'Interrompido';

  const runPeriodAction = (step: NonNullable<typeof periodStep>) => {
    Alert.alert(step.label, step.confirm, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Confirmar',
        onPress: async () => {
          setBusy(true);
          const { error } = await supabase.rpc('set_match_period', {
            p_match_id: match.id,
            p_action: step.action,
          });
          setBusy(false);
          if (error) {
            trackError('collaborator.period', error, { match_id: match.id, action: step.action });
            Alert.alert('Erro', error.message);
            return;
          }
          track('collaborator.period', { match_id: match.id, action: step.action });
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          onChanged();
        },
      },
    ]);
  };

  // --- Golos e cartões ---------------------------------------------------------
  // Em direto o minuto é o do relógio no momento em que se confirma (corrige-se depois na Lista).
  const liveMinute = () => currentMinute(match) ?? 0;

  /** Número escrito, ou undefined (e aviso) se não for um número de camisola válido. */
  const shirtNumber = (text: string) => {
    const n = parseShirtNumber(text);
    if (n === undefined) Alert.alert('Número inválido', 'O número do jogador vai de 1 a 99.');
    return n;
  };

  const handleSendGoal = async () => {
    const number = shirtNumber(isOwnGoal ? '' : playerNumber);
    if (number === undefined) return;
    try {
      await submitMatchEvent({
        matchId: match.id,
        clubId: selectedClubId,
        eventType: isOwnGoal ? 'OWN_GOAL' : 'GOAL',
        minute: liveMinute(),
        playerName: (isOwnGoal ? '' : playerName.trim()) || undefined,
        playerNumber: number,
        isPenalty: isPenalty && !isOwnGoal,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onChanged();
      onClose();
    } catch (err: any) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert('Não foi possível registar', err?.message || 'Tenta de novo.');
    }
  };

  const handleSendCard = async (type: 'YELLOW_CARD' | 'RED_CARD') => {
    const number = shirtNumber(playerNumber);
    if (number === undefined) return;
    try {
      await submitMatchEvent({
        matchId: match.id,
        clubId: selectedClubId,
        eventType: type,
        minute: liveMinute(),
        playerName: playerName.trim() || undefined,
        playerNumber: number,
      });
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onChanged();
      onClose();
    } catch (err: any) {
      Alert.alert('Não foi possível registar', err?.message || 'Tenta de novo.');
    }
  };

  // --- Editar acontecimentos ---------------------------------------------------
  const startEdit = (evt: any) => {
    Haptics.selectionAsync();
    setEditing({
      id: evt.id,
      clubId: evt.club_id,
      eventType: evt.event_type,
      minute: String(evt.minute ?? ''),
      playerName: evt.player_name ?? '',
      playerNumber: evt.player_number != null ? String(evt.player_number) : '',
      isPenalty: Boolean(evt.is_penalty),
    });
  };

  const saveEdit = async () => {
    if (!editing) return;
    const minute = parseInt(editing.minute, 10);
    if (Number.isNaN(minute) || minute < 0 || minute > 130) {
      Alert.alert('Minuto inválido', 'Indica um minuto entre 0 e 130.');
      return;
    }
    const number = shirtNumber(editing.playerNumber);
    if (number === undefined) return;
    setBusy(true);
    const { data, error } = await supabase
      .from('match_events')
      .update({
        club_id: editing.clubId,
        event_type: editing.eventType,
        minute,
        player_name: editing.playerName.trim() || null,
        player_number: number,
        is_penalty: editing.eventType === 'GOAL' && editing.isPenalty,
      })
      .eq('id', editing.id)
      .select('id');
    setBusy(false);

    // Sem erro mas sem linhas alteradas: a base de dados não deixou (prazo ou permissão).
    if (error || !data?.length) {
      trackError('collaborator.event_update', error ?? 'sem permissão', { match_id: match.id, event_id: editing.id });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert('Não foi possível guardar', error?.message ?? 'Já não tens permissão para corrigir este acontecimento.');
      return;
    }
    track('collaborator.event_update', { match_id: match.id, event_id: editing.id, event_type: editing.eventType });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setEditing(null);
    onChanged();
  };

  // --- Apagar e anular ----------------------------------------------------------
  const describe = (evt: any) => {
    const club = evt.club_id === match.homeClub.id ? match.homeClub.shortName : match.awayClub.shortName;
    const player = playerLabelFull(evt.player_name, evt.player_number);
    return `${EVENT_LABEL[evt.event_type]} · ${club} · ${evt.minute}'${player ? ` · ${player}` : ''}`;
  };
  const isGoalEvent = (evt: any) => evt.event_type === 'GOAL' || evt.event_type === 'OWN_GOAL';

  /** Apaga sem avisar ninguém: para registos feitos por engano. */
  const deleteEvent = async (evt: any) => {
    const { error } = await supabase.from('match_events').delete().eq('id', evt.id);
    if (error) {
      trackError('collaborator.event_delete', error, { match_id: match.id, event_id: evt.id });
      Alert.alert('Erro', error.message);
      return;
    }
    track('collaborator.event_delete', { match_id: match.id, event_id: evt.id });
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onChanged();
  };

  /** Golo anulado pelo árbitro: apaga E avisa quem segue o jogo. */
  const annulGoal = async (evt: any) => {
    const { error } = await supabase.rpc('annul_goal', { p_event_id: evt.id });
    if (error) {
      trackError('collaborator.goal_annul', error, { match_id: match.id, event_id: evt.id });
      Alert.alert('Não foi possível anular', error.message);
      return;
    }
    track('collaborator.goal_annul', { match_id: match.id, event_id: evt.id });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onChanged();
  };

  const confirmAnnul = (evt: any) =>
    Alert.alert(
      'Anular golo?',
      `${describe(evt)}\n\nO marcador é corrigido e quem segue o jogo recebe o aviso "Golo anulado".`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Anular golo', style: 'destructive', onPress: () => annulGoal(evt) },
      ]
    );

  const confirmDelete = (evt: any) => {
    // Com o jogo a decorrer, um golo pode ter sido anulado (avisa) ou registado por engano (não avisa).
    if (isGoalEvent(evt) && canAddEvents) {
      Alert.alert(
        'Remover golo',
        `${describe(evt)}\n\nFoi o árbitro que anulou, ou registaste por engano?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Foi engano', onPress: () => deleteEvent(evt) },
          { text: 'Anulado (avisar)', style: 'destructive', onPress: () => annulGoal(evt) },
        ]
      );
      return;
    }
    Alert.alert(
      'Apagar acontecimento?',
      describe(evt) + (isGoalEvent(evt) ? '\n\nO marcador é corrigido automaticamente.' : ''),
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Apagar', style: 'destructive', onPress: () => deleteEvent(evt) },
      ]
    );
  };

  const changeNumber = (number: string) => {
    setPlayerName((name) =>
      autofillName(lineups, name, { clubId: selectedClubId, number: playerNumber }, { clubId: selectedClubId, number })
    );
    setPlayerNumber(number);
  };

  const changeClub = (clubId: string) => {
    setPlayerName((name) =>
      autofillName(lineups, name, { clubId: selectedClubId, number: playerNumber }, { clubId, number: playerNumber })
    );
    setSelectedClubId(clubId);
  };

  // Na edição, o mesmo para o número e para a equipa.
  const changeEditing = (patch: Partial<EditDraft>) => {
    if (!editing) return;
    const next = { ...editing, ...patch };
    next.playerName = autofillName(
      lineups,
      editing.playerName,
      { clubId: editing.clubId, number: editing.playerNumber },
      { clubId: next.clubId, number: next.playerNumber }
    );
    setEditing(next);
  };

  const inputStyle = [styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.base }];

  const clubSelector = (
    <View style={styles.clubSelectorRow}>
      {[match.homeClub, match.awayClub].map((c) => (
        <TouchableOpacity
          key={c.id}
          style={[
            styles.clubChoiceBtn,
            selectedClubId === c.id && { borderColor: brand.forest, backgroundColor: brand.forestMuted },
          ]}
          onPress={() => changeClub(c.id)}
        >
          <Text style={[styles.clubChoiceText, { color: t.text }]} numberOfLines={1}>
            {c.shortName}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  const notStarted = (
    <View style={styles.body}>
      <Text style={[styles.notice, { color: t.textMuted }]}>
        {match.status === 'finished'
          ? 'O jogo já terminou. Já não é possível registar novos acontecimentos aqui — podes corrigir ou apagar os que estiverem errados no separador "Lista".'
          : 'O jogo ainda não começou. Inicia o jogo no separador "Tempo" para poderes registar acontecimentos.'}
      </Text>
      {match.status !== 'finished' && (
        <TouchableOpacity style={[styles.actionBtn, { backgroundColor: brand.forest }]} onPress={() => switchTab('period')}>
          <Text style={styles.actionBtnText}>Ir para o Tempo</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  const sortedEvents = [...events].sort((a, b) => b.minute - a.minute);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      {/* O painel sobe com o teclado: margem igual à altura do teclado e altura máxima do resto do ecrã. */}
      <View style={[styles.overlay, { paddingBottom: sheetBottom }]}>
        <View
          style={[
            styles.container,
            { backgroundColor: t.surface, maxHeight: Math.max(windowHeight - keyboardHeight - 40, 240) },
          ]}
        >
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: t.text }]}>Painel do Colaborador</Text>
              <Text style={[styles.matchSubtitle, { color: t.textMuted }]} numberOfLines={1}>
                {match.homeClub.shortName} {match.homeScore}-{match.awayScore} {match.awayClub.shortName} · {statusText}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={10}>
              <Ionicons name="close" size={24} color={t.text} />
            </TouchableOpacity>
          </View>

          <View style={styles.tabRow}>
            {(
              [
                ['period', '⏱️ Tempo'],
                ['goal', '⚽ Golo'],
                ['card', '🟨 Cartão'],
                ['events', '📋 Lista'],
              ] as [Tab, string][]
            ).map(([tab, label]) => (
              <TouchableOpacity
                key={tab}
                style={[styles.tabBtn, activeTab === tab && styles.tabBtnActive]}
                onPress={() => switchTab(tab)}
              >
                <Text style={[styles.tabBtnText, activeTab === tab && styles.tabBtnTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {/* Tempo */}
            {activeTab === 'period' && (
              <View style={styles.body}>
                <View style={[styles.statusBox, { borderColor: t.border }]}>
                  <Text style={[styles.statusBoxLabel, { color: t.textMuted }]}>Estado do jogo</Text>
                  <Text style={[styles.statusBoxValue, { color: t.text }]}>{statusText}</Text>
                </View>
                {periodStep ? (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: periodStep.color }, busy && { opacity: 0.6 }]}
                    onPress={() => runPeriodAction(periodStep)}
                    disabled={busy}
                  >
                    <Text style={styles.actionBtnText}>{periodStep.label}</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={[styles.notice, { color: t.textMuted }]}>
                    {match.status === 'finished' ? 'Este jogo já terminou.' : 'Sem ações disponíveis para o estado atual.'}
                  </Text>
                )}
              </View>
            )}

            {/* Golo */}
            {activeTab === 'goal' &&
              (!canAddEvents ? (
                notStarted
              ) : (
                <View style={styles.body}>
                  <Text style={[styles.label, { color: t.textMuted }]}>Equipa que marcou</Text>
                  {clubSelector}

                  {!isOwnGoal && (
                    <View style={styles.inlineRow}>
                    <View style={{ width: 80 }}>
                      <Text style={[styles.label, { color: t.textMuted }]}>N.º</Text>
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
                      <Text style={[styles.label, { color: t.textMuted }]}>Marcador (opcional)</Text>
                      <TextInput
                        style={inputStyle}
                        placeholder="Nome do jogador"
                        placeholderTextColor={t.textFaint}
                        value={playerName}
                        onChangeText={setPlayerName}
                      />
                    </View>
                  </View>
                  )}

                  <View style={styles.switchRow}>
                    <Text style={[styles.switchLabel, { color: t.text }]}>Penálti</Text>
                    <Switch value={isPenalty} onValueChange={setIsPenalty} disabled={isOwnGoal} />
                  </View>
                  <View style={styles.switchRow}>
                    <Text style={[styles.switchLabel, { color: t.text }]}>Autogolo</Text>
                    <Switch
                      value={isOwnGoal}
                      onValueChange={(val) => {
                        setIsOwnGoal(val);
                        if (val) setIsPenalty(false);
                      }}
                    />
                  </View>

                  <Text style={[styles.minuteHint, { color: t.textFaint }]}>Fica registado ao minuto {currentMinute(match, now) ?? 0}'.</Text>

                  <TouchableOpacity style={[styles.actionBtn, { backgroundColor: brand.forest }]} onPress={handleSendGoal}>
                    <Text style={styles.actionBtnText}>Confirmar golo ⚽</Text>
                  </TouchableOpacity>
                </View>
              ))}

            {/* Cartão */}
            {activeTab === 'card' &&
              (!canAddEvents ? (
                notStarted
              ) : (
                <View style={styles.body}>
                  <Text style={[styles.label, { color: t.textMuted }]}>Equipa</Text>
                  {clubSelector}

                  <View style={styles.inlineRow}>
                    <View style={{ width: 80 }}>
                      <Text style={[styles.label, { color: t.textMuted }]}>N.º</Text>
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
                      <Text style={[styles.label, { color: t.textMuted }]}>Jogador (opcional)</Text>
                      <TextInput
                        style={inputStyle}
                        placeholder="Nome do jogador"
                        placeholderTextColor={t.textFaint}
                        value={playerName}
                        onChangeText={setPlayerName}
                      />
                    </View>
                  </View>

                  <Text style={[styles.minuteHint, { color: t.textFaint }]}>Fica registado ao minuto {currentMinute(match, now) ?? 0}'.</Text>

                  <View style={styles.cardActionsRow}>
                    <TouchableOpacity style={[styles.cardBtn, { backgroundColor: brand.yellow }]} onPress={() => handleSendCard('YELLOW_CARD')}>
                      <Text style={styles.actionBtnText}>🟨 Amarelo</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.cardBtn, { backgroundColor: brand.red }]} onPress={() => handleSendCard('RED_CARD')}>
                      <Text style={styles.actionBtnText}>🟥 Vermelho</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}

            {/* Lista: editar / apagar */}
            {activeTab === 'events' && !editing && (
              <View style={styles.body}>
                {sortedEvents.length === 0 ? (
                  <Text style={[styles.notice, { color: t.textMuted }]}>Ainda não há acontecimentos registados.</Text>
                ) : (
                  sortedEvents.map((evt) => {
                    const club = evt.club_id === match.homeClub.id ? match.homeClub.shortName : match.awayClub.shortName;
                    return (
                      <View key={evt.id} style={[styles.eventRow, { borderColor: t.border }]}>
                        <Text style={[styles.eventMinute, { color: brand.amber }]}>{evt.minute}'</Text>
                        <View style={{ flex: 1 }}>
                          <TouchableOpacity onPress={() => startEdit(evt)}>
                            <Text style={[styles.eventText, { color: t.text }]} numberOfLines={2}>
                              {EVENT_LABEL[evt.event_type]} · {club}
                              {playerLabelFull(evt.player_name, evt.player_number) ? ` · ${playerLabelFull(evt.player_name, evt.player_number)}` : ''}
                              {evt.is_penalty ? ' (pen.)' : ''}
                            </Text>
                          </TouchableOpacity>
                          {isGoalEvent(evt) && canAddEvents && (
                            <TouchableOpacity style={styles.annulBtn} onPress={() => confirmAnnul(evt)}>
                              <Ionicons name="ban-outline" size={13} color={brand.red} />
                              <Text style={styles.annulText}>Anular golo</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                        <TouchableOpacity onPress={() => startEdit(evt)} hitSlop={10} accessibilityLabel="Editar">
                          <Ionicons name="pencil-outline" size={20} color={brand.forest} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => confirmDelete(evt)} hitSlop={10} accessibilityLabel="Apagar">
                          <Ionicons name="trash-outline" size={20} color={brand.red} />
                        </TouchableOpacity>
                      </View>
                    );
                  })
                )}
              </View>
            )}

            {/* Formulário de edição */}
            {activeTab === 'events' && editing && (
              <View style={styles.body}>
                <Text style={[styles.label, { color: t.textMuted }]}>Tipo</Text>
                <View style={styles.typeRow}>
                  {(Object.keys(EVENT_LABEL) as EventType[]).map((type) => (
                    <TouchableOpacity
                      key={type}
                      style={[
                        styles.typeChip,
                        editing.eventType === type && { borderColor: brand.forest, backgroundColor: brand.forestMuted },
                      ]}
                      onPress={() => setEditing({ ...editing, eventType: type })}
                    >
                      <Text style={[styles.clubChoiceText, { color: t.text }]}>{EVENT_LABEL[type]}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={[styles.label, { color: t.textMuted }]}>
                  {editing.eventType === 'OWN_GOAL' ? 'Equipa do jogador (autogolo)' : 'Equipa'}
                </Text>
                <View style={styles.clubSelectorRow}>
                  {[match.homeClub, match.awayClub].map((c) => (
                    <TouchableOpacity
                      key={c.id}
                      style={[
                        styles.clubChoiceBtn,
                        editing.clubId === c.id && { borderColor: brand.forest, backgroundColor: brand.forestMuted },
                      ]}
                      onPress={() => changeEditing({ clubId: c.id })}
                    >
                      <Text style={[styles.clubChoiceText, { color: t.text }]} numberOfLines={1}>
                        {c.shortName}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={styles.switchRow}>
                  <Text style={[styles.switchLabel, { color: t.text }]}>Minuto de jogo</Text>
                  <TextInput
                    style={[...inputStyle, { width: 80, textAlign: 'center' }]}
                    keyboardType="number-pad"
                    maxLength={3}
                    value={editing.minute}
                    onChangeText={(v) => setEditing({ ...editing, minute: v })}
                    selectTextOnFocus
                  />
                </View>

                <View style={styles.inlineRow}>
                  <View style={{ width: 80 }}>
                    <Text style={[styles.label, { color: t.textMuted }]}>N.º</Text>
                    <TextInput
                      style={inputStyle}
                      placeholder="—"
                      placeholderTextColor={t.textFaint}
                      keyboardType="number-pad"
                      maxLength={2}
                      value={editing.playerNumber}
                      onChangeText={(v) => changeEditing({ playerNumber: v })}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.label, { color: t.textMuted }]}>Jogador (opcional)</Text>
                    <TextInput
                      style={inputStyle}
                      placeholder="Nome do jogador"
                      placeholderTextColor={t.textFaint}
                      value={editing.playerName}
                      onChangeText={(v) => setEditing({ ...editing, playerName: v })}
                    />
                  </View>
                </View>

                {editing.eventType === 'GOAL' && (
                  <View style={styles.switchRow}>
                    <Text style={[styles.switchLabel, { color: t.text }]}>Penálti</Text>
                    <Switch value={editing.isPenalty} onValueChange={(v) => setEditing({ ...editing, isPenalty: v })} />
                  </View>
                )}

                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: brand.forest }, busy && { opacity: 0.6 }]}
                  onPress={saveEdit}
                  disabled={busy}
                >
                  <Text style={styles.actionBtnText}>{busy ? 'A guardar…' : 'Guardar alterações'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.cancelBtn} onPress={() => setEditing(null)}>
                  <Text style={[styles.cancelText, { color: t.textMuted }]}>Cancelar</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>

          {/* Atalhos para as outras zonas do colaborador/admin. Escondidos com o teclado aberto para não roubarem espaço. */}
          {keyboardHeight === 0 && (
            <View style={[styles.footer, { borderTopColor: t.border }]}>
              <TouchableOpacity style={[styles.footerBtn, { borderColor: t.border }]} onPress={onOpenLineup}>
                <Ionicons name="people-outline" size={18} color={t.text} />
                <Text style={[styles.footerBtnText, { color: t.text }]}>Onze inicial</Text>
              </TouchableOpacity>
              {resultLabel && (
                <TouchableOpacity style={[styles.footerBtn, { borderColor: t.border }]} onPress={onOpenResult}>
                  <Ionicons name="create-outline" size={18} color={t.text} />
                  <Text style={[styles.footerBtnText, { color: t.text }]}>{resultLabel}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  container: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12 },
  title: { fontSize: 18, fontWeight: '800' },
  matchSubtitle: { fontSize: 13, marginTop: 2 },
  closeBtn: { padding: 4 },
  tabRow: { flexDirection: 'row', marginBottom: 16, gap: 6 },
  tabBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center', backgroundColor: 'rgba(150,150,150,0.1)' },
  tabBtnActive: { backgroundColor: brand.forest },
  tabBtnText: { fontSize: 12, fontWeight: '600', color: '#71717a' },
  tabBtnTextActive: { color: '#ffffff' },
  body: { gap: 14, paddingBottom: 8 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 6 },
  notice: { fontSize: 14, lineHeight: 20 },
  statusBox: { borderWidth: 1, borderRadius: 12, padding: 14, alignItems: 'center' },
  statusBoxLabel: { fontSize: 12, fontWeight: '600' },
  statusBoxValue: { fontSize: 20, fontWeight: '800', marginTop: 4 },
  clubSelectorRow: { flexDirection: 'row', gap: 10 },
  clubChoiceBtn: { flex: 1, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: 'rgba(150,150,150,0.2)', alignItems: 'center' },
  clubChoiceText: { fontWeight: '700', fontSize: 13 },
  inlineRow: { flexDirection: 'row', gap: 10 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, height: 44, fontSize: 14 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 },
  switchLabel: { fontSize: 14, fontWeight: '500' },
  actionBtn: { height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  cardActionsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  cardBtn: { flex: 1, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  eventRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  eventMinute: { width: 38, fontWeight: '800', fontSize: 13 },
  eventText: { fontSize: 13, fontWeight: '500' },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeChip: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999, borderWidth: 1.5, borderColor: 'rgba(150,150,150,0.2)' },
  annulBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: brand.red,
  },
  annulText: { color: brand.red, fontSize: 12, fontWeight: '800' },
  minuteHint: { fontSize: 12, textAlign: 'center' },
  cancelBtn: { alignItems: 'center', paddingVertical: 8 },
  cancelText: { fontSize: 14, fontWeight: '700' },
  footer: { flexDirection: 'row', gap: 10, marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  footerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
  },
  footerBtnText: { fontSize: 13, fontWeight: '700' },
});
