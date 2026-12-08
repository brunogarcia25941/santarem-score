/**
 * Como se mostra o jogador de um acontecimento:
 *  - com nome (com ou sem número): só o nome;
 *  - só com número: "N.º 9";
 *  - sem nada: null (quem chama mostra "Golo", "Vermelho"...).
 */
export function playerLabel(name?: string | null, number?: number | null): string | null {
  const clean = name?.trim();
  if (clean) return clean;
  return number != null ? `N.º ${number}` : null;
}

/** Para quem gere o jogo (lista do painel): nome e número juntos, para se poder conferir. */
export function playerLabelFull(name?: string | null, number?: number | null): string | null {
  const clean = name?.trim();
  if (clean && number != null) return `${clean} (n.º ${number})`;
  return playerLabel(name, number);
}

/** Texto do campo "N.º" → número (1–99) ou null se vazio; undefined se for inválido. */
export function parseShirtNumber(text: string): number | null | undefined {
  const clean = text.trim();
  if (!clean) return null;
  if (!/^\d{1,2}$/.test(clean)) return undefined;
  const n = Number(clean);
  return n >= 1 ? n : undefined;
}

interface LineupEntry {
  club_id: string;
  shirt_number: number | null;
  player_name: string | null;
}

/**
 * Nome a pôr no campo quando se muda o número (ou a equipa), a partir do onze inicial.
 * Um nome escrito à mão nunca é substituído; um número que não está no onze (um suplente, por
 * exemplo) deixa o nome vazio e regista-se só o número.
 */
export function autofillName(
  lineups: LineupEntry[],
  currentName: string,
  from: { clubId: string; number: string },
  to: { clubId: string; number: string }
): string {
  const lookup = ({ clubId, number }: { clubId: string; number: string }) => {
    const n = parseShirtNumber(number);
    if (!n) return '';
    return lineups.find((l) => l.club_id === clubId && l.shirt_number === n)?.player_name?.trim() ?? '';
  };
  // Só se mexe no campo se estiver vazio ou se o que lá está tiver sido preenchido por esta regra.
  if (currentName.trim() && currentName !== lookup(from)) return currentName;
  return lookup(to);
}
