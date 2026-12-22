import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Chantier, Stock, User, TypeMouvement } from '../types';
import { mouvementsApi, stocksApi, chantiersApi, articlesApi, uploadApi } from '../services/api';
import {
  Plus, Trash2, Layers, AlertCircle, FileText, ArrowDownCircle, ArrowUpCircle, Save, Calendar,
  Lock, Info, ArrowRight, CheckCircle, Loader, Flame
} from 'lucide-react';
import SearchableSelect from './SearchableSelect';
import SearchableSelectAPI from './SearchableSelectAPI';
import { useAuth } from '../contexts/AuthContext';

const generateId = () => Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);

interface LigneMouvement {
  id: string;
  article_id?: number;
  stock_id?: number;
  quantite: number;
  prix_unitaire: number;
  unite: string;
  stock_info?: Stock | null;
  fiche_manquante?: boolean;     // ✅ aucune fiche de stock trouvée sur le chantier concerné
  verification?: boolean;        // ✅ vérification en cours
  quantite_originale?: number;   // ✅ édition d'une réservation : qté déjà déduite du stock source
  tache?: string;                // ✅ Tâche (uniquement pour une CONSOMMATION)
}

const nouvelleLigne = (): LigneMouvement => ({
  id: generateId(), quantite: 0, prix_unitaire: 0, unite: 'unité', stock_info: null, fiche_manquante: false, tache: ''
});

const formatChantier = (c?: Chantier | null) => {
  if (!c) return '-';
  return `${c.emplacement ? `${c.emplacement} - ` : ''}${c.code} - ${c.nom}${c.client ? ` (${c.client})` : ''}`;
};

const MouvementGroupe: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const currentUser = user as User | null;

  const pieceToEdit = searchParams.get('piece');
  const isEditing = !!pieceToEdit;

  // ✅ Chantiers autorisés (Admin et RespStock : null = tous les chantiers)
  const chantiersAutorises = useMemo<number[] | null>(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'admin' || currentUser.role === 'RespStock') return null;
    return currentUser.chantiers || [];
  }, [currentUser]);

  const estAutorise = useCallback(
    (id?: number) => id !== undefined && (chantiersAutorises === null || chantiersAutorises.includes(id)),
    [chantiersAutorises]
  );

  const [chantiers, setChantiers] = useState<Chantier[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingEdit, setLoadingEdit] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [typeMouvement, setTypeMouvement] = useState<TypeMouvement>('ENTREE');
  const [chantierDepartId, setChantierDepartId] = useState<number | undefined>(undefined);
  const [chantierArriveeId, setChantierArriveeId] = useState<number | undefined>(undefined);

  // ✅ CONSOMMATION = fonctionne comme une SORTIE (arrivée optionnelle) + une tâche par ligne
  const estTypeSortie = (t: TypeMouvement) => t === 'SORTIE' || t === 'CONSOMMATION';
  const typeSortie = estTypeSortie(typeMouvement);
  const estConsommation = typeMouvement === 'CONSOMMATION';

  const [dateMouvement, setDateMouvement] = useState(new Date().toISOString().split('T')[0]);
  const [numeroPiece, setNumeroPiece] = useState(pieceToEdit || '');
  const [fichierPj, setFichierPj] = useState<string | undefined>(undefined);
  const [commentaire, setCommentaire] = useState('');
  const [uploadingPj, setUploadingPj] = useState(false);
  const pjInputRef = useRef<HTMLInputElement>(null);

  const [lignes, setLignes] = useState<LigneMouvement[]>([nouvelleLigne()]);
  const lignesRef = useRef<LigneMouvement[]>(lignes);
  useEffect(() => { lignesRef.current = lignes; }, [lignes]);

  // ==================================================================
  // CHANTIERS DÉRIVÉS
  // ==================================================================

  // Chantier "opérationnel" envoyé comme chantier_id (logique de calcul inchangée)
  //  - ENTREE      : chantier d'arrivée
  //  - SORTIE / CONSOMMATION : chantier de départ
  //  - RESERVATION : chantier bénéficiaire (= arrivée)
  const chantierOperationId = typeSortie ? chantierDepartId : chantierArriveeId;

  // Chantier dont on consulte la fiche de stock
  //  - ENTREE      : arrivée (vérifier que la fiche existe)
  //  - SORTIE / CONSOMMATION : départ (afficher le disponible)
  //  - RESERVATION : départ = chantier source choisi (n'importe quel chantier)
  const chantierStockId = typeMouvement === 'ENTREE' ? chantierArriveeId : chantierDepartId;

  const chantierDepartAffiche = chantiers.find(c => c.id === chantierDepartId);
  const chantierArriveeAffiche = chantiers.find(c => c.id === chantierArriveeId);
  const chantierStockAffiche = chantiers.find(c => c.id === chantierStockId);

  // ==================================================================
  // CHARGEMENT
  // ==================================================================

  const loadChantiers = async () => {
    try {
      setLoading(true);
      // tous=1 : liste complète (chantier non opérationnel, chantier source d'une réservation)
      const chantiersData = await chantiersApi.getAll({ per_page: 1000, tous: true });
      let chantiersArray: Chantier[] = [];
      if (Array.isArray(chantiersData)) chantiersArray = chantiersData;
      else if (chantiersData && typeof chantiersData === 'object') chantiersArray = (chantiersData as any).chantiers || [];
      setChantiers(chantiersArray);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement');
    } finally { setLoading(false); }
  };

  useEffect(() => { loadChantiers(); }, []);

  // Récupère la fiche de stock (chantier, article) — null si inexistante
  const chargerFicheStock = async (chantierId: number | undefined, articleId: number): Promise<Partial<LigneMouvement>> => {
    if (!chantierId) return { stock_id: undefined, stock_info: null, fiche_manquante: false };
    try {
      const stock = await stocksApi.find(chantierId, articleId);
      return { stock_id: stock.id, stock_info: stock, fiche_manquante: false };
    } catch {
      return { stock_id: undefined, stock_info: null, fiche_manquante: true };
    }
  };

  // Mode édition : charger la pièce existante
  useEffect(() => {
    if (!(isEditing && pieceToEdit && !loading)) return;
    const loadEditData = async () => {
      try {
        setLoadingEdit(true);
        const mvts = await mouvementsApi.getByPiece(pieceToEdit);
        const brouillons = mvts.filter(m => m.statut_validation === 'Brouillon');
        const source = brouillons.length > 0 ? brouillons : mvts;
        if (source.length === 0) return;

        const first = source[0];
        const type = first.type_mouvement;
        const depart = first.chantier_depart_id ?? (estTypeSortie(type) ? first.chantier_id : undefined) ?? first.stock?.chantier_id ?? undefined;
        const arrivee = first.chantier_arrivee_id ?? (!estTypeSortie(type) ? first.chantier_id : undefined) ?? undefined;

        setDateMouvement(first.date);
        setNumeroPiece(first.numero_bs_br_cj);
        setTypeMouvement(type);
        setChantierDepartId(depart);
        setChantierArriveeId(arrivee);
        setCommentaire(first.commentaire || '');
        setFichierPj(first.fichier_pj || undefined);

        const stockChantier = type === 'ENTREE' ? arrivee : depart;

        const loadedLignes: LigneMouvement[] = await Promise.all(source.map(async (m, idx) => {
          const info = await chargerFicheStock(stockChantier, m.article_id);
          const quantite = m.entree || m.sortie || 0;
          return {
            id: `edit-${idx}-${Date.now()}`,
            article_id: m.article_id,
            quantite,
            prix_unitaire: m.prix_unitaire || 0,
            unite: m.article?.unite_mesure || 'unité',
            ...info,
            stock_id: info.stock_id ?? m.stock_id,
            quantite_originale: type === 'RESERVATION' ? quantite : undefined,
            tache: (m as any).tache || '',
          };
        }));
        setLignes(loadedLignes.length > 0 ? loadedLignes : [nouvelleLigne()]);
      } catch (err) {
        setError('Impossible de charger les mouvements existants.');
      } finally {
        setLoadingEdit(false);
      }
    };
    loadEditData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, pieceToEdit, loading]);

  // ✅ Quand le chantier de stock change (départ pour SORTIE, arrivée pour ENTREE),
  //    on re-vérifie les fiches des lignes déjà saisies
  const verifSeq = useRef(0);
  useEffect(() => {
    if (loading || loadingEdit) return;
    const lignesAvecArticle = lignesRef.current.filter(l => l.article_id);
    if (lignesAvecArticle.length === 0) return;

    const seq = ++verifSeq.current;
    setLignes(prev => prev.map(l => l.article_id ? { ...l, verification: true } : l));

    (async () => {
      const resultats: Record<string, Partial<LigneMouvement>> = {};
      await Promise.all(lignesAvecArticle.map(async l => {
        resultats[l.id] = await chargerFicheStock(chantierStockId, l.article_id!);
      }));
      if (seq !== verifSeq.current) return; // réponse obsolète
      setLignes(prev => prev.map(l => {
        const r = resultats[l.id];
        if (!r) return l;
        const prix = typeMouvement === 'ENTREE' ? l.prix_unitaire : (r.stock_info?.article?.cout || 0);
        return { ...l, ...r, prix_unitaire: prix, verification: false };
      }));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chantierStockId]);

  // ==================================================================
  // HANDLERS EN-TÊTE
  // ==================================================================

  const handlePjUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setUploadingPj(true);
      const result = await uploadApi.uploadFile(file);
      setFichierPj(result.filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur upload');
    } finally { setUploadingPj(false); }
  };

  const handleTypeChange = (t: TypeMouvement) => {
    if (t === typeMouvement || isEditing) return;
    setError(null);
    setTypeMouvement(t);
    setLignes([nouvelleLigne()]); // les articles proposés dépendent du type

  };

  const handleDepartChange = (v: number | string | undefined) => {
    const id = v === undefined || v === '' ? undefined : Number(v);
    setChantierDepartId(id);
    if (id !== undefined && id === chantierArriveeId) setChantierArriveeId(undefined);
  };

  const handleArriveeChange = (v: number | string | undefined) => {
    const id = v === undefined || v === '' ? undefined : Number(v);
    setChantierArriveeId(id);
    if (id !== undefined && id === chantierDepartId) setChantierDepartId(undefined);
  };

  // ==================================================================
  // HANDLERS LIGNES
  // ==================================================================

  const addLigne = () => setLignes(prev => [...prev, nouvelleLigne()]);

  const removeLigne = (id: string) => {
    if (lignes.length === 1) { setError('Il doit y avoir au moins une ligne'); return; }
    setLignes(prev => prev.filter(l => l.id !== id));
  };

  // ✅ mise à jour fonctionnelle (évite d'écraser d'autres lignes après un await)
  const updateLigne = (id: string, updates: Partial<LigneMouvement>) => {
    setLignes(prev => prev.map(l => l.id === id ? { ...l, ...updates } : l));
  };

  const handleArticleChange = async (ligneId: string, articleId: number | undefined) => {
    if (!articleId) {
      updateLigne(ligneId, { article_id: undefined, stock_id: undefined, stock_info: null, fiche_manquante: false });
      return;
    }
    if (!chantierStockId) {
      setError(typeMouvement === 'ENTREE'
        ? "Veuillez d'abord sélectionner l'arrivée."
        : "Veuillez d'abord sélectionner le départ.");
      return;
    }

    setError(null);
    updateLigne(ligneId, { article_id: articleId, verification: true, stock_info: null, fiche_manquante: false });

    let uniteArticle = 'unité';
    try {
      const article = await articlesApi.getById(articleId);
      uniteArticle = article.unite_mesure || 'unité';
    } catch { /* unité par défaut */ }

    const info = await chargerFicheStock(chantierStockId, articleId);
    const updates: Partial<LigneMouvement> = { ...info, unite: uniteArticle, verification: false };
    if (typeMouvement !== 'ENTREE') {
      updates.prix_unitaire = info.stock_info?.article?.cout || 0;
    }
    updateLigne(ligneId, updates);

    if (info.fiche_manquante) {
      setError(typeMouvement === 'ENTREE'
        ? `Aucune fiche de stock pour cet article sur l'arrivée (${chantierStockAffiche?.code || ''}). Créez d'abord la fiche dans "Gestion du Stock".`
        : `Aucune fiche de stock pour cet article sur le chantier ${chantierStockAffiche?.code || ''}.`);
    }
  };

  const searchArticles = useCallback(async (searchTerm: string) => {
    try {
      const selectedIds = lignesRef.current.map(l => l.article_id).filter((id): id is number => id !== undefined);

      if (typeMouvement === 'ENTREE') {
        const data = await articlesApi.getAll({ search: searchTerm, per_page: 50 });
        return (data.articles || [])
          .filter(a => !selectedIds.includes(a.id))
          .map(a => ({ value: a.id, label: a.nom, sublabel: a.reference_interne }));
      }

      if (!chantierStockId) return [];
      const stockData = await stocksApi.getAll({
        chantier_id: chantierStockId,
        search: searchTerm,
        statut_validation: 'Validé',
        per_page: 50
      });

      return (stockData.stocks || [])
        .filter(s => s.quantite_finale > 0 && !selectedIds.includes(s.article_id))
        .map(s => ({
          value: s.article_id,
          label: s.article?.nom || `Article #${s.article_id}`,
          sublabel: `${s.article?.reference_interne || ''} - Dispo: ${s.quantite_finale} ${s.unite || ''}${s.reference_document ? ` - Réf. doc: ${s.reference_document}` : ''}`
        }));
    } catch (err) {
      return [];
    }
  }, [chantierStockId, typeMouvement]);

  const getArticleLabel = useCallback(async (articleId: number) => {
    try {
      const article = await articlesApi.getById(articleId);
      return `${article.nom} (${article.reference_interne})`;
    } catch (err) { return `Article #${articleId}`; }
  }, []);

  // ==================================================================
  // OPTIONS DES SÉLECTEURS
  // ==================================================================

  const chantiersActifs = useMemo(() => chantiers.filter(c => c.statut === 'Actif'), [chantiers]);

  const toOption = (c: Chantier) => ({
    value: c.id,
    label: c.emplacement ? `${c.emplacement} — ${c.code}` : c.code,
    sublabel: `${c.nom}${c.client ? ` - ${c.client}` : ''}`
  });

  // Départ : obligatoire et limité aux chantiers autorisés pour une SORTIE / CONSOMMATION,
  //          obligatoire et libre (n'importe quel chantier) pour une RESERVATION,
  //          optionnel et libre pour une ENTREE
  const optionsDepart = useMemo(() => chantiersActifs
    .filter(c => c.id !== chantierArriveeId)
    .map(toOption), [chantiersActifs, chantierArriveeId]);

  // Arrivée : obligatoire et limitée aux chantiers autorisés pour ENTREE/RESERVATION,
  //           libre (optionnelle) pour une SORTIE, désactivée pour une CONSOMMATION
  const optionsArrivee = useMemo(() => chantiersActifs
    .filter(c => c.id !== chantierDepartId)
    .map(toOption), [chantiersActifs, chantierDepartId]);

  // ✅ Le mouvement porte sur le stock d'un chantier non assigné à l'utilisateur → enregistrement bloqué
  //    (ENTREE/RESERVATION : chantier d'arrivée ; SORTIE/CONSOMMATION : chantier de départ)
  const accesRefuse = chantierOperationId !== undefined && !estAutorise(chantierOperationId);
  const chantierOperationAffiche = chantiers.find(c => c.id === chantierOperationId);

  const departObligatoire = typeMouvement !== 'ENTREE';
  const arriveeObligatoire = !typeSortie;

  // ==================================================================
  // SOUMISSION
  // ==================================================================

  const disponibleLigne = (l: LigneMouvement) => {
    if (!l.stock_info) return 0;
    // En édition d'une réservation, la quantité d'origine est déjà déduite du stock source
    return l.stock_info.quantite_finale + (typeMouvement === 'RESERVATION' ? (l.quantite_originale || 0) : 0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null); setSuccess(null);

    if (typeSortie && !chantierDepartId) { setError('Veuillez sélectionner le départ'); return; }
    if (typeMouvement === 'ENTREE' && !chantierArriveeId) { setError("Veuillez sélectionner l'arrivée"); return; }
    if (typeMouvement === 'RESERVATION') {
      if (!chantierDepartId) { setError('Veuillez sélectionner le départ (source de la réservation)'); return; }
      if (!chantierArriveeId) { setError("Veuillez sélectionner l'arrivée (bénéficiaire)"); return; }
    }
    const departEffectif = chantierDepartId;
    const arriveeEffective = chantierArriveeId;
    if (departEffectif && arriveeEffective && departEffectif === arriveeEffective) {
      setError("Le départ et l'arrivée doivent être différents"); return;
    }
    if (!dateMouvement) { setError('Date du mouvement requise'); return; }
    if (!numeroPiece.trim()) { setError('N° de pièce (BS/BR/CJ) requis'); return; }
    if (lignes.length === 0) { setError('Ajoutez au moins une ligne'); return; }

    if (!estAutorise(chantierOperationId)) {
      setError(`Vous n'avez pas accès au chantier ${typeSortie ? 'de départ' : "d'arrivée"}.`);
      return;
    }

    const articleIds = lignes.map(l => l.article_id).filter(id => id !== undefined);
    if (new Set(articleIds).size !== articleIds.length) {
      setError('Vous avez sélectionné le même article plusieurs fois. Veuillez corriger les lignes.');
      return;
    }

    for (let i = 0; i < lignes.length; i++) {
      const l = lignes[i];
      if (!l.article_id) { setError(`Ligne ${i + 1} : article requis`); return; }
      if (l.verification) { setError(`Ligne ${i + 1} : vérification du stock en cours, patientez...`); return; }
      if (l.fiche_manquante || !l.stock_id) {
        setError(typeMouvement === 'ENTREE'
          ? `Ligne ${i + 1} : aucune fiche de stock sur l'arrivée. Créez d'abord la fiche dans "Gestion du Stock".`
          : `Ligne ${i + 1} : aucune fiche de stock trouvée sur le chantier ${chantierStockAffiche?.code || ''}.`);
        return;
      }
      if (l.quantite <= 0) { setError(`Ligne ${i + 1} : quantité > 0 requise`); return; }
      if (typeMouvement === 'ENTREE' && l.prix_unitaire <= 0) { setError(`Ligne ${i + 1} : prix unitaire > 0 requis`); return; }
      if (typeMouvement !== 'ENTREE' && l.quantite > disponibleLigne(l)) {
        setError(`Ligne ${i + 1} : Stock insuffisant (dispo: ${disponibleLigne(l)})`); return;
      }
    }

    try {
      setSaving(true);
      const payload = {
        date: dateMouvement,
        numero_bs_br_cj: numeroPiece,
        fichier_pj: fichierPj,
        commentaire: commentaire,
        type_mouvement: typeMouvement,
        chantier_depart_id: departEffectif ?? null,
        chantier_arrivee_id: arriveeEffective ?? null,
        mouvements: lignes.map(l => ({
          chantier_id: chantierOperationId,
          article_id: l.article_id!,
          unite: l.unite,
          entree: typeMouvement === 'ENTREE' ? l.quantite : undefined,
          sortie: typeMouvement !== 'ENTREE' ? l.quantite : undefined,
          prix_unitaire: l.prix_unitaire,
          tache: estConsommation ? (l.tache || '').trim() : undefined,
        }))
      };

      const result = isEditing
        ? await mouvementsApi.updateBatch(pieceToEdit!, payload)
        : await mouvementsApi.createBatch(payload);

      if (result.erreurs && result.erreurs.length > 0) {
        const details = result.erreurs.map((er: { ligne: number; erreur: string }) => `Ligne ${er.ligne}: ${er.erreur}`).join(' | ');
        setError(`Certaines lignes ont échoué : ${details}`);
        if (result.crees > 0) setSuccess(`${result.crees} mouvement(s) enregistré(s)`);
      } else {
        setSuccess(`${result.crees} mouvement(s) enregistré(s) avec succès`);
        setTimeout(() => navigate('/mouvements'), 2000);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de l'enregistrement");
    } finally { setSaving(false); }
  };

  const formatPrice = (price: number): string =>
    new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'MGA' }).format(price);

  // ==================================================================
  // RENDU
  // ==================================================================

  if (loading || loadingEdit) {
    return (
      <div className="flex flex-col items-center justify-center h-64 space-y-4">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
        {loadingEdit && <p className="text-gray-500">Chargement des mouvements de la pièce...</p>}
      </div>
    );
  }

  const articlesDesactives = !chantierOperationId || !chantierStockId;
  const placeholderArticle = articlesDesactives
    ? (typeSortie ? "Sélectionnez d'abord le départ" : "Sélectionnez d'abord l'arrivée")
    : 'Taper le nom...';

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 flex items-center">
            <Layers className="mr-3" size={32} />
            {isEditing ? 'Modifier la pièce justificative' : 'Saisie groupée de mouvements'}
          </h1>
          <p className="text-gray-600 mt-1">Une pièce justificative = plusieurs lignes d'articles</p>
        </div>
      </div>

      {error && <div className="mb-4 bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg flex items-start"><AlertCircle className="mr-2 mt-0.5 flex-shrink-0" size={20} /><span>{error}</span></div>}
      {success && <div className="mb-4 bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg">✓ {success}</div>}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-900">Informations de la pièce justificative</h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1"><Calendar className="inline mr-1" size={14} /> Date de saisie</label>
              <input type="text" value={new Date().toLocaleString('fr-FR')} className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-gray-100 text-gray-600" readOnly />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1"><Calendar className="inline mr-1" size={14} /> Date du mouvement <span className="text-red-500">*</span></label>
              <input type="date" value={dateMouvement} onChange={(e) => setDateMouvement(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" required />
            </div>
          </div>
          {/* Type de mouvement */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Type de mouvement de la pièce <span className="text-red-500">*</span></label>
            <div className="flex flex-wrap gap-4">
              <label className={`flex items-center px-4 py-3 rounded-lg border-2 cursor-pointer transition-all ${typeMouvement === 'ENTREE' ? 'border-green-500 bg-green-50' : 'border-gray-300 hover:border-green-300'}`}>
                <input type="radio" name="type_global" value="ENTREE" checked={typeMouvement === 'ENTREE'} onChange={() => handleTypeChange('ENTREE')} className="mr-2" disabled={isEditing} />
                <ArrowDownCircle className="mr-1 text-green-600" size={18} /><span className="font-medium text-green-700">Entrée</span>
              </label>
              <label className={`flex items-center px-4 py-3 rounded-lg border-2 cursor-pointer transition-all ${typeMouvement === 'SORTIE' ? 'border-red-500 bg-red-50' : 'border-gray-300 hover:border-red-300'}`}>
                <input type="radio" name="type_global" value="SORTIE" checked={typeMouvement === 'SORTIE'} onChange={() => handleTypeChange('SORTIE')} className="mr-2" disabled={isEditing} />
                <ArrowUpCircle className="mr-1 text-red-600" size={18} /><span className="font-medium text-red-700">Sortie</span>
              </label>
              <label className={`flex items-center px-4 py-3 rounded-lg border-2 cursor-pointer transition-all ${typeMouvement === 'RESERVATION' ? 'border-orange-500 bg-orange-50' : 'border-gray-300 hover:border-orange-300'}`}>
                <input type="radio" name="type_global" value="RESERVATION" checked={typeMouvement === 'RESERVATION'} onChange={() => handleTypeChange('RESERVATION')} className="mr-2" disabled={isEditing} />
                <Lock className="mr-1 text-orange-600" size={18} /><span className="font-medium text-orange-700">Réservation</span>
              </label>
              <label className={`flex items-center px-4 py-3 rounded-lg border-2 cursor-pointer transition-all ${typeMouvement === 'CONSOMMATION' ? 'border-purple-500 bg-purple-50' : 'border-gray-300 hover:border-purple-300'}`}>
                <input type="radio" name="type_global" value="CONSOMMATION" checked={typeMouvement === 'CONSOMMATION'} onChange={() => handleTypeChange('CONSOMMATION')} className="mr-2" disabled={isEditing} />
                <Flame className="mr-1 text-purple-600" size={18} /><span className="font-medium text-purple-700">Consommation</span>
              </label>
            </div>
          </div>

          {/* Chantier de départ -> Chantier d'arrivée */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-4 items-start">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Départ {departObligatoire ? <span className="text-red-500">*</span> : <span className="text-gray-400 font-normal">(optionnel)</span>}
              </label>
              <SearchableSelect
                options={optionsDepart}
                value={chantierDepartId}
                onChange={handleDepartChange}
                placeholder={departObligatoire ? 'Sélectionner le départ...' : 'Aucun (fournisseur, autre...)'}
                allowEmpty={!departObligatoire}
                disabled={isEditing}
              />
              {typeSortie && <p className="text-xs text-gray-500 mt-1">Le stock disponible de ce chantier sera affiché pour chaque article.</p>}
              {typeMouvement === 'RESERVATION' && <p className="text-xs text-gray-500 mt-1">Chantier source de la réservation : son stock disponible sera affiché pour chaque article.</p>}
            </div>

            <div className="hidden md:flex items-center justify-center pt-8 text-gray-400">
              <ArrowRight size={24} />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Arrivée {typeMouvement === 'RESERVATION' ? '(bénéficiaire) ' : ''}
                {arriveeObligatoire ? <span className="text-red-500">*</span> : <span className="text-gray-400 font-normal">(optionnel)</span>}
              </label>
              <SearchableSelect
                options={optionsArrivee}
                value={chantierArriveeId}
                onChange={handleArriveeChange}
                placeholder={arriveeObligatoire ? "Sélectionner l'arrivée..." : 'Aucun'}
                allowEmpty={!arriveeObligatoire}
                disabled={isEditing}
              />
              {typeMouvement === 'ENTREE' && <p className="text-xs text-gray-500 mt-1">Une fiche de stock doit exister sur ce chantier pour chaque article.</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Référence pièce <span className="text-red-500">*</span></label>
              <input type="text" value={numeroPiece} onChange={(e) => setNumeroPiece(e.target.value)} className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${isEditing ? 'bg-gray-100' : ''}`} placeholder="Ex: BS-2025-001" required readOnly={isEditing} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1"><FileText className="inline mr-1" size={14} /> Pièce jointe</label>
              <input ref={pjInputRef} type="file" onChange={handlePjUpload} className="hidden" />
              <button type="button" onClick={() => pjInputRef.current?.click()} disabled={uploadingPj} className="w-full px-3 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 flex items-center justify-center space-x-2 disabled:opacity-50">
                <FileText size={16} /><span className="truncate">{uploadingPj ? 'Upload...' : fichierPj || 'Choisir un fichier'}</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Commentaire global</label>
            <input type="text" data-casse-libre value={commentaire} onChange={(e) => setCommentaire(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Observation générale..." />
          </div>

          {/* Récapitulatif du trajet */}
          <div className="bg-gray-50 border border-gray-200 rounded-lg px-4 py-2 text-sm text-gray-700 flex flex-wrap items-center gap-2">
            <span className="font-medium">Trajet :</span>
            <span>{formatChantier(chantierDepartAffiche)}</span>
            <ArrowRight size={14} className="text-gray-400" />
            <span>{formatChantier(chantierArriveeAffiche)}</span>
          </div>
        </div>

        <div className="bg-white rounded-lg shadow overflow-visible">
          <div className="flex items-center justify-between p-4 border-b">
            <h2 className="text-lg font-semibold text-gray-900">Lignes d'articles ({lignes.length})</h2>
            <button type="button" onClick={addLigne} className="btn btn-primary flex items-center space-x-2">
              <Plus size={18} /><span>Ajouter une ligne</span>
            </button>
          </div>

          <div className="overflow-x-auto min-h-[300px]">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase w-8">#</th>
                  <th className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase">Article (Taper pour chercher)</th>
                  <th className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase w-24">Unité</th>
                  <th className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase w-28">Quantité</th>
                  <th className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase w-32">Prix unit.</th>
                  {estConsommation && <th className="px-3 py-3 text-left text-xs font-medium text-gray-500 uppercase w-56">Tâches</th>}
                  <th className="px-3 py-3 text-right text-xs font-medium text-gray-500 uppercase w-20">Action</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {lignes.map((ligne, idx) => (
                  <tr key={ligne.id} className="hover:bg-gray-50 align-top">
                    <td className="px-3 py-2 text-sm text-gray-600">{idx + 1}</td>
                    <td className="px-3 py-2">
                      <SearchableSelectAPI
                        value={ligne.article_id}
                        onChange={(v) => handleArticleChange(ligne.id, v)}
                        searchFunction={searchArticles}
                        getSelectedLabel={getArticleLabel}
                        placeholder={placeholderArticle}
                        allowEmpty={false}
                        minChars={2}
                        disabled={articlesDesactives}
                      />

                      {ligne.article_id && ligne.verification && (
                        <div className="mt-1 text-xs text-blue-700 flex items-center"><Loader size={12} className="mr-1 animate-spin" />Vérification de la fiche de stock...</div>
                      )}

                      {/* ENTREE : la fiche existe-t-elle sur le chantier d'arrivée ? */}
                      {ligne.article_id && !ligne.verification && typeMouvement === 'ENTREE' && (
                        ligne.stock_info ? (
                          <div className="mt-1 text-xs text-green-700 bg-green-50 px-2 py-1 rounded border border-green-200 flex flex-wrap items-center gap-1">
                            <CheckCircle size={12} />
                            Fiche N°{String(ligne.stock_info.numero_fiche).padStart(5, '0')} sur {chantierArriveeAffiche?.code}
                            {' | '}Stock actuel : <strong>{ligne.stock_info.quantite_finale} {ligne.stock_info.unite}</strong>
                            {ligne.stock_info.reference_document && <>{' | '}Réf. doc : <strong>{ligne.stock_info.reference_document}</strong></>}
                            {ligne.stock_info.statut_validation !== 'Validé' && <span className="text-amber-700">{' | '}Fiche en brouillon</span>}
                          </div>
                        ) : ligne.fiche_manquante ? (
                          <div className="mt-1 text-xs text-red-700 bg-red-50 px-2 py-1 rounded border border-red-200 flex items-center">
                            <AlertCircle size={12} className="mr-1" />
                            Aucune fiche de stock sur {chantierArriveeAffiche?.code || "l'arrivée"} — créez-la avant ce mouvement.
                          </div>
                        ) : null
                      )}

                      {/* SORTIE / CONSOMMATION / RESERVATION : disponible sur le chantier de départ */}
                      {ligne.article_id && !ligne.verification && typeMouvement !== 'ENTREE' && (
                        ligne.stock_info ? (
                          <div className="mt-1 text-xs text-green-700 bg-green-50 px-2 py-1 rounded border border-green-200 flex flex-wrap items-center gap-1">
                            <Info size={12} />
                            Dispo sur {chantierStockAffiche?.code} : <strong>{disponibleLigne(ligne)} {ligne.stock_info.unite}</strong>
                            {' | '}CMUP : <strong>{formatPrice(ligne.stock_info.article?.cout || 0)}</strong>
                            {ligne.stock_info.reference_document && <>{' | '}Réf. doc : <strong>{ligne.stock_info.reference_document}</strong></>}
                          </div>
                        ) : ligne.fiche_manquante ? (
                          <div className="mt-1 text-xs text-red-700 bg-red-50 px-2 py-1 rounded border border-red-200 flex items-center">
                            <AlertCircle size={12} className="mr-1" />
                            Aucune fiche de stock pour cet article sur {chantierStockAffiche?.code || 'le départ'}.
                          </div>
                        ) : null
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <input type="text" value={ligne.unite} readOnly className="w-full px-2 py-1 border border-gray-200 rounded bg-gray-50 text-gray-700 text-sm" />
                    </td>
                    <td className="px-3 py-2">
                      <input type="number" step="0.01" min="0.01" value={ligne.quantite || ''} onChange={(e) => updateLigne(ligne.id, { quantite: parseFloat(e.target.value) || 0 })} className={`w-full px-2 py-1 border-2 rounded focus:outline-none ${typeMouvement === 'ENTREE' ? 'border-green-400' : typeMouvement === 'SORTIE' ? 'border-red-400' : typeMouvement === 'CONSOMMATION' ? 'border-purple-400' : 'border-orange-400'}`} />
                    </td>
                    <td className="px-3 py-2">
                      <input type="number" step="0.01" min="0.01" value={ligne.prix_unitaire || ''} onChange={(e) => updateLigne(ligne.id, { prix_unitaire: parseFloat(e.target.value) || 0 })} className="w-full px-2 py-1 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500" disabled={typeMouvement !== 'ENTREE'} />
                    </td>
                    {estConsommation && (
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          value={ligne.tache || ''}
                          onChange={(e) => updateLigne(ligne.id, { tache: e.target.value })}
                          maxLength={255}
                          placeholder="Ex : coulage dalle R+1"
                          className="w-full px-2 py-1 border border-purple-300 rounded focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                      </td>
                    )}
                    <td className="px-3 py-2 text-right">
                      <button type="button" onClick={() => removeLigne(ligne.id)} className="text-red-600 hover:text-red-900" title="Supprimer la ligne"><Trash2 size={18} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-gray-50 px-4 py-3 border-t flex justify-end">
            <div className="text-sm text-gray-700">
              <span className="font-medium">Total HT (Entrées) : </span>
              <span className="font-bold text-gray-900">{formatPrice(lignes.reduce((sum, l) => sum + (typeMouvement === 'ENTREE' ? l.quantite * l.prix_unitaire : 0), 0))}</span>
            </div>
          </div>
        </div>

        {accesRefuse && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-800 flex items-start">
            <Lock className="mr-2 mt-0.5 flex-shrink-0" size={16} />
            <span>
              Le chantier <strong>{chantierOperationAffiche?.emplacement ? `${chantierOperationAffiche.emplacement} — ` : ''}{chantierOperationAffiche?.code}</strong>
              {' '}({typeSortie ? 'départ' : 'arrivée'}) ne vous est pas assigné : vous pouvez consulter, mais pas enregistrer ce mouvement.
            </span>
          </div>
        )}

        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-sm text-yellow-800">
          ⚠️ Les {lignes.length} mouvement(s) seront {isEditing ? 'mis à jour' : 'créés'} en <strong>Brouillon</strong>.
        </div>

        <div className="flex justify-end space-x-3">
          <button type="button" onClick={() => navigate('/mouvements')} className="px-6 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">Annuler</button>
          <button
            type="submit"
            disabled={saving || !chantierOperationId || accesRefuse}
            title={accesRefuse ? `Le chantier ${chantierOperationAffiche?.code || ''} ne vous est pas assigné` : undefined}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-blue-600"
          >
            <Save size={18} /><span>{saving ? 'Enregistrement...' : (isEditing ? 'Mettre à jour la pièce' : `Enregistrer ${lignes.length} mouvement(s)`)}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export default MouvementGroupe;
