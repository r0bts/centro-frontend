/**
 * Modelos para Actividades, Grupos, Equipos y Criterios de Evaluación
 * Tablas: actividades, grupos_categorias, equipos, criterios_evaluacion,
 *         coaches_equipo, horarios_entrenamiento
 *
 * Campos confirmados con DESCRIBE de la DB real (2026-03-23).
 */

// =====================================================================
// ENTIDADES
// =====================================================================

export interface ActividadPlan {
  id?: number;
  actividad_id?: number;
  nombre: string;
  descripcion?: string | null;
  num_clases?: number | null;
  vigencia_dias?: number | null;
  monto: number | null;
  orden?: number;
  is_active?: boolean;
}

export interface ActividadHorarioCatalogo {
  id: number;
  equipo_id: number;
  grupo_nombre: string;
  dia_semana: number;
  dia_nombre: string;
  hora_inicio: string;
  hora_fin: string;
  label: string;
  area_id: number | null;
  area_name: string | null;
  tiene_cupo?: boolean;
  cupo_maximo?: number;
  lugares_disponibles_catalogo: string[];
  plano?: {
    filas: number;
    columnas: number;
    posiciones: AreaLayoutPosicion[];
  } | null;
}

export interface ActividadInscritoItem {
  id: number;
  equipo_id: number;
  horario_id: number | null;
  horario_label: string;
  grupo_nombre: string;
  alumno_id: number;
  numero_socio: string | null;
  socio_nombre: string;
  lugar_seleccionado: string | null;
  fecha_sesion: string | null;
  fecha_fin_plan: string | null;
  plan_id: number | null;
  plan_vigencia_dias?: number | null;
  plan_nombre: string;
  fecha_ingreso: string | null;
  fecha_baja: string | null;
  motivo_baja: string | null;
  is_active: boolean;
  pago_orden: string | null;
  pago_monto: number | null;
  pago_status: string | null;
}

export interface ActividadInscritosResponse {
  success: boolean;
  message: string;
  data: {
    actividad_id: number;
    actividad_nombre: string;
    planes?: ActividadPlan[];
    horarios: ActividadHorarioCatalogo[];
    inscritos: ActividadInscritoItem[];
  };
}

export interface Actividad {
  id: number;
  club_id: number;
  nombre: string;
  descripcion?: string | null;
  icono?: string | null;           // emoji o código, varchar(100)
  color?: string | null;           // hex #RRGGBB, varchar(7)
  banner_url?: string | null;      // ruta de banner vertical 9:16
  tipo?: string | null;            // deporte_equipo | deporte_individual | arte | otro
  modo_mensajeria: 'bidireccional' | 'solo_respuesta' | 'solo_lectura';
  tiene_costo: boolean;
  fecha_inicio?: string | null;    // DATE YYYY-MM-DD — solo si tiene_costo
  fecha_fin?: string | null;       // DATE YYYY-MM-DD — solo si tiene_costo
  monto?: number | null;           // importe a cobrar, solo si tiene_costo
  planes?: ActividadPlan[];        // planes o paquetes configurados para socios
  costo_interno?: number | null;   // nomina del profesor
  profesor_id?: number | null;
  is_active: boolean;
  elegible_para_socios?: boolean;
  created_by?: number;
  created_at?: string;
  updated_at?: string;
  // Relations
  club?: { id: number; nombre: string };
  grupos_categorias?: GrupoCategoria[];
  criterios_evaluacion?: CriterioEvaluacion[];
}

export interface GrupoCategoria {
  id: number;
  actividad_id: number;
  nombre: string;
  descripcion?: string | null;
  edad_min?: number | null;        // tinyint(3)
  edad_max?: number | null;        // tinyint(3)
  tiene_cupo: boolean;
  cupo_maximo?: number | null;     // null = sin límite
  cupo_ocupado?: number;           // lugares ya tomados
  cupo_disponible?: number | null; // calculado en backend: cupo_maximo - cupo_ocupado
  orden: number;
  is_active: boolean;
  elegible_para_socios?: boolean;
  created_at?: string;
  updated_at?: string;
  // Relations
  actividad?: { id: number; nombre: string };
  equipos?: Equipo[];
}

export interface Equipo {
  id: number;
  grupo_id: number;                // FK → grupos_categorias.id
  nombre: string;
  color?: string | null;           // hex #RRGGBB, varchar(7)
  coach_id?: number | null;        // FK → users.id
  is_active: boolean;
  elegible_para_socios?: boolean;
  created_at?: string;
  updated_at?: string;
  // Relations
  grupo?: { id: number; nombre: string };
  horarios?: HorarioEntrenamiento[];
}

export interface CoachEquipo {
  id: number;
  equipo_id: number;
  user_id: number;
  rol: 'principal' | 'auxiliar';  // ENUM en DB — no existe 'asistente'
  created_at?: string;
  // Relations
  equipo?: { id: number; nombre: string };
  user?: { id: number; name: string };
}

export interface HorarioEntrenamiento {
  id: number;
  equipo_id: number;
  dia_semana: number;              // tinyint(1): 1=lunes … 7=domingo
  hora_inicio: string;             // HH:MM:SS
  hora_fin: string;                // HH:MM:SS
  lugar?: string | null;
  profesor_id?: number | null;
  costo_interno?: number | null;
  area_id?: number | null;         // FK → areas.id (área con layout mapeado)
  is_active: boolean;
  motivo_cancelacion?: string | null;
  elegible_para_socios?: boolean;
  proxima_fecha?: string | null;
  inscritos_sesion?: number;
  lugares_ocupados?: string[];
  created_at?: string;
  updated_at?: string;
}

export interface CriterioEvaluacion {
  id: number;
  actividad_id: number;
  nombre: string;
  descripcion?: string | null;
  escala_min: number;              // tinyint(1), default 1
  escala_max: number;              // tinyint(1), default 5
  orden: number;
  is_active: boolean;
  elegible_para_socios?: boolean;
  created_at?: string;
  updated_at?: string;
}

// =====================================================================
// FORM DATA (GET /form-data)
// =====================================================================

export interface MotivoCancelacionHorario {
  id: number;
  categoria: string;
  nombre: string;
  orden?: number;
}

export interface SemanaTipoFranja {
  hora_inicio: string;
  hora_fin: string;
}

export interface SemanaTipoPlantilla {
  id: number;
  nombre: string;
  temporada: 'verano' | 'otono' | 'invierno' | 'primavera' | 'general' | string;
  descripcion?: string;
  dias: number[];
  franjas: SemanaTipoFranja[];
  es_sistema?: boolean | number;
  orden?: number;
}

export interface ActividadFormData {
  acceso_clubes: { id: number; name: string }[];
  tipos: string[];
  instructores: Instructor[];
  areas_mapeadas: AreaMapeada[];
  motivos_cancelacion?: MotivoCancelacionHorario[];
  semanas_tipo?: SemanaTipoPlantilla[];
}

export interface Instructor {
  id: number;
  full_name: string;
  specialty: string | null;
}

export interface AreaLayoutPosicion {
  fila_index: number;
  columna_index: number;
  etiqueta: string;
  tipo: 'instructor' | 'lugar' | 'vacio' | string;
  is_active: boolean;
}

export interface AreaMapeada {
  area_club_id?: number;
  area_id: number;
  area_name: string;
  acceso_club_id: number;
  image_url?: string | null;
  filas: number | null;
  columnas: number | null;
  layout_id: number | null;
  lugares_count?: number;
  etiquetas_lugares?: string[];
  posiciones?: AreaLayoutPosicion[];
}

// =====================================================================
// REQUEST PAYLOADS
// =====================================================================

export interface CreateActividadRequest {
  club_id: number;
  nombre: string;
  descripcion?: string;
  icono?: string;
  color?: string;
  tipo?: string;
  modo_mensajeria: 'bidireccional' | 'solo_respuesta' | 'solo_lectura';
  tiene_costo: boolean;
  fecha_inicio?: string;
  fecha_fin?: string;
  monto?: number;
  planes?: ActividadPlan[];
  costo_interno?: number;
  profesor_id?: number;
  is_active: boolean;
  elegible_para_socios?: boolean;
  created_by: number;
  wizard_grupos?: WizardGrupo[];
  wizard_criterios?: WizardCriterio[];
}

export interface UpdateActividadRequest {
  club_id?: number;
  nombre?: string;
  descripcion?: string;
  icono?: string;
  color?: string;
  tipo?: string;
  modo_mensajeria?: 'bidireccional' | 'solo_respuesta' | 'solo_lectura';
  tiene_costo?: boolean;
  fecha_inicio?: string | null;
  fecha_fin?: string | null;
  monto?: number | null;
  planes?: ActividadPlan[];
  costo_interno?: number | null;
  profesor_id?: number | null;
  is_active?: boolean;
  elegible_para_socios?: boolean;
  wizard_grupos?: WizardGrupo[];
  wizard_criterios?: WizardCriterio[];
}

export interface CreateGrupoRequest {
  actividad_id: number;
  nombre: string;
  descripcion?: string;
  edad_min?: number;
  edad_max?: number;
  tiene_cupo?: boolean;
  cupo_maximo?: number;
  orden?: number;
  is_active?: boolean;
  elegible_para_socios?: boolean;
}

export interface CreateEquipoRequest {
  grupo_id: number;
  nombre: string;
  color?: string;
  coach_id?: number;
  is_active?: boolean;
  elegible_para_socios?: boolean;
}

export interface CreateCriterioRequest {
  actividad_id: number;
  nombre: string;
  descripcion?: string;
  escala_min?: number;
  escala_max?: number;
  orden?: number;
  is_active?: boolean;
  elegible_para_socios?: boolean;
}

export interface CreateHorarioRequest {
  lugar?: string | null;
  profesor_id?: number | null;
  costo_interno?: number | null;
  dia_semana: number;              // 1–7
  hora_inicio: string;             // HH:MM
  hora_fin: string;                // HH:MM
  area_id?: number | null;
  is_active?: boolean;
  motivo_cancelacion?: string | null;
  elegible_para_socios?: boolean;
}

// =====================================================================
// RESPONSE WRAPPERS
// =====================================================================

export interface ActividadResponse {
  success: boolean;
  message: string;
  data: Actividad;
}

export interface ActividadBannerResponse {
  success: boolean;
  message: string;
  data?: {
    id: number;
    banner_url: string | null;
  };
}

export interface ActividadListResponse {
  success: boolean;
  message: string;
  data: {
    actividades: Actividad[];
    total: number;
  };
}

export interface ActividadFormDataResponse {
  success: boolean;
  message: string;
  data: ActividadFormData;
}

export interface GrupoCategoriaResponse {
  success: boolean;
  message: string;
  data: GrupoCategoria;
}

export interface GrupoCategoriaListResponse {
  success: boolean;
  message: string;
  data: {
    grupos_categorias: GrupoCategoria[];
    total: number;
  };
}

export interface EquipoResponse {
  success: boolean;
  message: string;
  data: Equipo;
}

export interface EquipoListResponse {
  success: boolean;
  message: string;
  data: {
    equipos: Equipo[];
    total: number;
  };
}

export interface CriterioResponse {
  success: boolean;
  message: string;
  data: CriterioEvaluacion;
}

export interface HorarioResponse {
  success: boolean;
  message: string;
  data: HorarioEntrenamiento;
}

// Helper: wizard state
export interface WizardGrupo {
  id?: number | null;
  equipo_id?: number | null;
  nombre: string;
  descripcion: string;
  edad_min: number | null;
  edad_max: number | null;
  tiene_cupo: boolean;
  cupo_maximo: number | null;
  instructor_id: number | null;
  costo_interno: number | null;   // FK → users.id (is_instructor=1)
  is_active?: boolean;
  advancedOpen?: boolean;
  equipos: WizardEquipo[];        // interno: se crea equipo 'General' al guardar
  horarios: WizardHorario[];
}

export interface WizardEquipo {
  id?: number | null;
  nombre: string;
  color: string;
  coach_id: number | null;
}

export interface WizardHorario {
  id?: number | null;
  dia_semana: number;              // 1–7
  hora_inicio: string;
  hora_fin: string;
  lugar: string | null;            // texto libre (opcional)
  profesor_id: number | null;
  costo_interno: number | null;
  area_id: number | null;          // FK → areas.id (solo áreas con layout mapeado)
  is_active?: boolean;
  motivo_cancelacion?: string | null;
  proxima_fecha?: string | null;
  inscritos_sesion?: number;
  lugares_ocupados?: string[];
}

export interface WizardCriterio {
  id?: number | null;
  nombre: string;
  descripcion: string;
  escala_min: number;
  escala_max: number;
}
