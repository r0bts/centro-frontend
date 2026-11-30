import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

// ─── Interfaces ─────────────────────────────────────────────
export interface ClubAsignado {
  area_club_id: number;
  acceso_club_id: number;
  club_name: string;
  image_url?: string | null;
}

export interface AreaClubPhotoResponse {
  success: boolean;
  message: string;
  data?: {
    area_club_id: number;
    area_id: number;
    acceso_club_id: number;
    image_url: string | null;
  };
}

export interface AreaLayout {
  id: number;
  nombre: string;
  filas: number;
  columnas: number;
  acceso_club_id: number;
  is_active: boolean;
}

export interface LayoutPorClub {
  acceso_club_id: number;
  has_layout: boolean;
  layout_id?: number | null;
  filas?: number | null;
  columnas?: number | null;
}

export interface AreaConClubes {
  id: number;
  name: string;
  es_deportiva?: boolean;
  clubes: ClubAsignado[];
  layouts_por_club: LayoutPorClub[];
}

export interface Club {
  id: number;
  name: string;
}

export interface AreaClubesResponse {
  success: boolean;
  message: string;
  data: {
    areas: AreaConClubes[];
    clubes: Club[];
    total: number;
    can_manage_catalog?: boolean;
  };
}

export interface ToggleDeportivaResponse {
  success: boolean;
  message: string;
  data?: {
    area_id: number;
    es_deportiva: boolean;
  };
}

export interface AssignResponse {
  success: boolean;
  message: string;
  data?: {
    action: 'assigned' | 'removed';
    id?: number;
    area_id: number;
    acceso_club_id: number;
  };
}

// Posición individual en el grid
export interface LayoutPosition {
  id?: number;
  fila_index: number;
  columna_index: number;
  etiqueta: string;
  tipo: 'instructor' | 'lugar' | 'vacio';
  is_active: boolean;
}

export interface AreaLayoutDetail {
  layout: {
    id: number;
    area_id: number;
    nombre: string;
    filas: number;
    columnas: number;
    is_active: boolean;
  } | null;
  positions: LayoutPosition[];
}

export interface LayoutResponse {
  success: boolean;
  message: string;
  data: AreaLayoutDetail & { area_id?: number };
}

export interface SaveLayoutRequest {
  area_id: number;
  acceso_club_id: number;
  nombre: string;
  filas: number;
  columnas: number;
  positions: LayoutPosition[];
}

export interface SaveLayoutResponse {
  success: boolean;
  message: string;
  data?: {
    layout_id: number;
    area_id: number;
    filas: number;
    columnas: number;
    total_positions: number;
    lugares_activos: number;
  };
}

// ─── Service ─────────────────────────────────────────────────
@Injectable({
  providedIn: 'root'
})
export class AreaClubService {
  private apiUrl = `${environment.apiUrl}/area-clubes`;
  private layoutUrl = `${environment.apiUrl}/area-layouts`;

  constructor(private http: HttpClient) {}

  /**
   * GET /api/area-clubes
   * Obtiene las áreas de actividades (o todas las de NetSuite si includeAll=true) con sus clubs asignados
   */
  getAreas(includeAll: boolean = false): Observable<AreaClubesResponse> {
    const query = includeAll ? '?include_all=1' : '';
    return this.http.get<AreaClubesResponse>(`${this.apiUrl}/${query}`);
  }

  /**
   * POST /api/area-clubes/toggle-deportiva
   * Habilita o deshabilita un área de NetSuite dentro del catálogo de Actividades/Deportivo
   */
  toggleDeportiva(areaId: number, esDeportiva: boolean): Observable<ToggleDeportivaResponse> {
    return this.http.post<ToggleDeportivaResponse>(`${this.apiUrl}/toggle-deportiva`, {
      area_id: areaId,
      es_deportiva: esDeportiva
    });
  }

  /**
   * POST /api/area-clubes/assign
   * Toggle: asigna o desasigna un área a un club
   */
  assignClub(areaId: number, accesoClubId: number): Observable<AssignResponse> {
    return this.http.post<AssignResponse>(`${this.apiUrl}/assign`, {
      area_id: areaId,
      acceso_club_id: accesoClubId
    });
  }

  /**
   * DELETE /api/area-clubes/{id}
   * Elimina una asignación por su ID
   */
  removeAssignment(areaClubId: number): Observable<{ success: boolean; message: string }> {
    return this.http.delete<{ success: boolean; message: string }>(`${this.apiUrl}/${areaClubId}`);
  }

  /**
   * POST /api/area-clubes/{id}/photo
   * Sube o reemplaza la foto vertical (9:16) de un área asignada a un club
   */
  uploadPhoto(areaClubId: number, file: File): Observable<AreaClubPhotoResponse> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<AreaClubPhotoResponse>(`${this.apiUrl}/${areaClubId}/photo`, formData);
  }

  /**
   * DELETE /api/area-clubes/{id}/photo
   * Elimina la foto vertical asociada al área en ese club
   */
  deletePhoto(areaClubId: number): Observable<AreaClubPhotoResponse> {
    return this.http.delete<AreaClubPhotoResponse>(`${this.apiUrl}/${areaClubId}/photo`);
  }

  /**
   * Resuelve una URL relativa (/uploads/...) contra la base del backend
   */
  resolveImageUrl(url?: string | null): string | null {
    if (!url) return null;
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:')) {
      return url;
    }
    const baseUrl = environment.apiUrl.replace(/\/api\/?$/, '');
    return `${baseUrl}${url.startsWith('/') ? '' : '/'}${url}`;
  }

  /**
   * GET /api/area-layouts/{areaId}?club_id=X
   * Obtiene el plano de un área para un club específico
   */
  getLayout(areaId: number, clubId: number = 0): Observable<LayoutResponse> {
    const params = clubId > 0 ? `?club_id=${clubId}` : '';
    return this.http.get<LayoutResponse>(`${this.layoutUrl}/${areaId}${params}`);
  }

  /**
   * POST /api/area-layouts/save
   * Crea o actualiza el plano de un área
   */
  saveLayout(payload: SaveLayoutRequest): Observable<SaveLayoutResponse> {
    return this.http.post<SaveLayoutResponse>(`${this.layoutUrl}/save`, payload);
  }

  /**
   * DELETE /api/area-layouts/{id}
   * Elimina el plano de un área por su layout ID
   */
  deleteLayout(layoutId: number): Observable<{ success: boolean; message: string }> {
    return this.http.delete<{ success: boolean; message: string }>(`${this.layoutUrl}/${layoutId}`);
  }
}
