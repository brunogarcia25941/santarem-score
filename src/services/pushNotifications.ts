import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabase';
import { track } from './analytics';

const PUSH_PREFS_KEY = '@santarem_score:push_prefs';
const LEGACY_PUSH_ENABLED_KEY = '@santarem_score:push_enabled'; // versão antiga: um só switch (golos)
const ASKED_KEY = '@santarem_score:push_asked'; // já se pediu a permissão na 1.ª abertura

/** O que o utilizador quer receber (independente da permissão do sistema). */
export interface PushPrefs {
  goals: boolean; // golos, autogolos e cartões
  start: boolean; // início de jogo
  end: boolean; // fim de jogo
}

const NO_PREFS: PushPrefs = { goals: false, start: false, end: false };
/** Por predefinição os três avisos vêm ligados (só chegam se o telemóvel der permissão). */
export const DEFAULT_PREFS: PushPrefs = { goals: true, start: true, end: true };

export const anyPushEnabled = (p: PushPrefs) => p.goals || p.start || p.end;

export async function getPushPrefs(): Promise<PushPrefs> {
  const raw = await AsyncStorage.getItem(PUSH_PREFS_KEY);
  if (raw) {
    try {
      return { ...NO_PREFS, ...JSON.parse(raw) };
    } catch {
      return NO_PREFS;
    }
  }
  // Quem tinha desligado o switch antigo continua sem avisos; os restantes ficam com tudo ligado.
  const legacy = await AsyncStorage.getItem(LEGACY_PUSH_ENABLED_KEY);
  return legacy === 'false' ? NO_PREFS : DEFAULT_PREFS;
}

export async function setPushPrefs(prefs: PushPrefs): Promise<void> {
  await AsyncStorage.setItem(PUSH_PREFS_KEY, JSON.stringify(prefs));
}

/**
 * Push (golos dos clubes favoritos). Só funciona numa build real (EAS) —
 * o Expo Go não tem os módulos nativos de push desta app. `push_tokens` não
 * está ligada a uma conta: cada aparelho tem a sua linha, identificada pelo
 * próprio token; a escrita passa por register_push_token (a tabela é
 * ilegível/inescrevível diretamente — ver migração `push_tokens_via_funcoes`).
 */

// Com a app aberta o sistema mostra TODAS as notificações. Antes, golos e cartões eram
// escondidos e substituídos por um banner ligado ao Realtime: se essa ligação estivesse caída
// (muito comum depois de a app estar em segundo plano), o aviso perdia-se sem rasto.
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    track('notification.received', { type: notification.request.content.data?.type ?? null, foreground: true });
    return {
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    };
  },
});

let cachedToken: string | null = null;

/**
 * No Android 13+ o pedido de permissão do sistema só aparece depois de existir pelo menos um
 * canal de notificações, por isso o canal cria-se ANTES de pedir.
 */
async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'default',
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/**
 * Pede a permissão com a janela do próprio telemóvel. `canAskAgain: false` quer dizer que o
 * sistema já não volta a mostrar a janela (foi recusada antes): só dá para mudar nas definições.
 */
export async function requestPushPermission(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  if (!Device.isDevice) return { granted: false, canAskAgain: false };
  try {
    await ensureAndroidChannel();
    const current = await Notifications.getPermissionsAsync();
    if (current.status === 'granted') return { granted: true, canAskAgain: true };
    if (current.canAskAgain === false) return { granted: false, canAskAgain: false };
    const answer = await Notifications.requestPermissionsAsync();
    track('push.permission', { status: answer.status });
    return { granted: answer.status === 'granted', canAskAgain: answer.canAskAgain !== false };
  } catch (err) {
    console.error('Erro a pedir permissão de notificações:', err);
    return { granted: false, canAskAgain: false };
  }
}

/**
 * Na primeira abertura da app pede logo a permissão (sem janela própria antes). Só uma vez:
 * depois, quem quiser usa "Não estás a receber notificações?" no Perfil.
 */
export async function askPushPermissionOnFirstLaunch(favoriteClubIds: string[]): Promise<void> {
  if (await AsyncStorage.getItem(ASKED_KEY)) return;
  await AsyncStorage.setItem(ASKED_KEY, 'true');
  const { granted } = await requestPushPermission();
  if (!granted) return;
  const prefs = await getPushPrefs();
  await setPushPrefs(prefs);
  if (anyPushEnabled(prefs)) await syncPushToken(favoriteClubIds, prefs);
}

/** Token deste aparelho. Nunca pede permissão: sem ela devolve null. */
async function getExpoPushToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  if (!Device.isDevice) return null; // emuladores não têm push

  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return null;
  await ensureAndroidChannel();

  const projectId = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return null; // build sem EAS configurado (ex.: Expo Go)

  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    cachedToken = data;
    return data;
  } catch (err) {
    console.error('Erro a obter o push token:', err);
    return null;
  }
}

/** Favoritos mais recentes conhecidos (definidos pela app depois de os ler do armazenamento). */
let knownFavorites: string[] | null = null;

export function setPushFavorites(favoriteClubIds: string[]) {
  knownFavorites = favoriteClubIds;
}

/**
 * Os registos no servidor correm UM DE CADA VEZ, pela ordem em que foram pedidos. Em paralelo,
 * um pedido antigo (com a lista de clubes vazia ou desatualizada) podia chegar depois do novo
 * e deixar o telemóvel sem receber avisos.
 */
let pending: Promise<unknown> = Promise.resolve();

function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const run = pending.then(task);
  pending = run.catch(() => {});
  return run;
}

async function registerNow(fallbackFavorites: string[], prefs: PushPrefs): Promise<boolean> {
  const token = await getExpoPushToken();
  if (!token) return false;
  // Lê-se no momento do envio: um pedido que esperou na fila usa sempre a lista atual.
  const favoriteClubIds = knownFavorites ?? fallbackFavorites;

  // Escrita via função SECURITY DEFINER: um upsert direto exigiria política
  // de SELECT, que deixaria qualquer app listar os tokens de todos.
  const { error } = await supabase.rpc('register_push_token', {
    p_token: token,
    p_club_ids: favoriteClubIds,
    p_platform: Platform.OS,
    p_notify_goals: prefs.goals,
    p_notify_start: prefs.start,
    p_notify_end: prefs.end,
  });

  if (error) {
    console.error('Erro a sincronizar push token:', error);
    track('push.register', { ok: false, code: (error as any).code ?? null });
    return false;
  }
  track('push.register', { ok: true, favorites: favoriteClubIds.length, goals: prefs.goals, start: prefs.start, end: prefs.end });
  return true;
}

/**
 * Sincroniza o token com os clubes favoritos e as preferências. Não pede permissão (para
 * isso há `requestPushPermission`). Chamado no arranque, quando os favoritos mudam, quando a
 * app volta a primeiro plano e depois de se dar permissão.
 */
export function syncPushToken(favoriteClubIds: string[], prefs: PushPrefs): Promise<boolean> {
  return inOrder(() => registerNow(favoriteClubIds, prefs));
}

/** true quando este telemóvel está em condições de receber os avisos pelo sistema. */
export async function isPushActive(): Promise<boolean> {
  if (!Device.isDevice) return false;
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'granted' && anyPushEnabled(await getPushPrefs());
}

/** Estado atual da permissão, sem pedir nada ao utilizador. */
export async function getPushPermissionStatus(): Promise<Notifications.PermissionStatus | 'unsupported'> {
  if (!Device.isDevice) return 'unsupported';
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

/** Remove o token deste aparelho (utilizador desligou as notificações). */
export function disablePushToken(): Promise<void> {
  return inOrder(async () => {
    const token = cachedToken ?? (await Notifications.getExpoPushTokenAsync().catch(() => null))?.data;
    if (!token) return;
    await supabase.rpc('unregister_push_token', { p_token: token });
    track('push.unregister');
  });
}
