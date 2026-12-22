/**
 * MouvementDetails - Fenêtre « Voir » d'un mouvement
 * Affiche toutes les informations d'un mouvement de façon lisible.
 */
import React, { useEffect } from 'react';
import { Mouvement, Chantier } from '../types';
import { uploadApi } from '../services/api';
import {
  X, ArrowDownCircle, ArrowUpCircle, Lock, Flame, ArrowRight, MapPin, Package, FileText,
  Download, Calendar, User as UserIcon, Clock, Hash, MessageSquare, ClipboardList,
  CheckCircle, XCircle, Hourglass, Building2
} from 'lucide-react';

interface Props {
  mouvement: Mouvement;
  onClose: () => void;
}

// ==================================================================
// CONFIGURATION VISUELLE PAR TYPE ET PAR STATUT
// ==================================================================

// Charte OTI Madagascar : bleu (couleur principale) + orange (accent)
// Entrée = bleu ; Sortie / Consommation / Réservation = orange
const TYPES: Record<string, { label: string; icone: React.ReactNode; tuile: string; badge: string; accent: string }> = {
  ENTREE: {
    label: 'Entrée',
    icone: <ArrowDownCircle size={28} />,
    tuile: 'bg-white text-blue-700',
    badge: 'bg-blue-100 text-blue-800',
    accent: 'text-blue-700',
  },
  SORTIE: {
    label: 'Sortie',
    icone: <ArrowUpCircle size={28} />,
    tuile: 'bg-orange-500 text-white',
    badge: 'bg-orange-100 text-orange-800',
    accent: 'text-orange-600',
  },
  RESERVATION: {
    label: 'Réservation',
    icone: <Lock size={28} />,
    tuile: 'bg-orange-500 text-white',
    badge: 'bg-orange-100 text-orange-800',
    accent: 'text-orange-600',
  },
  CONSOMMATION: {
    label: 'Consommation',
    icone: <Flame size={28} />,
    tuile: 'bg-orange-500 text-white',
    badge: 'bg-orange-100 text-orange-800',
    accent: 'text-orange-600',
  },
};

const STATUTS: Record<string, { label: string; icone: React.ReactNode; classe: string }> = {
  'Validé': { label: 'Validé', icone: <CheckCircle size={14} />, classe: 'bg-green-100 text-green-800 ring-1 ring-green-300' },
  'Brouillon': { label: 'Brouillon', icone: <Hourglass size={14} />, classe: 'bg-yellow-100 text-yellow-800 ring-1 ring-yellow-300' },
  'Annulé': { label: 'Annulé', icone: <XCircle size={14} />, classe: 'bg-red-100 text-red-800 ring-1 ring-red-300' },
};

// ==================================================================
// FORMATAGE
// ==================================================================

const formatDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }) : '-';

// Les dates/heures du serveur sont en UTC sans fuseau : on les interprète en UTC (affichage à l'heure locale)
const enUTC = (d: string) => (/[zZ]|[+-]\d{2}:?\d{2}$/.test(d) ? d : `${d}Z`);
const formatDateHeure = (d?: string | null) =>
  d ? new Date(enUTC(d)).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';

const formatNombre = (n?: number | null) =>
  (n ?? 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 });

const formatMGA = (n?: number | null) =>
  `${(n ?? 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Ar`;

// ==================================================================
// SOUS-COMPOSANTS
// ==================================================================

const Section: React.FC<{ titre: string; icone: React.ReactNode; children: React.ReactNode }> = ({ titre, icone, children }) => (
  <section className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
    <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-900 mb-4">
      <span className="text-orange-500">{icone}</span>{titre}
    </h3>
    {children}
  </section>
);

const Ligne: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-start justify-between gap-4 py-2 border-b border-gray-100 last:border-0">
    <span className="text-sm text-gray-500 flex-shrink-0">{label}</span>
    <span className="text-sm font-medium text-gray-900 text-right break-words">{children}</span>
  </div>
);

const CarteChantier: React.FC<{ titre: string; chantier?: Chantier | null; couleur: string; vide: string }> = ({ titre, chantier, couleur, vide }) => (
  <div className={`flex-1 rounded-xl border-2 p-4 ${chantier ? couleur : 'border-dashed border-gray-200 bg-gray-50'}`}>
    <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-2">{titre}</p>
    {chantier ? (
      <>
        <p className="flex items-center gap-1 text-base font-bold text-gray-900">
          <MapPin size={16} className="flex-shrink-0 text-gray-500" />
          {chantier.emplacement || <span className="text-gray-400 font-normal italic">Localisation non renseignée</span>}
        </p>
        <p className="mt-1 font-mono text-sm font-semibold text-gray-800">{chantier.code}</p>
        <p className="text-sm text-gray-600">{chantier.nom}</p>
        {chantier.client && <p className="text-xs text-gray-500 mt-1">Client : {chantier.client}</p>}
      </>
    ) : (
      <p className="text-sm text-gray-400 italic">{vide}</p>
    )}
  </div>
);

// ==================================================================
// COMPOSANT PRINCIPAL
// ==================================================================

const MouvementDetails: React.FC<Props> = ({ mouvement: m, onClose }) => {
  // Fermeture avec la touche Échap
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const type = TYPES[m.type_mouvement] || TYPES.SORTIE;
  const statut = STATUTS[m.statut_validation] || STATUTS['Brouillon'];
  const estEntree = !!m.entree && m.entree > 0;
  const quantite = estEntree ? m.entree : m.sortie;
  const unite = m.article?.unite_mesure || m.stock?.unite || '';
  const prix = m.prix_unitaire ?? 0;
  const valeur = (quantite ?? 0) * prix;
  const validateurNom = m.validateur ? (m.validateur.full_name || m.validateur.username) : null;
  const numeroFiche = m.stock_numero ?? m.stock?.numero_fiche;

  const telechargerPj = async () => {
    if (!m.fichier_pj) return;
    try { await uploadApi.downloadPj(m.fichier_pj); } catch { alert('Impossible de télécharger la pièce jointe'); }
  };

  return (
    <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-gray-50 rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>

        {/* ===== EN-TÊTE ===== */}
        <div className="bg-gradient-to-r from-blue-900 via-blue-800 to-blue-600 text-white px-6 py-5 flex-shrink-0 border-b-4 border-orange-500">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className={`rounded-xl p-3 shadow-md ${type.tuile}`}>{type.icone}</div>
              <div>
                <p className="text-sm font-medium flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-orange-500 text-white text-xs font-bold uppercase tracking-wide">{m.type_stock ? m.type_stock : type.label}</span>
                  <span className="text-blue-100">Mouvement #{m.id}</span>
                </p>
                <h2 className="text-2xl font-bold leading-tight">
                  {m.numero_bs_br_cj ? `Pièce ${m.numero_bs_br_cj}` : 'Sans numéro de pièce'}
                </h2>
                <p className="text-sm text-blue-100 mt-1 flex items-center gap-1">
                  <Calendar size={14} /> {formatDate(m.date)}
                </p>
              </div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <button onClick={onClose} className="text-white/80 hover:text-white hover:bg-white/20 rounded-lg p-1 transition-colors" title="Fermer (Échap)">
                <X size={24} />
              </button>
              <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold ${statut.classe}`}>
                {statut.icone}{statut.label}
              </span>
            </div>
          </div>
        </div>

        {/* ===== CONTENU (défilant) ===== */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">

          {/* Chiffres clés */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white rounded-xl border border-gray-200 border-t-4 border-t-blue-700 p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Quantité</p>
              <p className={`text-3xl font-extrabold mt-1 ${type.accent}`}>
                {estEntree ? '+' : '−'}{formatNombre(quantite)}
                <span className="text-base font-semibold text-gray-500 ml-1">{unite}</span>
              </p>
              <p className="text-xs text-gray-500 mt-1">{estEntree ? 'Entrée en stock' : 'Sortie de stock'}</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 border-t-4 border-t-blue-700 p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Prix unitaire</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">{formatMGA(prix)}</p>
              <p className="text-xs text-gray-500 mt-1">{estEntree ? "Prix d'achat" : 'Valorisé au CMUP'}</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 border-t-4 border-t-orange-500 p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Valeur totale</p>
              <p className="text-2xl font-bold text-blue-800 mt-1">{formatMGA(valeur)}</p>
              <p className="text-xs text-gray-500 mt-1">Quantité × prix unitaire</p>
            </div>
          </div>

          {/* Trajet */}
          <Section titre="Trajet" icone={<Building2 size={14} />}>
            <div className="flex flex-col md:flex-row items-stretch gap-3">
              <CarteChantier titre="Départ" chantier={m.chantier_depart} couleur="border-orange-300 bg-orange-50" vide="Aucun (fournisseur, extérieur…)" />
              <div className="flex items-center justify-center text-gray-400">
                <ArrowRight size={28} className="rotate-90 md:rotate-0 text-orange-500" />
              </div>
              <CarteChantier titre="Arrivée" chantier={m.chantier_arrivee} couleur="border-blue-300 bg-blue-50" vide="Aucune arrivée" />
            </div>
            {m.chantier && (
              <p className="mt-4 text-sm text-blue-900 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
                Stock impacté : <strong>Fiche {numeroFiche != null ? `N°${String(numeroFiche).padStart(5, '0')}` : '-'}</strong> du chantier{' '}
                <strong>{m.chantier.emplacement ? `${m.chantier.emplacement} — ` : ''}{m.chantier.code}</strong>
              </p>
            )}
          </Section>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Article */}
            <Section titre="Article" icone={<Package size={14} />}>
              <p className="text-lg font-bold text-gray-900">{m.article?.nom || '-'}</p>
              <p className="font-mono text-sm text-gray-500 mb-3">{m.article?.reference_interne || ''}</p>
              <Ligne label="Unité">{unite || '-'}</Ligne>
              <Ligne label="CMUP actuel">{formatMGA(m.article?.cout)}</Ligne>
              {m.article?.responsable && <Ligne label="Responsable article">{m.article.responsable}</Ligne>}
            </Section>

            {/* Pièce et documents */}
            <Section titre="Pièce et documents" icone={<FileText size={14} />}>
              <Ligne label="Réf. de la PJ du mouvement">{m.numero_bs_br_cj || '-'}</Ligne>
              <Ligne label="Réf. de l'inventaire/ajustement">{m.reference_document || '-'}</Ligne>
              <Ligne label="N° fiche de stock">{numeroFiche != null ? `N°${String(numeroFiche).padStart(5, '0')}` : '-'}</Ligne>
              <Ligne label="Inventaire / Ajustement">
                {m.type_stock ? (
                  <span className={`px-2 py-0.5 rounded-md text-xs font-bold ${m.type_stock === 'Ajustement' ? 'bg-orange-100 text-orange-800' : 'bg-blue-100 text-blue-800'}`}>
                    {m.type_stock}
                  </span>
                ) : '-'}
              </Ligne>
              <Ligne label="Pièce jointe">
                {m.fichier_pj ? (
                  <button onClick={telechargerPj} title={m.fichier_pj} className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 hover:underline">
                    <Download size={14} /><span className="truncate max-w-[180px]">{m.fichier_pj}</span>
                  </button>
                ) : <span className="text-gray-400">Aucune</span>}
              </Ligne>
            </Section>
          </div>

          {/* Tâche + commentaire */}
          {(m.tache || m.commentaire) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {m.tache && (
                <Section titre="Tâche" icone={<ClipboardList size={14} />}>
                  <p className="text-base font-semibold text-orange-800 bg-orange-50 border border-orange-200 rounded-lg px-4 py-3">{m.tache}</p>
                </Section>
              )}
              <div className={m.tache ? '' : 'md:col-span-2'}>
                <Section titre="Commentaire" icone={<MessageSquare size={14} />}>
                  {m.commentaire
                    ? <p data-casse-libre className="text-sm text-gray-800 whitespace-pre-wrap leading-relaxed bg-gray-50 rounded-lg px-4 py-3 border border-gray-100">{m.commentaire}</p>
                    : <p className="text-sm text-gray-400 italic">Aucun commentaire</p>}
                </Section>
              </div>
            </div>
          )}

          {/* Traçabilité */}
          <Section titre="Traçabilité" icone={<Clock size={14} />}>
            <ol className="relative border-l-2 border-blue-100 ml-2 space-y-5">
              <li className="ml-5">
                <span className="absolute -left-[9px] w-4 h-4 rounded-full bg-blue-700 ring-4 ring-white" />
                <p className="text-sm font-semibold text-gray-900">Saisi</p>
                <p className="text-sm text-gray-600 flex items-center gap-1"><UserIcon size={13} /> {m.utilisateur || 'Inconnu'}</p>
                <p className="text-xs text-gray-500">{formatDateHeure(m.date_saisie || m.created_at)}</p>
              </li>
              <li className="ml-5">
                <span className="absolute -left-[9px] w-4 h-4 rounded-full bg-orange-500 ring-4 ring-white" />
                <p className="text-sm font-semibold text-gray-900">Date du mouvement</p>
                <p className="text-xs text-gray-500">{formatDate(m.date)}</p>
              </li>
              <li className="ml-5">
                {m.statut_validation === 'Validé' ? (
                  <>
                    <span className="absolute -left-[9px] w-4 h-4 rounded-full bg-green-500 ring-4 ring-white" />
                    <p className="text-sm font-semibold text-green-700">Validé</p>
                    <p className="text-sm text-gray-600 flex items-center gap-1"><UserIcon size={13} /> {validateurNom || 'Inconnu'}</p>
                    <p className="text-xs text-gray-500">{formatDateHeure(m.date_validation)}</p>
                  </>
                ) : m.statut_validation === 'Annulé' ? (
                  <>
                    <span className="absolute -left-[9px] w-4 h-4 rounded-full bg-red-500 ring-4 ring-white" />
                    <p className="text-sm font-semibold text-red-700">Annulé</p>
                    <p className="text-xs text-gray-500">Ce mouvement n'a aucun effet sur le stock.</p>
                  </>
                ) : (
                  <>
                    <span className="absolute -left-[9px] w-4 h-4 rounded-full bg-yellow-400 ring-4 ring-white animate-pulse" />
                    <p className="text-sm font-semibold text-yellow-700">En attente de validation</p>
                    <p className="text-xs text-gray-500">Le stock sera mis à jour à la validation.</p>
                  </>
                )}
              </li>
            </ol>
          </Section>
        </div>

        {/* ===== PIED ===== */}
        <div className="flex-shrink-0 flex items-center justify-between px-6 py-4 border-t bg-white">
          <span className="text-xs text-gray-400 flex items-center gap-1"><Hash size={12} />{m.id}</span>
          <button onClick={onClose} className="px-6 py-2 bg-blue-800 text-white rounded-lg hover:bg-blue-900 transition-colors font-medium shadow-sm">
            Fermer
          </button>
        </div>
      </div>
    </div>
  );
};

export default MouvementDetails;
