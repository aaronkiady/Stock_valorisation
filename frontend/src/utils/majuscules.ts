// ==================================================================
// MAJUSCULES SANS ACCENTS
// - é è ê ë → E, à â → A, ç → C, œ → OE, æ → AE, ß → SS ...
// - La ponctuation est conservée.
// Même règle que normaliser_majuscules() côté backend (models.py).
// ==================================================================

const LIGATURES: Record<string, string> = {
  'œ': 'oe', 'Œ': 'OE', 'æ': 'ae', 'Æ': 'AE', 'ß': 'SS', 'ø': 'o', 'Ø': 'O', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D',
};

// Ponctuation typographique → équivalent simple (pour la SAISIE et l'enregistrement)
const PONCTUATION: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201A': "'", '\u2032': "'",
  '\u201C': '"', '\u201D': '"', '\u201E': '"', '\u00AB': '"', '\u00BB': '"',
  '\u2013': '-', '\u2014': '-', '\u2212': '-',
  '\u2026': '...',
  '\u00A0': ' ', '\u202F': ' ', '\u2009': ' ',
  '\u00D7': 'X',
};

const sansAccents = (texte: string): string =>
  texte
    .replace(/[œŒæÆßøØłŁđĐ]/g, (c) => LIGATURES[c] ?? c)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');

/**
 * AFFICHAGE : majuscules sans accents. Les autres symboles (flèches, ×, etc.) sont laissés tels quels
 * pour ne pas casser les boutons et icônes texte.
 */
export const majusculesAffichage = (texte: string): string =>
  sansAccents(texte).toUpperCase();

/**
 * SAISIE / ENREGISTREMENT : majuscules sans accents, ponctuation conservée,
 * tout autre caractère spécial non ASCII est supprimé (identique au backend).
 */
export const majusculesSaisie = (texte: string): string =>
  sansAccents(texte.replace(/[\u2018\u2019\u201A\u2032\u201C\u201D\u201E\u00AB\u00BB\u2013\u2014\u2212\u2026\u00A0\u202F\u2009\u00D7]/g, (c) => PONCTUATION[c] ?? c))
    .toUpperCase()
    .replace(/[^\x20-\x7E\n\r\t]/g, '');
