/**
 * Service API pour communiquer avec le backend Flask
 */
import {
  Article, Chantier, Stock, Mouvement, AuditLog, DashboardStats,
  StockParChantier, PaginatedResponse, ArticleFormData, StockFormData,
  MouvementFormData, MouvementBatchData, ChantierFormData, SearchFilters,
  ProfileFormData, ValorisationMensuelleResponse, ValorisationDetailResponse,
  User, UserRole
} from '../types';

const getApiBaseUrl = (): string => {
  if (process.env.REACT_APP_API_URL) return process.env.REACT_APP_API_URL;
  const { hostname } = window.location;
  return `http://${hostname}:5880/api`;
};

const API_BASE_URL = getApiBaseUrl();

const getHeaders = (): HeadersInit => {
  const token = localStorage.getItem('token');
  return {
    'Content-Type': 'application/json',
    ...(token && { 'Authorization': `Bearer ${token}` })
  };
};

const handleResponse = async <T>(response: Response): Promise<T> => {
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Une erreur est survenue' }));
    throw new Error(error.error || 'Une erreur est survenue');
  }
  return response.json();
};

const downloadFile = async (url: string, baseFilename: string): Promise<void> => {
  const token = localStorage.getItem('token');
  const response = await fetch(url, {
    headers: { ...(token && { 'Authorization': `Bearer ${token}` }) }
  });

  if (!response.ok) {
    let message = 'Erreur lors de l\'export';
    try { const err = await response.json(); message = err.error || message; } catch { }
    throw new Error(message);
  }

  const blob = await response.blob();
  const contentType = response.headers.get('Content-Type') || '';
  const ext = contentType.includes('spreadsheetml') ? 'xlsx' : 'csv';

  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = `${baseFilename}.${ext}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(downloadUrl);
};

// ==================== UPLOAD / PJ ====================

export const uploadApi = {
  uploadFile: async (file: File): Promise<{ filename: string; message: string }> => {
    const token = localStorage.getItem('token');
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch(`${API_BASE_URL}/upload-pj`, {
      method: 'POST',
      headers: { ...(token && { 'Authorization': `Bearer ${token}` }) },
      body: formData
    });
    return handleResponse<{ filename: string; message: string }>(response);
  },

  downloadPj: async (filename: string): Promise<void> => {
    const token = localStorage.getItem('token');
    const response = await fetch(`${API_BASE_URL}/download-pj/${encodeURIComponent(filename)}`, {
      headers: { ...(token && { 'Authorization': `Bearer ${token}` }) }
    });
    if (!response.ok) throw new Error('Fichier introuvable');
    const blob = await response.blob();
    const downloadUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(downloadUrl);
  }
};

// ==================== EXPORT EXCEL ====================

export const exportApi = {
  // ✅ Accepte les filtres de la liste (ou une simple recherche, pour compatibilité)
  stocks: async (filters: SearchFilters | string = {}): Promise<void> => {
    const f: SearchFilters = typeof filters === 'string' ? { search: filters } : filters;
    const params = new URLSearchParams();
    if (f.search) params.append('search', f.search);
    if (f.chantier_id) params.append('chantier_id', f.chantier_id.toString());
    if (f.statut_validation) params.append('statut_validation', f.statut_validation);
    if (f.date_debut) params.append('date_debut', f.date_debut);
    if (f.date_fin) params.append('date_fin', f.date_fin);
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    const query = params.toString() ? `?${params.toString()}` : '';
    return downloadFile(`${API_BASE_URL}/stocks/export${query}`, `stocks_${timestamp}`);
  },
  mouvements: async (filters: SearchFilters = {}): Promise<void> => {
    const params = new URLSearchParams();
    if (filters.search) params.append('search', filters.search);
    if (filters.chantier_id) params.append('chantier_id', filters.chantier_id.toString());
    if (filters.date_debut) params.append('date_debut', filters.date_debut);
    if (filters.date_fin) params.append('date_fin', filters.date_fin);
    if (filters.type_mouvement) params.append('type_mouvement', filters.type_mouvement);
    if (filters.statut_validation) params.append('statut_validation', filters.statut_validation);
    if (filters.saisie_debut) params.append('saisie_debut', filters.saisie_debut);
    if (filters.saisie_fin) params.append('saisie_fin', filters.saisie_fin);
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    const query = params.toString() ? `?${params.toString()}` : '';
    return downloadFile(`${API_BASE_URL}/mouvements/export${query}`, `mouvements_${timestamp}`);
  }
};

// ==================== IMPORT CSV ====================

export interface ImportReport {
  total: number;
  importes: number;
  ignores: number;
  erreurs: { ligne: number; erreur: string }[];
}

export const importApi = {
  importStocks: async (file: File): Promise<ImportReport> => {
    const token = localStorage.getItem('token');
    const formData = new FormData();
    formData.append('file', file);
    const response = await fetch(`${API_BASE_URL}/stocks/import`, {
      method: 'POST',
      headers: { ...(token && { 'Authorization': `Bearer ${token}` }) },
      body: formData
    });
    return handleResponse<ImportReport>(response);
  }
};

// ==================== ARTICLES ====================

export const articlesApi = {
  getAll: async (filters: SearchFilters = {}): Promise<PaginatedResponse<Article>> => {
    const params = new URLSearchParams();
    if (filters.search) params.append('search', filters.search);
    if (filters.page) params.append('page', filters.page.toString());
    if (filters.per_page) params.append('per_page', filters.per_page.toString());
    const response = await fetch(`${API_BASE_URL}/articles?${params}`, { headers: getHeaders() });
    const data = await handleResponse<any>(response);
    if (Array.isArray(data)) {
      return { articles: data, items: data, total: data.length, pages: 1, current_page: 1 };
    } else if (data && typeof data === 'object') {
      return {
        articles: data.articles || data.items || [],
        items: data.articles || data.items || [],
        total: data.total || (data.articles || data.items || []).length,
        pages: data.pages || 1,
        current_page: data.current_page || 1
      };
    }
    return { articles: [], items: [], total: 0, pages: 0, current_page: 1 };
  },
  getById: async (id: number): Promise<Article> => {
    const response = await fetch(`${API_BASE_URL}/articles/${id}`, { headers: getHeaders() });
    return handleResponse<Article>(response);
  },
  create: async (data: ArticleFormData): Promise<Article> => {
    const response = await fetch(`${API_BASE_URL}/articles`, { method: 'POST', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<Article>(response);
  },
  update: async (id: number, data: Partial<ArticleFormData>): Promise<Article> => {
    const response = await fetch(`${API_BASE_URL}/articles/${id}`, { method: 'PUT', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<Article>(response);
  },
  delete: async (id: number): Promise<{ message: string }> => {
    const response = await fetch(`${API_BASE_URL}/articles/${id}`, { method: 'DELETE', headers: getHeaders() });
    return handleResponse<{ message: string }>(response);
  }
};

// ==================== CHANTIERS ====================

export const chantiersApi = {
  getAll: async (filters: SearchFilters = {}): Promise<any> => {
    const params = new URLSearchParams();
    if (filters.search) params.append('search', filters.search);
    if (filters.page) params.append('page', filters.page.toString());
    if (filters.per_page) params.append('per_page', filters.per_page.toString());
    if (filters.tous) params.append('tous', '1');
    const response = await fetch(`${API_BASE_URL}/chantiers?${params}`, { headers: getHeaders() });
    const data = await handleResponse<any>(response);
    if (Array.isArray(data)) return data;
    if (data && typeof data === 'object') {
      if (data.chantiers) return data.chantiers;
      if (data.items) return data.items;
      return data;
    }
    return [];
  },
  getById: async (id: number): Promise<Chantier> => {
    const response = await fetch(`${API_BASE_URL}/chantiers/${id}`, { headers: getHeaders() });
    return handleResponse<Chantier>(response);
  },
  create: async (data: ChantierFormData): Promise<Chantier> => {
    const response = await fetch(`${API_BASE_URL}/chantiers`, { method: 'POST', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<Chantier>(response);
  },
  update: async (id: number, data: Partial<ChantierFormData>): Promise<Chantier> => {
    const response = await fetch(`${API_BASE_URL}/chantiers/${id}`, { method: 'PUT', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<Chantier>(response);
  },
  delete: async (id: number): Promise<{ message: string }> => {
    const response = await fetch(`${API_BASE_URL}/chantiers/${id}`, { method: 'DELETE', headers: getHeaders() });
    return handleResponse<{ message: string }>(response);
  }
};

// ==================== STOCKS ====================

export const stocksApi = {
  getAll: async (filters: SearchFilters = {}): Promise<PaginatedResponse<Stock>> => {
    const params = new URLSearchParams();
    if (filters.search) params.append('search', filters.search);
    if (filters.chantier_id) params.append('chantier_id', filters.chantier_id.toString());
    if (filters.statut_validation) params.append('statut_validation', filters.statut_validation);
    if (filters.date_debut) params.append('date_debut', filters.date_debut);
    if (filters.date_fin) params.append('date_fin', filters.date_fin);
    if (filters.page) params.append('page', filters.page.toString());
    if (filters.per_page) params.append('per_page', filters.per_page.toString());
    const response = await fetch(`${API_BASE_URL}/stocks?${params}`, { headers: getHeaders() });
    return handleResponse<PaginatedResponse<Stock>>(response);
  },
  getById: async (id: number): Promise<Stock> => {
    const response = await fetch(`${API_BASE_URL}/stocks/${id}`, { headers: getHeaders() });
    return handleResponse<Stock>(response);
  },
  find: async (chantier_id: number, article_id: number): Promise<Stock> => {
    const response = await fetch(`${API_BASE_URL}/stocks/find?chantier_id=${chantier_id}&article_id=${article_id}`, { headers: getHeaders() });
    return handleResponse<Stock>(response);
  },
  create: async (data: StockFormData): Promise<Stock> => {
    const response = await fetch(`${API_BASE_URL}/stocks`, { method: 'POST', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<Stock>(response);
  },
  update: async (id: number, data: Partial<StockFormData>): Promise<Stock> => {
    const response = await fetch(`${API_BASE_URL}/stocks/${id}`, { method: 'PUT', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<Stock>(response);
  },
  delete: async (id: number): Promise<{ message: string }> => {
    const response = await fetch(`${API_BASE_URL}/stocks/${id}`, { method: 'DELETE', headers: getHeaders() });
    return handleResponse<{ message: string }>(response);
  },
  validate: async (id: number): Promise<Stock> => {
    const response = await fetch(`${API_BASE_URL}/stocks/${id}/validate`, { method: 'PUT', headers: getHeaders() });
    return handleResponse<Stock>(response);
  },
  // ✅ Validation en masse : toutes les fiches en Brouillon correspondant aux filtres
  validateBatch: async (filters: SearchFilters = {}): Promise<{ message: string; valides: number; ids: number[] }> => {
    const response = await fetch(`${API_BASE_URL}/stocks/validate-batch`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({
        search: filters.search || '',
        chantier_id: filters.chantier_id || null,
        statut_validation: filters.statut_validation || '',
        date_debut: filters.date_debut || '',
        date_fin: filters.date_fin || '',
      })
    });
    return handleResponse<{ message: string; valides: number; ids: number[] }>(response);
  },
  inventaire: async (id: number, data: { quantite_comptee: number, prix_unitaire: number, date_inventaire: string, commentaire?: string }): Promise<{ message: string; stock: Stock }> => {
    const response = await fetch(`${API_BASE_URL}/stocks/${id}/inventaire`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse<{ message: string; stock: Stock }>(response);
  }
};

// ==================== MOUVEMENTS ====================

export const mouvementsApi = {
  getAll: async (filters: SearchFilters = {}): Promise<PaginatedResponse<Mouvement>> => {
    const params = new URLSearchParams();
    if (filters.search) params.append('search', filters.search);
    if (filters.chantier_id) params.append('chantier_id', filters.chantier_id.toString());
    if (filters.type_mouvement) params.append('type_mouvement', filters.type_mouvement);
    if (filters.statut_validation) params.append('statut_validation', filters.statut_validation);
    if (filters.date_debut) params.append('date_debut', filters.date_debut);
    if (filters.date_fin) params.append('date_fin', filters.date_fin);
    if (filters.saisie_debut) params.append('saisie_debut', filters.saisie_debut);
    if (filters.saisie_fin) params.append('saisie_fin', filters.saisie_fin);
    if (filters.page) params.append('page', filters.page.toString());
    if (filters.per_page) params.append('per_page', filters.per_page.toString());
    const response = await fetch(`${API_BASE_URL}/mouvements?${params}`, { headers: getHeaders() });
    return handleResponse<PaginatedResponse<Mouvement>>(response);
  },
  getById: async (id: number): Promise<Mouvement> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/${id}`, { headers: getHeaders() });
    return handleResponse<Mouvement>(response);
  },
  getByPiece: async (numero_piece: string): Promise<Mouvement[]> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/piece/${encodeURIComponent(numero_piece)}`, { headers: getHeaders() });
    return handleResponse<Mouvement[]>(response);
  },
  create: async (data: MouvementFormData): Promise<Mouvement> => {
    const response = await fetch(`${API_BASE_URL}/mouvements`, { method: 'POST', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<Mouvement>(response);
  },
  update: async (id: number, data: Partial<MouvementFormData>): Promise<Mouvement> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/${id}`, { method: 'PUT', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<Mouvement>(response);
  },
  annuler: async (id: number): Promise<{ message: string }> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/${id}/annuler`, { method: 'PUT', headers: getHeaders() });
    return handleResponse<{ message: string }>(response);
  },
  delete: async (id: number): Promise<{ message: string }> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/${id}`, { method: 'DELETE', headers: getHeaders() });
    return handleResponse<{ message: string }>(response);
  },
  validate: async (id: number): Promise<Mouvement> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/${id}/validate`, { method: 'PUT', headers: getHeaders() });
    return handleResponse<Mouvement>(response);
  },
  validateBatch: async (numero_piece: string): Promise<{ message: string }> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/validate-batch`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ numero_piece })
    });
    return handleResponse<{ message: string }>(response);
  },
  // ✅ Validation en masse des mouvements en Brouillon correspondant aux filtres de la liste
  validateFiltre: async (filters: SearchFilters = {}): Promise<{ message: string; valides: number; ids: number[]; erreurs: { id: number; piece: string; erreur: string }[] }> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/validate-filtre`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({
        search: filters.search || '',
        chantier_id: filters.chantier_id || null,
        type_mouvement: filters.type_mouvement || '',
        statut_validation: filters.statut_validation || '',
        date_debut: filters.date_debut || '',
        date_fin: filters.date_fin || '',
        saisie_debut: filters.saisie_debut || '',
        saisie_fin: filters.saisie_fin || '',
      })
    });
    return handleResponse<{ message: string; valides: number; ids: number[]; erreurs: { id: number; piece: string; erreur: string }[] }>(response);
  },
  createBatch: async (data: MouvementBatchData): Promise<any> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/batch`, { method: 'POST', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<any>(response);
  },
  updateBatch: async (numero_piece: string, data: MouvementBatchData): Promise<any> => {
    const response = await fetch(`${API_BASE_URL}/mouvements/batch/${encodeURIComponent(numero_piece)}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse<any>(response);
  }
};

// ==================== AUDIT LOG ====================

export const auditApi = {
  getLogs: async (filters: SearchFilters = {}): Promise<PaginatedResponse<AuditLog>> => {
    const params = new URLSearchParams();
    if (filters.utilisateur) params.append('utilisateur', filters.utilisateur);
    if (filters.table_name) params.append('table_name', filters.table_name);
    if (filters.action) params.append('action', filters.action);
    if (filters.page) params.append('page', filters.page.toString());
    if (filters.per_page) params.append('per_page', filters.per_page.toString());
    const response = await fetch(`${API_BASE_URL}/audit-logs?${params}`, { headers: getHeaders() });
    return handleResponse<PaginatedResponse<AuditLog>>(response);
  }
};

// ==================== DASHBOARD ====================

export const dashboardApi = {
  getStats: async (): Promise<DashboardStats> => {
    const response = await fetch(`${API_BASE_URL}/dashboard/stats`, { headers: getHeaders() });
    return handleResponse<DashboardStats>(response);
  },
  getStockParChantier: async (): Promise<StockParChantier[]> => {
    const response = await fetch(`${API_BASE_URL}/dashboard/stock-par-chantier`, { headers: getHeaders() });
    return handleResponse<StockParChantier[]>(response);
  }
};

// ==================== UTILISATEURS ====================

export const usersApi = {
  getAll: async (): Promise<{ users: User[]; total: number }> => {
    const response = await fetch(`${API_BASE_URL}/users`, { headers: getHeaders() });
    const data = await handleResponse<any>(response);
    if (Array.isArray(data)) {
      return { users: data, total: data.length };
    }
    return { users: data.users || [], total: data.total || (data.users || []).length };
  },
  create: async (data: {
    username: string;
    email: string;
    full_name: string;
    password: string;
    role: UserRole;
    is_active?: boolean;
    chantiers?: number[];
  }): Promise<User> => {
    const response = await fetch(`${API_BASE_URL}/users`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse<User>(response);
  },
  update: async (id: number, data: {
    email?: string;
    full_name?: string;
    password?: string;
    role?: UserRole;
    is_active?: boolean;
    chantiers?: number[];
  }): Promise<User> => {
    const response = await fetch(`${API_BASE_URL}/users/${id}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse<User>(response);
  },
  delete: async (id: number): Promise<{ message: string }> => {
    const response = await fetch(`${API_BASE_URL}/users/${id}`, { method: 'DELETE', headers: getHeaders() });
    return handleResponse<{ message: string }>(response);
  }
};

// ==================== AUTHENTIFICATION ====================

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export const profileApi = {
  get: async (): Promise<User> => {
    const response = await fetch(`${API_BASE_URL}/profile`, { headers: getHeaders() });
    return handleResponse<User>(response);
  },
  update: async (data: Partial<ProfileFormData>): Promise<User> => {
    const response = await fetch(`${API_BASE_URL}/profile`, { method: 'PUT', headers: getHeaders(), body: JSON.stringify(data) });
    return handleResponse<User>(response);
  }
};

export const authApi = {
  login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
    const response = await fetch(`${API_BASE_URL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials) });
    return handleResponse<AuthResponse>(response);
  },
  logout: async (): Promise<{ message: string }> => {
    const response = await fetch(`${API_BASE_URL}/auth/logout`, { method: 'POST', headers: getHeaders() });
    return handleResponse<{ message: string }>(response);
  },
  verifyToken: async (token: string): Promise<{ valid: boolean }> => {
    const response = await fetch(`${API_BASE_URL}/auth/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
    return handleResponse<{ valid: boolean }>(response);
  }
};

// ==================== VALORISATION MENSUELLE ====================

export const valorisationApi = {
  getMensuelle: async (year: number): Promise<ValorisationMensuelleResponse> => {
    const response = await fetch(`${API_BASE_URL}/valorisation/mensuelle?year=${year}`, { headers: getHeaders() });
    return handleResponse<ValorisationMensuelleResponse>(response);
  },
  getDetail: async (year: number, mois: number): Promise<ValorisationDetailResponse> => {
    const response = await fetch(`${API_BASE_URL}/valorisation/mensuelle/${year}/${mois}`, { headers: getHeaders() });
    return handleResponse<ValorisationDetailResponse>(response);
  },
  exportMois: async (year: number, mois: number): Promise<void> => {
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    return downloadFile(`${API_BASE_URL}/valorisation/mensuelle/export?year=${year}&mois=${mois}`, `valorisation_${year}_${String(mois).padStart(2, '0')}_${timestamp}`);
  }
};

// ==================== COUTS PAR CHANTIER ====================

export const coutsApi = {
  getChantiers: async (filtre_type?: string): Promise<any[]> => {
    const params = new URLSearchParams();
    if (filtre_type) params.append('filtre_type', filtre_type);
    const response = await fetch(`${API_BASE_URL}/couts/chantiers?${params}`, { headers: getHeaders() });
    return handleResponse<any[]>(response);
  },
  getDetail: async (chantier_id: number): Promise<any> => {
    const response = await fetch(`${API_BASE_URL}/couts/chantiers/${chantier_id}`, { headers: getHeaders() });
    return handleResponse<any>(response);
  },
  export: async (): Promise<void> => {
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    return downloadFile(`${API_BASE_URL}/couts/chantiers/export`, `couts_chantiers_${timestamp}`);
  }
};