import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Stock, Article, Chantier, StockFormData } from '../types';
import { stocksApi, articlesApi, chantiersApi, exportApi, importApi, uploadApi } from '../services/api';
import { Plus, Search, Trash2, Edit2, AlertCircle, Package, Download, Upload, DollarSign, CheckCircle, FileText, Calendar, X, FilePlus, Hash, ClipboardList, Lock } from 'lucide-react';
import SearchableSelectAPI from './SearchableSelectAPI';
import SearchableSelect from './SearchableSelect';
import useDebounce from '../hooks/useDebounce';
import { useAuth } from '../contexts/AuthContext';

// ✅ Choix du type de fiche : Inventaire / Ajustement
// ✅ Nouveau stock sur une fiche existante : valeur pré-remplie de la quantité initiale
//    - Ajustement : quantité initiale de la fiche (celle du tableau)
//    - Inventaire : quantité actuelle (comportement d'origine)
const qteInitialeExistante = (existing: Stock, type?: string | null): number =>
  type === 'Ajustement' ? (existing.quantite_initiale ?? 0) : (existing.quantite_finale ?? 0);

const ChoixTypeStock: React.FC<{ value: 'Inventaire' | 'Ajustement'; onChange: (v: 'Inventaire' | 'Ajustement') => void }> = ({ value, onChange }) => (
  <div>
    <label className="block text-sm font-medium text-gray-700 mb-1">Type de fiche <span className="text-red-500">*</span></label>
    <div className="grid grid-cols-2 gap-2">
      {(['Inventaire', 'Ajustement'] as const).map(t => (
        <button
          key={t}
          type="button"
          onClick={() => onChange(t)}
          className={`px-3 py-2 rounded-lg border-2 text-sm font-medium transition-colors ${
            value === t
              ? (t === 'Ajustement' ? 'border-orange-500 bg-orange-50 text-orange-800' : 'border-blue-600 bg-blue-50 text-blue-800')
              : 'border-gray-200 text-gray-600 hover:border-gray-300'
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  </div>
);

const StockComponent: React.FC = () => {
  const { user } = useAuth();
  const canValidate = user?.role === 'admin' || user?.role === 'RespStock';

  const [stocks, setStocks] = useState<Stock[]>([]);
  const [chantiers, setChantiers] = useState<Chantier[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showQuickModal, setShowQuickModal] = useState(false);
  const [showInventaireModal, setShowInventaireModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [inventaireStock, setInventaireStock] = useState<Stock | null>(null);
  const [existingStock, setExistingStock] = useState<Stock | null>(null);
  const [checkingStock, setCheckingStock] = useState(false);

  const [localFilters, setLocalFilters] = useState({
    search: '', chantier_id: '' as number | '', statut_validation: '', date_debut: '', date_fin: ''
  });

  const [appliedFilters, setAppliedFilters] = useState({
    search: '', chantier_id: '' as number | '', statut_validation: '', date_debut: '', date_fin: ''
  });

  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const perPage = 10;
  
  const [formData, setFormData] = useState({
    reference_odoo: '',
    chantier_id: undefined as number | undefined,
    article_id: undefined as number | undefined,
    unite: '',
    quantite_initiale: 0,
    quantite_inventoriee: 0, // ✅ NOUVEAU
    prix_unitaire: 0,
    date_inventaire: new Date().toISOString().split('T')[0],
    reference_document: '',
    fichier_pj: '' as string | undefined,
    type_stock: 'Inventaire' as 'Inventaire' | 'Ajustement', // ✅ Type de fiche
  });
  // ✅ Fiche existante : quantité initiale verrouillée en Inventaire, modifiable en Ajustement
  const qteInitialeVerrouillee = !!existingStock && formData.type_stock !== 'Ajustement';

  const [quickFormData, setQuickFormData] = useState({
    chantier_id: undefined as number | undefined,
    article_id: undefined as number | undefined,
  });

  const [inventaireFormData, setInventaireFormData] = useState({
    quantite_comptee: 0,
    prix_unitaire: 0,
    date_inventaire: new Date().toISOString().split('T')[0],
    commentaire: 'Inventaire physique',
  });
  
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const [uploadingPj, setUploadingPj] = useState(false);
  const [validatingId, setValidatingId] = useState<number | null>(null);
  const [validatingBatch, setValidatingBatch] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pjInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { loadStocks(); }, [currentPage, appliedFilters]);
  useEffect(() => { loadChantiers(); }, []);

  useEffect(() => {
    const checkExisting = async () => {
      if (formData.chantier_id && formData.article_id && !editingId) {
        try {
          setCheckingStock(true); setError(null);
          const existing = await stocksApi.find(formData.chantier_id, formData.article_id);
          setExistingStock(existing);
          setFormData(prev => ({ 
            ...prev, 
            // ✅ Ajustement : quantité initiale de la fiche ; Inventaire : quantité actuelle (inchangé)
            quantite_initiale: qteInitialeExistante(existing, prev.type_stock), 
            quantite_inventoriee: existing.quantite_inventoriee || 0, // On récupère l'existant
            unite: existing.unite || prev.unite 
          }));
        } catch (err) {
          setExistingStock(null); 
        } finally {
          setCheckingStock(false);
        }
      } else { setExistingStock(null); }
    };
    checkExisting();
  }, [formData.chantier_id, formData.article_id, editingId]);

  const loadStocks = async () => {
    try {
      setLoading(true);
      const data = await stocksApi.getAll({
        search: appliedFilters.search || undefined,
        chantier_id: appliedFilters.chantier_id || undefined,
        statut_validation: appliedFilters.statut_validation || undefined,
        date_debut: appliedFilters.date_debut || undefined,
        date_fin: appliedFilters.date_fin || undefined,
        page: currentPage,
        per_page: perPage
      });
      setStocks(data.stocks || []);
      setTotalPages(data.pages || 1);
      setTotal(data.total || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement');
    } finally {
      setLoading(false);
    }
  };

  const loadChantiers = async () => {
    try {
      const data = await chantiersApi.getAll({ per_page: 1000 });
      let chantiersArray: Chantier[] = [];
      if (Array.isArray(data)) chantiersArray = data;
      else if (data && typeof data === 'object') chantiersArray = data.chantiers || [];
      setChantiers(chantiersArray);
    } catch (err) {
      console.error('❌ Erreur chargement chantiers:', err);
    }
  };

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setCurrentPage(1);
    setAppliedFilters(localFilters);
  };

  const handleResetFilters = () => {
    const emptyFilters = { search: '', chantier_id: '' as number | '', statut_validation: '', date_debut: '', date_fin: '' };
    setLocalFilters(emptyFilters);
    setAppliedFilters(emptyFilters);
    setCurrentPage(1);
  };

  const searchArticles = useCallback(async (searchTerm: string) => {
    try {
      const data = await articlesApi.getAll({ search: searchTerm, per_page: 50 });
      const articles = data.articles || data.items || [];
      return articles.map(article => ({
        value: article.id,
        label: article.nom, 
        sublabel: `${article.reference_interne} - CMUP: ${article.cout} MGA`
      }));
    } catch (err) {
      return [];
    }
  }, []);

  const getArticleLabel = useCallback(async (articleId: number) => {
    try {
      const article = await articlesApi.getById(articleId);
      return `${article.nom} (${article.reference_interne})`;
    } catch (err) {
      return `Article inconnu (ID: ${articleId})`;
    }
  }, []);

  const formatChantier = (c?: Chantier) => {
    if (!c) return '-';
    return `${c.client ? c.client + ' - ' : ''}${c.code} - ${c.nom}`;
  };

  const chantierOptions = chantiers
    .filter(c => c.statut === 'Actif')
    .map(chantier => ({
      value: chantier.id,
      label: formatChantier(chantier),
      sublabel: ''
    }));

  const handlePjUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      setUploadingPj(true); setError(null);
      const result = await uploadApi.uploadFile(file);
      setFormData(prev => ({ ...prev, fichier_pj: result.filename }));
      setSuccess(`Fichier "${file.name}" uploadé`);
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur upload');
    } finally {
      setUploadingPj(false);
    }
  };

  const handleDownloadPj = async (filename: string) => {
    try { await uploadApi.downloadPj(filename); } catch (err) { setError('Impossible de télécharger le fichier'); }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setSuccess(null);

    if (!formData.chantier_id) { setError('Veuillez sélectionner un chantier'); return; }
    if (!formData.article_id) { setError('Veuillez sélectionner un article'); return; }

    try {
      const dataToSubmit = {
        reference_odoo: formData.reference_odoo,
        chantier_id: formData.chantier_id!,
        article_id: formData.article_id!,
        unite: formData.unite,
        quantite_initiale: formData.quantite_initiale ?? 0, // 0 autorisé
        quantite_inventoriee: formData.quantite_inventoriee, // ✅ NOUVEAU
        prix_unitaire: formData.prix_unitaire,
        date_inventaire: formData.date_inventaire || undefined,
        reference_document: formData.reference_document || undefined,
        fichier_pj: formData.fichier_pj || undefined,
        type_stock: formData.type_stock,
      };

      if (editingId) {
        await stocksApi.update(editingId, dataToSubmit);
        setSuccess('Stock mis à jour avec succès');
      } else {
        await stocksApi.create(dataToSubmit as any);
        setSuccess(existingStock ? 'Stock écrasé avec succès (historique conservé)' : 'Stock créé avec succès (en attente de validation)');
      }
      
      loadStocks(); resetForm(); setShowModal(false); setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'enregistrement');
    }
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setSuccess(null);
    if (!quickFormData.chantier_id) { setError('Veuillez sélectionner un chantier'); return; }
    if (!quickFormData.article_id) { setError('Veuillez sélectionner un article'); return; }

    try {
      await stocksApi.create({ chantier_id: quickFormData.chantier_id, article_id: quickFormData.article_id, quick_create: true } as any);
      setSuccess('Fiche de stock créée avec succès !');
      loadStocks(); setQuickFormData({ chantier_id: undefined, article_id: undefined }); setShowQuickModal(false); setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'enregistrement');
    }
  };

  const handleInventaireSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!inventaireStock) return;
    setError(null); setSuccess(null);

    try {
      const response = await stocksApi.inventaire(inventaireStock.id, {
        quantite_comptee: inventaireFormData.quantite_comptee,
        prix_unitaire: inventaireFormData.prix_unitaire,
        date_inventaire: inventaireFormData.date_inventaire,
        commentaire: inventaireFormData.commentaire,
      });
      setSuccess(response.message || 'Inventaire enregistré avec succès');
      loadStocks(); setShowInventaireModal(false); setInventaireStock(null); setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'inventaire');
    }
  };

  const handleValidate = async (id: number) => {
    if (!window.confirm('Confirmer la validation de ce stock ?')) return;
    try {
      setValidatingId(id); setError(null);
      await stocksApi.validate(id);
      setSuccess('Stock validé avec succès !'); loadStocks(); setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur validation');
    } finally { setValidatingId(null); }
  };

  // ✅ Validation en masse des fiches en Brouillon correspondant aux filtres appliqués
  const handleValidateFiltre = async () => {
    if (!canValidate) return;
    setError(null); setSuccess(null);

    if (appliedFilters.statut_validation === 'Validé') {
      setError('Le filtre « Statut : Validé » est appliqué : aucun stock en brouillon à valider.');
      return;
    }

    const filtresModifies = JSON.stringify(localFilters) !== JSON.stringify(appliedFilters);
    if (filtresModifies) {
      setError('Vous avez modifié les filtres sans cliquer sur « Rechercher ». Appliquez-les d\'abord pour valider exactement ce que vous voyez.');
      return;
    }

    const filtres = {
      search: appliedFilters.search || undefined,
      chantier_id: appliedFilters.chantier_id || undefined,
      statut_validation: 'Brouillon',
      date_debut: appliedFilters.date_debut || undefined,
      date_fin: appliedFilters.date_fin || undefined,
    };

    try {
      setValidatingBatch(true);
      // Compter d'abord les fiches concernées pour la confirmation
      const apercu = await stocksApi.getAll({ ...filtres, page: 1, per_page: 1 });
      const nb = apercu.total || 0;
      if (nb === 0) {
        setError('Aucun stock en brouillon dans le filtre actuel.');
        return;
      }

      const resumeFiltres = [
        appliedFilters.search && `recherche « ${appliedFilters.search} »`,
        appliedFilters.chantier_id && `chantier ${formatChantier(chantiers.find(c => c.id === appliedFilters.chantier_id))}`,
        appliedFilters.date_debut && `depuis le ${formatDate(appliedFilters.date_debut)}`,
        appliedFilters.date_fin && `jusqu'au ${formatDate(appliedFilters.date_fin)}`,
      ].filter(Boolean).join(', ');

      if (!window.confirm(
        `Valider ${nb} stock(s) en brouillon${resumeFiltres ? ` (${resumeFiltres})` : ' (aucun filtre : TOUS les stocks en brouillon)'} ?\n\nCette action est irréversible.`
      )) return;

      const result = await stocksApi.validateBatch(filtres);
      setSuccess(result.message || `${result.valides} stock(s) validé(s)`);
      loadStocks();
      setTimeout(() => setSuccess(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la validation en masse');
    } finally {
      setValidatingBatch(false);
    }
  };

  const handleEdit = (stock: Stock) => {
    if (stock.statut_validation === 'Validé') {
      setError('Impossible de modifier un stock validé. Utilisez "Inventaire" pour ajuster les quantités.');
      return;
    }
    setEditingId(stock.id);
    setFormData({
      reference_odoo: stock.reference_odoo || '',
      chantier_id: stock.chantier_id,
      article_id: stock.article_id,
      unite: stock.unite || '',
      quantite_initiale: stock.quantite_initiale,
      quantite_inventoriee: stock.quantite_inventoriee || 0, // ✅ NOUVEAU
      prix_unitaire: stock.prix_unitaire || 0,
      date_inventaire: stock.date_inventaire || new Date().toISOString().split('T')[0],
      reference_document: stock.reference_document || '',
      fichier_pj: stock.fichier_pj || undefined,
      type_stock: stock.type_stock === 'Ajustement' ? 'Ajustement' : 'Inventaire',
    });
    setShowModal(true);
  };

  const handleOpenInventaire = (stock: Stock) => {
    setInventaireStock(stock);
    setInventaireFormData({
      quantite_comptee: stock.quantite_finale,
      prix_unitaire: stock.prix_unitaire || 0,
      date_inventaire: new Date().toISOString().split('T')[0],
      commentaire: `Inventaire physique - Fiche N°${stock.numero_fiche}`,
    });
    setShowInventaireModal(true);
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Êtes-vous sûr de vouloir supprimer ce stock ?')) return;
    try {
      await stocksApi.delete(id);
      setSuccess('Stock supprimé avec succès'); loadStocks(); setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la suppression');
    }
  };

  const handleExport = async () => {
    try {
      setExporting(true); setError(null);
      // ✅ Export basé sur les filtres appliqués (bouton « Rechercher »)
      await exportApi.stocks({
        search: appliedFilters.search || undefined,
        chantier_id: appliedFilters.chantier_id || undefined,
        statut_validation: appliedFilters.statut_validation || undefined,
        date_debut: appliedFilters.date_debut || undefined,
        date_fin: appliedFilters.date_fin || undefined,
      });
      setSuccess('Export Excel généré avec succès'); setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'export');
    } finally { setExporting(false); }
  };

  const handleImportClick = () => { setError(null); setImportSummary(null); fileInputRef.current?.click(); };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;

    try {
      setImporting(true); setError(null); setImportSummary(null);
      const report = await importApi.importStocks(file);
      let message = `Import terminé : ${report.importes} importé(s), ${report.ignores} ignoré(s) sur ${report.total} ligne(s).`;
      if (report.erreurs.length > 0) {
        const details = report.erreurs.slice(0, 10).map(e => `Ligne ${e.ligne}: ${e.erreur}`).join(' | ');
        message += ` Erreurs: ${details}${report.erreurs.length > 10 ? ' …' : ''}`;
      }
      setImportSummary(message); loadStocks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l\'import');
    } finally { setImporting(false); }
  };

  const resetForm = () => {
    setFormData({ reference_odoo: '', chantier_id: undefined, article_id: undefined, unite: '', quantite_initiale: 0, quantite_inventoriee: 0, prix_unitaire: 0, date_inventaire: new Date().toISOString().split('T')[0], reference_document: '', fichier_pj: undefined, type_stock: 'Inventaire' });
    setEditingId(null); setExistingStock(null); setError(null);
  };

  const stats = {
    total: total,
    brouillon: stocks.filter(s => s.statut_validation === 'Brouillon').length,
    valide: stocks.filter(s => s.statut_validation === 'Validé').length,
  };

  const formatPrice = (price: number): string => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'MGA', minimumFractionDigits: 2 }).format(price);
  const formatDate = (dateStr?: string) => { if (!dateStr) return '-'; try { return new Date(dateStr).toLocaleDateString('fr-FR'); } catch { return dateStr; } };
  const formatFicheNumber = (n: number) => `N°${String(n).padStart(5, '0')}`;

  if (loading && stocks.length === 0) {
    return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div></div>;
  }

  return (
    <div className="space-y-6 p-6">
      {/* En-tête */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Gestion des Stocks</h1>
          <p className="text-gray-600 mt-1">Gérer les stocks par chantier et article</p>
        </div>
        <div className="flex items-center space-x-3">
          <input ref={fileInputRef} type="file" accept=".csv,text/csv" onChange={handleImportFile} className="hidden" />
          <button onClick={() => { setQuickFormData({ chantier_id: undefined, article_id: undefined }); setShowQuickModal(true); }} className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 flex items-center space-x-2">
            <FilePlus size={20} /><span>Créer Fiche</span>
          </button>
          <button onClick={handleImportClick} disabled={importing} className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center space-x-2">
            <Upload size={20} /><span>{importing ? 'Import...' : 'Importer CSV'}</span>
          </button>
          <button onClick={handleExport} disabled={exporting} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 flex items-center space-x-2">
            <Download size={20} /><span>{exporting ? 'Export...' : 'Excel'}</span>
          </button>
          <button onClick={() => { resetForm(); setShowModal(true); }} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center space-x-2">
            <Plus size={20} /><span>Nouveau Stock</span>
          </button>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg flex items-start"><AlertCircle className="mr-2 mt-0.5 flex-shrink-0" size={20} /><span>{error}</span></div>}
      {success && <div className="bg-green-50 border border-green-200 text-green-800 px-4 py-3 rounded-lg">✓ {success}</div>}
      {importSummary && <div className="bg-blue-50 border border-blue-200 text-blue-800 px-4 py-3 rounded-lg text-sm">{importSummary}</div>}

      {/* Filtres Stock */}
      <form onSubmit={handleApplyFilters} className="bg-white rounded-lg shadow p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-4 items-end">
          <div className="md:col-span-2 relative">
            <label className="block text-sm font-medium text-gray-700 mb-1">Recherche</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={20} />
              <input type="text" placeholder="N° fiche, réf. document, réf. Odoo, article, chantier, emplacement..." value={localFilters.search} onChange={(e) => setLocalFilters({ ...localFilters, search: e.target.value })} className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Chantier</label>
            <select value={localFilters.chantier_id} onChange={(e) => setLocalFilters({ ...localFilters, chantier_id: e.target.value ? Number(e.target.value) : '' })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500">
              <option value="">Tous</option>
              {chantiers.map(c => <option key={c.id} value={c.id}>{formatChantier(c)}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Statut</label>
            <select value={localFilters.statut_validation} onChange={(e) => setLocalFilters({ ...localFilters, statut_validation: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500">
              <option value="">Tous</option>
              <option value="Brouillon">Brouillon</option>
              <option value="Validé">Validé</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date début</label>
            <input type="date" value={localFilters.date_debut} onChange={(e) => setLocalFilters({ ...localFilters, date_debut: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Date fin</label>
            <input type="date" value={localFilters.date_fin} onChange={(e) => setLocalFilters({ ...localFilters, date_fin: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div className="md:col-span-6 flex justify-end space-x-3 pt-2">
            {canValidate && (
              <button
                type="button"
                onClick={handleValidateFiltre}
                disabled={validatingBatch}
                title="Valider toutes les fiches en brouillon correspondant aux filtres appliqués"
                className="mr-auto px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 flex items-center space-x-2 disabled:opacity-50"
              >
                <CheckCircle size={18} /><span>{validatingBatch ? 'Validation...' : 'Valider filtre'}</span>
              </button>
            )}
            <button type="button" onClick={handleResetFilters} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 text-gray-700 font-medium">Réinitialiser</button>
            <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center space-x-2"><Search size={18} /><span>Rechercher</span></button>
          </div>
        </div>
      </form>

      {/* Liste des stocks */}
      <div className="bg-white rounded-lg shadow overflow-hidden">
        {/* Hauteur limitée + en-tête collant : la barre de défilement horizontale reste visible à l'écran */}
        <div className="overflow-auto max-h-[65vh]">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50 sticky top-0 z-10 shadow-sm">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">N° Fiche</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Type</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Réf. Doc</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Emplacement</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Chantier</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Article</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Qté Init.</th>
                {/* ✅ NOUVELLES COLONNES */}
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Qté Inv.</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Écart</th>
                
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Prix Total</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">État</th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Statut</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Qté Actu.</th>
                <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {stocks.length === 0 ? (
                <tr><td colSpan={15} className="px-6 py-12 text-center"><Package className="mx-auto h-12 w-12 text-gray-400" /><p className="mt-2 text-sm text-gray-500">Aucun stock enregistré</p></td></tr>
              ) : (
                stocks.map((stock) => (
                  <tr key={stock.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">FICHE {formatFicheNumber(stock.numero_fiche)}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {stock.type_stock ? (
                        <span className={`px-2 py-1 text-xs font-semibold rounded-full ${stock.type_stock === 'Ajustement' ? 'bg-orange-100 text-orange-800' : 'bg-blue-100 text-blue-800'}`}>
                          {stock.type_stock}
                        </span>
                      ) : <span className="text-gray-400 text-sm">-</span>}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{formatDate(stock.date_inventaire)}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-700">{stock.reference_document || '-'}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-gray-900">{stock.chantier?.emplacement || '-'}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">{formatChantier(stock.chantier)}</td>
                    <td className="px-6 py-4 text-sm text-gray-900"><div><p className="font-medium">{stock.article?.nom}</p><p className="text-gray-500">{stock.article?.reference_interne}</p></div></td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-right text-gray-600">{stock.quantite_initiale}</td>
                    
                    {/* ✅ NOUVELLES DONNÉES */}
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-semibold text-blue-600">
                      {stock.quantite_inventoriee || 0}
                    </td>
                    <td className={`px-6 py-4 whitespace-nowrap text-sm text-right font-bold ${stock.ecart && stock.ecart !== 0 ? 'text-red-600' : 'text-green-600'}`}>
                      {stock.ecart || 0}
                    </td>

                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{formatPrice(stock.prix_total || 0)}</td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-2 py-1 text-xs font-semibold rounded-full ${stock.statut === 'Stock Normal' ? 'bg-green-100 text-green-800' : stock.statut === 'Approvisionnement nécessaire' ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800'}`}>{stock.statut}</span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`px-2 py-1 text-xs font-semibold rounded-full ${stock.statut_validation === 'Validé' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}>{stock.statut_validation}</span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-right font-medium text-gray-900">{stock.quantite_finale}</td>
                    <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium space-x-2">
                      <button onClick={() => handleOpenInventaire(stock)} className="text-indigo-600 hover:text-indigo-900 inline-flex" title="Faire un inventaire"><ClipboardList size={18} /></button>
                      {canValidate && stock.statut_validation === 'Brouillon' && (
                        <button onClick={() => handleValidate(stock.id)} disabled={validatingId === stock.id} className="text-green-600 hover:text-green-900 inline-flex" title="Valider"><CheckCircle size={18} /></button>
                      )}
                      {stock.statut_validation === 'Brouillon' && (
                        <button onClick={() => handleEdit(stock)} className="text-blue-600 hover:text-blue-900"><Edit2 size={18} /></button>
                      )}
                      {stock.statut_validation === 'Brouillon' && (
                        <button onClick={() => handleDelete(stock.id)} className="text-red-600 hover:text-red-900"><Trash2 size={18} /></button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="bg-gray-50 px-4 py-3 flex items-center justify-between border-t border-gray-200">
            <div className="text-sm text-gray-700">Page {currentPage} sur {totalPages} ({total} stocks au total)</div>
            <div className="flex space-x-2">
              <button onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))} disabled={currentPage === 1} className="px-3 py-1 border border-gray-300 rounded-md disabled:opacity-50 hover:bg-gray-100">Précédent</button>
              <button onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))} disabled={currentPage === totalPages} className="px-3 py-1 border border-gray-300 rounded-md disabled:opacity-50 hover:bg-gray-100">Suivant</button>
            </div>
          </div>
        )}
      </div>

      {/* MODAL COMPLET : Nouveau Stock */}
      {showModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b">
              <h2 className="text-xl font-bold flex items-center"><Package className="mr-2" size={24} />{editingId ? 'Modifier le Stock' : 'Nouveau Stock'}</h2>
              <button onClick={() => { setShowModal(false); resetForm(); }} className="text-gray-400 hover:text-gray-600"><span className="text-2xl">&times;</span></button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <SearchableSelect label="Chantier *" options={chantierOptions} value={formData.chantier_id} onChange={(value) => setFormData({ ...formData, chantier_id: value as number | undefined, article_id: undefined })} placeholder="Sélectionner un chantier..." allowEmpty={false} />
              <SearchableSelectAPI label="Article *" placeholder="Tapez pour rechercher..." value={formData.article_id} onChange={(value) => setFormData({ ...formData, article_id: value })} searchFunction={searchArticles} getSelectedLabel={getArticleLabel} allowEmpty={false} minChars={2} disabled={!formData.chantier_id} />

              {checkingStock && <div className="text-sm text-blue-600 italic flex items-center"><Lock size={14} className="mr-1"/> Vérification de l'existant...</div>}
              {existingStock && !editingId && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
                  <p className="text-sm text-amber-800 font-medium flex items-center"><AlertCircle className="mr-2" size={16} />Une fiche existe déjà pour cet article sur ce chantier.</p>
                  <p className="text-sm text-amber-700 mt-1">Le numéro de fiche sera conservé : <strong>FICHE DE STOCK N°{String(existingStock.numero_fiche).padStart(5, '0')}</strong></p>
                  <p className="text-sm text-amber-700">Quantité initiale : <strong>{existingStock.quantite_initiale} {existingStock.unite}</strong></p>
                  <p className="text-sm text-amber-700">Quantité actuelle : <strong>{existingStock.quantite_finale} {existingStock.unite}</strong></p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Référence Odoo</label>
                  <input type="text" value={formData.reference_odoo} onChange={(e) => setFormData({ ...formData, reference_odoo: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Ex: REF-001" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Référence document</label>
                  <input type="text" value={formData.reference_document} onChange={(e) => setFormData({ ...formData, reference_document: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Ex: INV-2025-001" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1"><Calendar className="inline mr-1" size={16} />Date d'inventaire</label>
                  <input type="date" value={formData.date_inventaire} onChange={(e) => setFormData({ ...formData, date_inventaire: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>
                <ChoixTypeStock
                  value={formData.type_stock}
                  onChange={(v) => setFormData(prev => ({
                    ...prev,
                    type_stock: v,
                    // ✅ Fiche existante : on recalcule le pré-remplissage selon le type choisi
                    ...(existingStock && !editingId ? { quantite_initiale: qteInitialeExistante(existingStock, v) } : {}),
                  }))}
                />
              </div>

              {/* ✅ Grille passée à 4 colonnes pour inclure la nouvelle donnée */}
              <div className="grid grid-cols-4 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Unité</label>
                  <input type="text" value={formData.unite} onChange={(e) => setFormData({ ...formData, unite: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="Ex: unité" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Qté Initiale <span className="text-red-500">*</span></label>
                  <input type="number" step="0.01" min="0" value={formData.quantite_initiale ?? ''} onChange={(e) => setFormData({ ...formData, quantite_initiale: e.target.value === '' ? (undefined as any) : (parseFloat(e.target.value) || 0) })} className={`w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${qteInitialeVerrouillee ? 'bg-gray-100 text-gray-500 cursor-not-allowed' : ''}`} required disabled={qteInitialeVerrouillee} />
                  {existingStock && (
                    <p className="text-xs text-amber-600 mt-1">
                      Pré-rempli : {formData.type_stock === 'Ajustement' ? 'quantité initiale de la fiche (modifiable)' : 'quantité actuelle de la fiche'}.
                    </p>
                  )}
                </div>
                
                {/* ✅ NOUVEAU CHAMP DANS LE FORMULAIRE */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Qté Inventoriée</label>
                  <input type="number" step="0.01" min="0" value={formData.quantite_inventoriee || ''} onChange={(e) => setFormData({ ...formData, quantite_inventoriee: parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1"><DollarSign className="inline mr-1" size={16} />Prix Unitaire <span className="text-red-500">*</span></label>
                  <input type="number" step="0.01" min="0" value={formData.prix_unitaire || ''} onChange={(e) => setFormData({ ...formData, prix_unitaire: parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500" required />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1"><FileText className="inline mr-1" size={16} />Pièce jointe (PJ)</label>
                <input ref={pjInputRef} type="file" onChange={handlePjUpload} className="hidden" />
                <div className="flex items-center space-x-2">
                  <button type="button" onClick={() => pjInputRef.current?.click()} disabled={uploadingPj} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 flex items-center space-x-2 disabled:opacity-50">
                    <Upload size={16} /><span>{uploadingPj ? 'Upload...' : 'Choisir un fichier'}</span>
                  </button>
                  {formData.fichier_pj && (
                    <div className="flex items-center space-x-2 text-sm text-green-700 bg-green-50 px-3 py-2 rounded-lg">
                      <FileText size={16} /><span className="truncate max-w-xs">{formData.fichier_pj}</span>
                      <button type="button" onClick={() => setFormData({ ...formData, fichier_pj: undefined })} className="text-red-600 hover:text-red-900"><X size={16} /></button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end space-x-3 pt-4 border-t">
                <button type="button" onClick={() => { setShowModal(false); resetForm(); }} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">Annuler</button>
                <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700" disabled={chantiers.length === 0}>{editingId ? 'Mettre à jour' : (existingStock ? 'Écraser la fiche' : 'Créer')}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL RAPIDE */}
      {showQuickModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full">
            <div className="flex items-center justify-between p-6 border-b">
              <h2 className="text-xl font-bold flex items-center text-emerald-700"><FilePlus className="mr-2" size={24} />Créer une fiche de stock</h2>
              <button onClick={() => setShowQuickModal(false)} className="text-gray-400 hover:text-gray-600"><span className="text-2xl">&times;</span></button>
            </div>
            <form onSubmit={handleQuickSubmit} className="p-6 space-y-4">
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-800 mb-4 flex items-center"><Hash className="mr-2 text-blue-600" size={18} />Le numéro de fiche sera automatiquement généré.</div>
              <SearchableSelect label="Chantier *" options={chantierOptions} value={quickFormData.chantier_id} onChange={(value) => setQuickFormData({ ...quickFormData, chantier_id: value as number | undefined, article_id: undefined })} placeholder="Sélectionner un chantier..." allowEmpty={false} />
              <SearchableSelectAPI label="Article *" placeholder="Tapez pour rechercher..." value={quickFormData.article_id} onChange={(value) => setQuickFormData({ ...quickFormData, article_id: value })} searchFunction={searchArticles} getSelectedLabel={getArticleLabel} allowEmpty={false} minChars={2} disabled={!quickFormData.chantier_id} />
              <div className="flex justify-end space-x-3 pt-4 border-t">
                <button type="button" onClick={() => setShowQuickModal(false)} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">Annuler</button>
                <button type="submit" className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 flex items-center space-x-2"><FilePlus size={18} /><span>Créer</span></button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL INVENTAIRE */}
      {showInventaireModal && inventaireStock && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl max-w-lg w-full">
            <div className="flex items-center justify-between p-6 border-b bg-indigo-50">
              <h2 className="text-xl font-bold flex items-center text-indigo-800"><ClipboardList className="mr-2" size={24} />Nouvel Inventaire</h2>
              <button onClick={() => setShowInventaireModal(false)} className="text-gray-400 hover:text-gray-600"><span className="text-2xl">&times;</span></button>
            </div>
            <form onSubmit={handleInventaireSubmit} className="p-6 space-y-4">
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 mb-2">
                <p className="text-sm font-bold text-gray-800">Fiche concernée :</p>
                <p className="text-sm text-gray-600">FICHE DE STOCK N°{String(inventaireStock.numero_fiche).padStart(5, '0')}</p>
                <p className="text-sm text-gray-600">{inventaireStock.article?.nom} ({inventaireStock.article?.reference_interne})</p>
                <p className="text-sm text-gray-600">Chantier : {formatChantier(inventaireStock.chantier)}</p>
                <div className="mt-2 text-sm"><span className="font-medium text-gray-700">Quantité théorique actuelle : </span><span className="text-lg font-bold text-blue-600">{inventaireStock.quantite_finale}</span></div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date de l'inventaire <span className="text-red-500">*</span></label>
                <input type="date" value={inventaireFormData.date_inventaire} onChange={(e) => setInventaireFormData({ ...inventaireFormData, date_inventaire: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Quantité réellement comptée <span className="text-red-500">*</span></label>
                <input type="number" step="0.01" min="0" value={inventaireFormData.quantite_comptee || ''} onChange={(e) => setInventaireFormData({ ...inventaireFormData, quantite_comptee: parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 border-2 border-indigo-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-lg font-bold" required />
                <p className="text-xs text-gray-500 mt-1">La différence sera automatiquement ajustée en entrée ou sortie.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1"><DollarSign className="inline mr-1" size={16} />Prix Unitaire (MGA) <span className="text-red-500">*</span></label>
                <input type="number" step="0.01" min="0" value={inventaireFormData.prix_unitaire || ''} onChange={(e) => setInventaireFormData({ ...inventaireFormData, prix_unitaire: parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500" required />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Commentaire</label>
                <input type="text" value={inventaireFormData.commentaire} onChange={(e) => setInventaireFormData({ ...inventaireFormData, commentaire: e.target.value })} className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500" placeholder="Ex: Inventaire mensuel..." />
              </div>
              <div className="flex justify-end space-x-3 pt-4 border-t">
                <button type="button" onClick={() => setShowInventaireModal(false)} className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50">Annuler</button>
                <button type="submit" className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 flex items-center space-x-2"><ClipboardList size={18} /><span>Enregistrer l'inventaire</span></button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default StockComponent;