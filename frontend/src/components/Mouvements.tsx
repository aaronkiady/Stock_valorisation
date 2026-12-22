import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mouvement, Chantier, StatutValidation, User } from '../types';
import { mouvementsApi, chantiersApi, exportApi } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import MouvementDetails from './MouvementDetails';
import { Plus, Search, Trash2, Edit2, AlertCircle, CheckCircle, X, Eye } from 'lucide-react';

// ✅ Filtre « date de saisie » : date_saisie est en UTC côté serveur.
//    On envoie minuit (heure locale) du jour de début et minuit du lendemain du jour de fin, convertis en UTC.
const filtresSaisie = (debut: string, fin: string): { saisie_debut?: string; saisie_fin?: string } => {
  const r: { saisie_debut?: string; saisie_fin?: string } = {};
  if (debut) r.saisie_debut = new Date(`${debut}T00:00:00`).toISOString();
  if (fin) {
    const d = new Date(`${fin}T00:00:00`);
    d.setDate(d.getDate() + 1);
    r.saisie_fin = d.toISOString();
  }
  return r;
};

const Mouvements: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const currentUser = user as User | null;

  const canValidate =
    currentUser?.role === 'admin' ||
    currentUser?.role === 'RespStock' ||
    currentUser?.role === 'RespChantier';

  const canEditOrDelete =
    currentUser?.role === 'admin' || currentUser?.role === 'RespStock';

  const [mouvements, setMouvements] = useState<Mouvement[]>([]);
  const [chantiers, setChantiers] = useState<Chantier[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedMouvement, setSelectedMouvement] = useState<Mouvement | null>(null);
  const [editingMouvement, setEditingMouvement] = useState<Mouvement | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [filterChantier, setFilterChantier] = useState<number | ''>('');
  const [filterStatut, setFilterStatut] = useState<StatutValidation | ''>('');
  const [filterType, setFilterType] = useState('');
  const [dateDebut, setDateDebut] = useState('');
  const [dateFin, setDateFin] = useState('');
  const [saisieDebut, setSaisieDebut] = useState(''); // ✅ filtre date de saisie
  const [saisieFin, setSaisieFin] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const perPage = 10;

  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    numero_bs_br_cj: '',
    entree: '' as number | '',
    sortie: '' as number | '',
    prix_unitaire: '' as number | '',
    commentaire: '',
  });

  const fetchChantiers = useCallback(async () => {
    try {
      // tous=1 : tous les mouvements sont visibles, donc le filtre propose tous les chantiers
      const data = await chantiersApi.getAll({ per_page: 1000, tous: true });
      let arr: Chantier[] = [];
      if (Array.isArray(data)) arr = data;
      else if (data && typeof data === 'object') arr = (data as any).chantiers || [];
      setChantiers(arr);
    } catch (e) {
      console.error('Erreur chargement chantiers:', e);
    }
  }, []);

  const fetchMouvements = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: any = { page: currentPage, per_page: perPage };
      if (searchTerm) params.search = searchTerm;
      if (filterChantier) params.chantier_id = filterChantier;
      if (filterStatut) params.statut_validation = filterStatut;
      if (filterType) params.type_mouvement = filterType;
      if (dateDebut) params.date_debut = dateDebut;
      if (dateFin) params.date_fin = dateFin;
      Object.assign(params, filtresSaisie(saisieDebut, saisieFin));

      const data = await mouvementsApi.getAll(params);
      const list = Array.isArray(data) ? data : (data as any).mouvements || [];
      setMouvements(list);
      setTotalPages((data as any).pages || 1);
      setTotalItems((data as any).total || list.length);
    } catch (e: any) {
      setError(e?.message || 'Erreur de chargement');
    } finally {
      setLoading(false);
    }
  }, [currentPage, searchTerm, filterChantier, filterStatut, filterType, dateDebut, dateFin, saisieDebut, saisieFin]);

  useEffect(() => { fetchChantiers(); }, [fetchChantiers]);
  useEffect(() => { fetchMouvements(); }, [fetchMouvements]);

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMouvement) return;
    setError(null); setSuccess(null);
    try {
      const payload: any = {
        date: formData.date,
        numero_bs_br_cj: formData.numero_bs_br_cj,
        commentaire: formData.commentaire,
        entree: formData.entree !== '' ? Number(formData.entree) : undefined,
        sortie: formData.sortie !== '' ? Number(formData.sortie) : undefined,
        prix_unitaire: formData.prix_unitaire !== '' ? Number(formData.prix_unitaire) : undefined,
      };
      await mouvementsApi.update(editingMouvement.id, payload);
      setSuccess('Mouvement mis à jour');
      setShowEditModal(false);
      setEditingMouvement(null);
      fetchMouvements();
      setTimeout(() => setSuccess(null), 3000);
    } catch (e: any) {
      setError(e?.message || 'Erreur');
    }
  };

  // ✅ Validation en masse des mouvements en Brouillon correspondant aux filtres affichés
  const [validatingFiltre, setValidatingFiltre] = useState(false);
  const handleValidateFiltre = async () => {
    if (!canEditOrDelete) return;
    setError(null); setSuccess(null);

    if (filterStatut && filterStatut !== 'Brouillon') {
      setError(`Le filtre « Statut : ${filterStatut} » est appliqué : aucun mouvement en brouillon à valider.`);
      return;
    }

    const filtres: any = { statut_validation: 'Brouillon' };
    if (searchTerm) filtres.search = searchTerm;
    if (filterChantier) filtres.chantier_id = filterChantier;
    if (filterType) filtres.type_mouvement = filterType;
    if (dateDebut) filtres.date_debut = dateDebut;
    if (dateFin) filtres.date_fin = dateFin;
    Object.assign(filtres, filtresSaisie(saisieDebut, saisieFin));

    try {
      setValidatingFiltre(true);
      const apercu: any = await mouvementsApi.getAll({ ...filtres, page: 1, per_page: 1 });
      const nb = apercu?.total || 0;
      if (nb === 0) { setError('Aucun mouvement en brouillon dans le filtre actuel.'); return; }

      const ch = chantiers.find(c => c.id === filterChantier);
      const resume = [
        searchTerm && `recherche « ${searchTerm} »`,
        ch && `chantier ${ch.code}`,
        filterType && `type ${filterType}`,
        dateDebut && `depuis le ${new Date(dateDebut).toLocaleDateString('fr-FR')}`,
        dateFin && `jusqu'au ${new Date(dateFin).toLocaleDateString('fr-FR')}`,
        saisieDebut && `saisi depuis le ${new Date(saisieDebut).toLocaleDateString('fr-FR')}`,
        saisieFin && `saisi jusqu'au ${new Date(saisieFin).toLocaleDateString('fr-FR')}`,
      ].filter(Boolean).join(', ');

      if (!window.confirm(
        `Valider ${nb} mouvement(s) en brouillon${resume ? ` (${resume})` : ' (aucun filtre : TOUS les mouvements en brouillon)'} ?\n\n` +
        `Ils seront validés dans l'ordre chronologique ; ceux qui posent problème (ex. stock insuffisant) seront ignorés et signalés.\n` +
        `Cette action est irréversible.`
      )) return;

      const result = await mouvementsApi.validateFiltre(filtres);
      if (result.erreurs && result.erreurs.length > 0) {
        const details = result.erreurs.slice(0, 5)
          .map(e => `${e.piece ? `Pièce ${e.piece}` : `Mouvement #${e.id}`} : ${e.erreur}`).join(' | ');
        setError(`${result.erreurs.length} mouvement(s) non validé(s) : ${details}${result.erreurs.length > 5 ? ' …' : ''}`);
      }
      if (result.valides > 0) {
        setSuccess(result.message);
        setTimeout(() => setSuccess(null), 5000);
      }
      fetchMouvements();
    } catch (e: any) {
      setError(e?.message || 'Erreur lors de la validation en masse');
    } finally {
      setValidatingFiltre(false);
    }
  };

  const handleValidate = async (id: number) => {
    if (!window.confirm('Confirmer la validation de ce mouvement ?')) return;
    setError(null); setSuccess(null);
    try {
      await mouvementsApi.validate(id);
      setSuccess('Mouvement validé');
      fetchMouvements();
      setTimeout(() => setSuccess(null), 3000);
    } catch (e: any) {
      setError(e?.message || 'Erreur validation');
    }
  };

  const handleAnnuler = async (id: number) => {
    if (!window.confirm('Annuler ce mouvement ?')) return;
    setError(null);
    try {
      await mouvementsApi.annuler(id);
      setSuccess('Mouvement annulé');
      fetchMouvements();
      setTimeout(() => setSuccess(null), 3000);
    } catch (e: any) {
      setError(e?.message || 'Erreur');
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Supprimer ce mouvement ?')) return;
    setError(null);
    try {
      await mouvementsApi.delete(id);
      setSuccess('Mouvement supprimé');
      fetchMouvements();
      setTimeout(() => setSuccess(null), 3000);
    } catch (e: any) {
      setError(e?.message || 'Erreur');
    }
  };

  const handleExport = async () => {
    try {
      const params: any = {};
      if (searchTerm) params.search = searchTerm;
      // ✅ Mêmes filtres que la liste affichée
      if (filterChantier) params.chantier_id = filterChantier;
      if (filterStatut) params.statut_validation = filterStatut;
      if (dateDebut) params.date_debut = dateDebut;
      if (dateFin) params.date_fin = dateFin;
      if (filterType) params.type_mouvement = filterType;
      Object.assign(params, filtresSaisie(saisieDebut, saisieFin));
      await exportApi.mouvements(params);
      setSuccess('Export Excel généré');
      setTimeout(() => setSuccess(null), 3000);
    } catch (e: any) {
      setError(e?.message || 'Erreur export');
    }
  };

  const openEdit = (m: Mouvement) => {
    setEditingMouvement(m);
    setFormData({
      date: m.date?.split('T')[0] || '',
      numero_bs_br_cj: m.numero_bs_br_cj || '',
      entree: m.entree ?? '',
      sortie: m.sortie ?? '',
      prix_unitaire: m.prix_unitaire ?? '',
      commentaire: m.commentaire || '',
    });
    setShowEditModal(true);
  };

  const formatDate = (d?: string) => (d ? new Date(d).toLocaleDateString('fr-FR') : '-');
  // date_saisie est stockée en UTC sans fuseau : on l'interprète en UTC pour l'afficher à l'heure locale
  const formatDateSaisie = (d?: string | null) => {
    if (!d) return '-';
    const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(d) ? d : `${d}Z`;
    return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  const formatNumber = (n?: number | null) => n != null ? n.toLocaleString('fr-FR', { maximumFractionDigits: 2 }) : '0';

  const statutColor = (s: StatutValidation) => {
    if (s === 'Validé') return 'bg-green-100 text-green-800';
    if (s === 'Annulé') return 'bg-red-100 text-red-800';
    return 'bg-yellow-100 text-yellow-800';
  };

  const canValidateMouvement = (m: Mouvement) => {
    if (!currentUser) return false;
    if (currentUser.role === 'admin' || currentUser.role === 'RespStock') return true;
    if (currentUser.role === 'RespChantier') {
      return m.chantier_id != null && (currentUser.chantiers || []).includes(m.chantier_id);
    }
    return false;
  };

  // Formate l'affichage d'un chantier : Client - Code - Nom
  const formatChantier = (c?: Chantier | null) => {
    if (!c) return '-';
    return `${c.emplacement ? c.emplacement + ' - ' : ''}${c.client ? c.client + ' - ' : ''}${c.code} - ${c.nom}`;
  };

  // ✅ Affichage dans le tableau : LOCALISATION - CLIENT - CODE - INTITULÉ (parties vides omises)
  const renderChantierCell = (c?: Chantier | null) => {
    if (!c) return <span className="text-gray-400">-</span>;
    const reste = [c.client, c.code, c.nom].filter(Boolean).join(' - ');
    return (
      <span className="text-gray-800">
        {c.emplacement && <strong className="text-gray-900">{c.emplacement}</strong>}
        {c.emplacement && reste ? ' - ' : ''}
        {reste}
      </span>
    );
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Gestion des Mouvements</h1>
          <p className="text-gray-600 mt-1">Suivi des entrées / sorties / réservations</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => navigate('/dashboard')} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">Retour</button>
          {canEditOrDelete && (
            <button
              onClick={handleValidateFiltre}
              disabled={validatingFiltre}
              title="Valider tous les mouvements en brouillon correspondant aux filtres affichés"
              className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 flex items-center space-x-2 disabled:opacity-50"
            >
              <CheckCircle size={18} /><span>{validatingFiltre ? 'Validation...' : 'Valider filtre'}</span>
            </button>
          )}
          <button onClick={handleExport} className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700">Exporter Excel</button>
          {currentUser && (
            <button onClick={() => navigate('/mouvements/nouveau')} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center space-x-2">
              <Plus size={18} /><span>Nouveau mouvement</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className="mb-4 bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg flex items-start"><AlertCircle className="mr-2 mt-0.5 flex-shrink-0" size={20} /><span>{error}</span></div>}
      {success && <div className="mb-4 bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg">✓ {success}</div>}

      {/* Filtres alignés (Grille 12 colonnes) */}
            {/* Filtres repensés (2 lignes) */}
      <form 
        onSubmit={(e) => { e.preventDefault(); fetchMouvements(); }} 
        className="bg-white rounded-lg shadow p-5 mb-6 space-y-4"
      >
        {/* Ligne 1 : Recherche, Chantier, Type, Statut */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="relative">
            <label className="block text-sm font-medium text-gray-700 mb-1">Recherche</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={20} />
              <input
                type="text" 
                placeholder="N° pièce, réf. document, article, chantier, localisation..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Chantier</label>
            <select 
              value={filterChantier} 
              onChange={(e) => setFilterChantier(e.target.value ? Number(e.target.value) : '')} 
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Tous les chantiers</option>
              {chantiers.map((c) => <option key={c.id} value={c.id}>{formatChantier(c)}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Type</label>
            <select 
              value={filterType} 
              onChange={(e) => setFilterType(e.target.value)} 
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Tous les types</option>
              <option value="ENTREE">Entrée</option>
              <option value="SORTIE">Sortie</option>
              <option value="RESERVATION">Réservation</option>
              <option value="CONSOMMATION">Consommation</option>
              <optgroup label="Nouveau stock">
                <option value="INVENTAIRE">Inventaire</option>
                <option value="AJUSTEMENT">Ajustement</option>
              </optgroup>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Statut</label>
            <select 
              value={filterStatut} 
              onChange={(e) => setFilterStatut(e.target.value as StatutValidation | '')} 
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Tous les statuts</option>
              <option value="Brouillon">Brouillon</option>
              <option value="Validé">Validé</option>
              <option value="Annulé">Annulé</option>
            </select>
          </div>
        </div>

        {/* Ligne 2 : Dates du mouvement et dates de saisie */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date mouvement (début)</label>
            <input 
              type="date" 
              value={dateDebut} 
              onChange={(e) => setDateDebut(e.target.value)} 
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" 
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date mouvement (fin)</label>
            <input 
              type="date" 
              value={dateFin} 
              onChange={(e) => setDateFin(e.target.value)} 
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" 
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date de saisie (début)</label>
            <input 
              type="date" 
              value={saisieDebut} 
              onChange={(e) => setSaisieDebut(e.target.value)} 
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" 
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date de saisie (fin)</label>
            <input 
              type="date" 
              value={saisieFin} 
              onChange={(e) => setSaisieFin(e.target.value)} 
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" 
            />
          </div>
        </div>

        {/* Ligne 3 : Boutons */}
        <div className="flex flex-wrap items-end">
          <div className="w-full flex justify-end space-x-3">
            <button 
              type="button" 
              onClick={() => {
                setSearchTerm('');
                setFilterChantier('');
                setFilterType('');
                setFilterStatut('');
                setDateDebut('');
                setDateFin('');
                setSaisieDebut('');
                setSaisieFin('');
                setCurrentPage(1);
              }} 
              className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 font-medium transition-colors"
            >
              Réinitialiser
            </button>
            <button 
              type="submit" 
              className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center space-x-2 transition-colors font-medium"
            >
              <Search size={18} />
              <span>Rechercher</span>
            </button>
          </div>
        </div>
      </form>

      {/* Tableau */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        {/* Hauteur limitée + en-tête collant : la barre de défilement horizontale reste visible à l'écran */}
        <div className="overflow-auto max-h-[65vh]">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date de saisie</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Date du mouvement</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Réf. de la pièce justificative du mvt</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Réf. de l'inv./ajust.</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Chantier départ</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Chantier arrivée</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Article</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Type</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Entrée</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Sortie</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Prix Unit.</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Statut</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Utilisateur</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Commentaire</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {loading && <tr><td colSpan={15} className="px-4 py-6 text-center text-gray-500">Chargement...</td></tr>}
              {!loading && mouvements.length === 0 && <tr><td colSpan={15} className="px-4 py-6 text-center text-gray-500">Aucun mouvement</td></tr>}
              {!loading && mouvements.map((m) => (
                <tr key={m.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-700">{formatDateSaisie(m.date_saisie || m.created_at)}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900">{formatDate(m.date)}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-700">{m.numero_bs_br_cj || '-'}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-700">{m.numero_bs_br_cj ? '-' : (m.reference_document || '-')}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm">{renderChantierCell(m.chantier_depart)}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm">{renderChantierCell(m.chantier_arrivee)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900">
                    <div>
                      <p className="font-medium">{m.article?.nom || '-'}</p>
                      <p className="text-gray-500 text-xs">{m.article?.reference_interne || ''}</p>
                    </div>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {/* ✅ Entrée issue d'un « Nouveau stock » : on affiche seulement INVENTAIRE / AJUSTEMENT */}
                    {m.type_stock ? (
                      <span
                        title="Entrée générée par un « Nouveau stock »"
                        className={`px-2 py-1 rounded text-xs font-semibold ${m.type_stock === 'Ajustement' ? 'bg-amber-100 text-amber-800' : 'bg-teal-100 text-teal-800'}`}
                      >
                        {m.type_stock.toUpperCase()}
                      </span>
                    ) : (
                      <span className={`px-2 py-1 rounded text-xs font-semibold ${m.type_mouvement === 'ENTREE' ? 'bg-blue-100 text-blue-800' : m.type_mouvement === 'SORTIE' ? 'bg-orange-100 text-orange-800' : m.type_mouvement === 'CONSOMMATION' ? 'bg-pink-100 text-pink-800' : 'bg-purple-100 text-purple-800'}`}>
                        {m.type_mouvement}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-right text-gray-900">{formatNumber(m.entree)}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-right text-gray-900">{formatNumber(m.sortie)}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-right text-gray-900">{formatNumber(m.prix_unitaire)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`px-2 py-1 rounded text-xs font-semibold ${statutColor(m.statut_validation)}`}>{m.statut_validation}</span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-700">{m.utilisateur || '-'}</td>
                  {/* ✅ Commentaire (+ tâche pour une consommation) */}
                  <td className="px-4 py-3 text-sm text-gray-700 max-w-xs">
                    {m.tache && (
                      <span className="inline-block mb-1 px-2 py-0.5 rounded bg-pink-50 text-pink-800 text-xs font-medium" title="Tâche">
                        Tâche : {m.tache}
                      </span>
                    )}
                    {m.commentaire
                      ? <p className="truncate" title={m.commentaire} data-casse-libre>{m.commentaire}</p>
                      : !m.tache && <span className="text-gray-400">-</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-right text-sm">
                    <div className="flex gap-1 justify-end">
                      <button onClick={() => { setSelectedMouvement(m); setShowDetailsModal(true); }} className="text-gray-600 hover:text-gray-900" title="Voir">
                        <Eye size={18} />
                      </button>
                      {canValidate && canValidateMouvement(m) && m.statut_validation === 'Brouillon' && (
                        <button onClick={() => handleValidate(m.id)} className="text-green-600 hover:text-green-900" title="Valider">
                          <CheckCircle size={18} />
                        </button>
                      )}
                      {canEditOrDelete && m.statut_validation === 'Brouillon' && (
                        <>
                          <button onClick={() => openEdit(m)} className="text-blue-600 hover:text-blue-900" title="Éditer">
                            <Edit2 size={18} />
                          </button>
                          <button onClick={() => handleAnnuler(m.id)} className="text-yellow-600 hover:text-yellow-900" title="Annuler">
                            <X size={18} />
                          </button>
                          <button onClick={() => handleDelete(m.id)} className="text-red-600 hover:text-red-900" title="Supprimer">
                            <Trash2 size={18} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="bg-gray-50 px-4 py-3 flex items-center justify-between border-t border-gray-200">
            <div className="text-sm text-gray-700">Page {currentPage} sur {totalPages} ({totalItems} mouvements)</div>
            <div className="flex space-x-2">
              <button onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1} className="px-3 py-1 border border-gray-300 rounded-md disabled:opacity-50 hover:bg-gray-100">Précédent</button>
              <button onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="px-3 py-1 border border-gray-300 rounded-md disabled:opacity-50 hover:bg-gray-100">Suivant</button>
            </div>
          </div>
        )}
      </div>

      {/* Modal édition (similaire à précédemment) */}
      {showEditModal && editingMouvement && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full">
            <div className="flex items-center justify-between p-6 border-b">
              <h2 className="text-xl font-bold">Éditer le mouvement</h2>
              <button onClick={() => setShowEditModal(false)} className="text-gray-400 hover:text-gray-600"><span className="text-2xl">&times;</span></button>
            </div>
            <form onSubmit={handleEditSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
                <input type="date" required value={formData.date} onChange={(e) => setFormData({ ...formData, date: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">N° BS/BR/CJ</label>
                <input type="text" value={formData.numero_bs_br_cj} onChange={(e) => setFormData({ ...formData, numero_bs_br_cj: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Entrée</label>
                  <input type="number" step="0.01" value={formData.entree} onChange={(e) => setFormData({ ...formData, entree: e.target.value ? Number(e.target.value) : '', sortie: '' })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Sortie</label>
                  <input type="number" step="0.01" value={formData.sortie} onChange={(e) => setFormData({ ...formData, sortie: e.target.value ? Number(e.target.value) : '', entree: '' })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Prix unitaire</label>
                <input type="number" step="0.01" value={formData.prix_unitaire} onChange={(e) => setFormData({ ...formData, prix_unitaire: e.target.value ? Number(e.target.value) : '' })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Commentaire</label>
                <textarea data-casse-libre value={formData.commentaire} onChange={(e) => setFormData({ ...formData, commentaire: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
              </div>
              <div className="flex justify-end space-x-3 pt-4 border-t">
                <button type="button" onClick={() => setShowEditModal(false)} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">Annuler</button>
                <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">Enregistrer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal détails */}
      {showDetailsModal && selectedMouvement && (
        <MouvementDetails mouvement={selectedMouvement} onClose={() => setShowDetailsModal(false)} />
      )}
    </div>
  );
};

export default Mouvements;