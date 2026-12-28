import {
  Component,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  ElementRef,
  Input,
  Output,
  EventEmitter,
  OnInit,
  OnDestroy,
  DoCheck,
  signal,
  viewChild,
  inject,
  computed,
  HostListener
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { NgSelectModule } from '@ng-select/ng-select';
import { FormsModule } from '@angular/forms';
import { ImageCropperComponent, ImageCroppedEvent } from 'ngx-image-cropper';
import { firstValueFrom, forkJoin, of } from 'rxjs';
import Swal from 'sweetalert2';
import { ActividadService } from '../../../../services/deportivo/actividad.service';
import { AuthService } from '../../../../services/auth.service';
import {
  Actividad,
  ActividadPlan,
  ActividadFormData,
  AreaMapeada,
  WizardGrupo,
  WizardCriterio,
} from '../../../../models/deportivo/actividad.model';
import { Time24InputComponent, normalizeTime24 } from '../shared/time-24-input.component';

// ── Constantes ──────────────────────────────────────────────────────────────────
const DIAS: { num: number; label: string }[] = [
  { num: 1, label: 'Lu' },
  { num: 2, label: 'Ma' },
  { num: 3, label: 'Mi' },
  { num: 4, label: 'Ju' },
  { num: 5, label: 'Vi' },
  { num: 6, label: 'Sá' },
  { num: 7, label: 'Do' },
];

const EMOJIS = [
  '⚽','🏀','🏈','⚾','🎾','🏐','🏉','🎱','🏓','🏸',
  '🥊','🏊','🤸','🧘','🏋️','🚴','⛷️','🏄','🎯','🎭',
  '🎨','🎵','🎸','🎹','🎺','💃','🥋','🏹','🎿','🥅',
];

const COLORES = [
  '#6366f1','#8b5cf6','#ec4899','#ef4444','#f97316',
  '#eab308','#22c55e','#14b8a6','#3b82f6','#06b6d4',
  '#64748b','#1f2937',
];

const TIPOS = ['deporte_equipo','deporte_individual','arte','otro'];

// ── Interfaces locales ──────────────────────────────────────────────────────────
interface Step { id: number; label: string; icon: string; }

const STEPS: Step[] = [
  { id: 1, label: 'General',     icon: 'bi-info-circle' },
  { id: 2, label: 'Operación',   icon: 'bi-gear' },
  { id: 3, label: 'Clases',      icon: 'bi-people' },
  { id: 4, label: 'Horarios',    icon: 'bi-clock' },
  { id: 5, label: 'Evaluación',  icon: 'bi-star' },
  { id: 6, label: 'Resumen',     icon: 'bi-check-circle' },
];

@Component({
  selector: 'app-actividad-wizard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, NgSelectModule, ImageCropperComponent, Time24InputComponent],
  templateUrl: './actividad-wizard.html',
  styleUrl: './actividad-wizard.scss',
})
export class ActividadWizardComponent implements OnInit, OnDestroy, DoCheck {
  @Input() editActividad: Actividad | null = null;
  @Input() allActividades: Actividad[] = [];
  @Output() saved     = new EventEmitter<string>();
  @Output() silentlySaved = new EventEmitter<void>();
  @Output() cancelled = new EventEmitter<void>();

  readonly wizardCropDialog = viewChild<ElementRef<HTMLDialogElement>>('wizardCropDialog');

  private svc  = inject(ActividadService);
  private auth = inject(AuthService);
  private cdr  = inject(ChangeDetectorRef);

  // ── Constantes expuestas a template ─────────────────────────────────────────
  readonly steps   = STEPS;
  readonly emojis  = EMOJIS;
  readonly colores = COLORES;
  readonly tipos   = TIPOS;
  readonly dias    = DIAS;

  // ── Estado del wizard ───────────────────────────────────────────────────────
  currentStep  = signal(1);
  saving       = signal(false);
  error        = signal<string | null>(null);
  formData     = signal<ActividadFormData | null>(null);
  /** Datos completos cargados desde la API al abrir en modo edición */
  originalActividad = signal<Actividad | null>(null);
  loadingDetail     = signal(false);

  // ── Paso 1: Identidad ───────────────────────────────────────────────────────
  club_id: number | null = null;
  nombre          = '';
  descripcion     = '';
  icono           = '⚽';
  color           = '#6366f1';
  tipo            = 'deporte_equipo';
  modo_mensajeria: 'bidireccional' | 'solo_respuesta' | 'solo_lectura' = 'bidireccional';
  tiene_costo     = false;
  elegible_para_socios = true;
  fecha_inicio    = '';
  fecha_fin       = '';
  monto: number | null = null;
  planes = signal<ActividadPlan[]>([]);
  costo_interno: number | null = null;
  profesor_id: number | null = null;

  // ── Banner Vertical (9:16) en el Wizard ─────────────────────────────────────
  existingBannerUrl       = signal<string | null>(null);
  pendingBannerPreviewUrl = signal<string | null>(null);
  pendingBannerDelete     = signal(false);
  bannerDragOver          = signal(false);
  bannerCropSourceUrl     = signal<string | null>(null);
  bannerError             = signal<string | null>(null);

  private pendingBannerFile: File | null = null;
  private bannerCroppedBlob: Blob | null = null;

  readonly effectiveBannerPreview = computed(() => {
    const pending = this.pendingBannerPreviewUrl();
    if (pending) return pending;
    if (this.pendingBannerDelete()) return null;
    return this.svc.resolveImageUrl(this.existingBannerUrl());
  });

  get hoyISO(): string {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  get canManageCostos(): boolean {
    return this.auth.hasPermission('actividades.lista', 'gestionar_costos_actividades');
  }

  get canManagePlanesSocios(): boolean {
    return this.auth.hasPermission('actividades.lista', 'gestionar_planes_socios_actividades');
  }

  addPlan(): void {
    if (!this.canManagePlanesSocios) return;
    this.planes.update(list => [
      ...list,
      {
        nombre: '',
        descripcion: '',
        num_clases: null,
        vigencia_dias: null,
        monto: this.monto ?? null,
      },
    ]);
  }

  addPresetPlan(preset: 'clase' | 'paquete5' | 'mes1' | 'mes3'): void {
    if (!this.canManagePlanesSocios) return;
    const base = this.monto && this.monto > 0 ? this.monto : 180;
    const presets: Record<string, ActividadPlan> = {
      clase: {
        nombre: 'Una clase',
        descripcion: 'Pase por sesión individual',
        num_clases: 1,
        vigencia_dias: 1,
        monto: base,
      },
      paquete5: {
        nombre: 'Paquete 5 clases',
        descripcion: 'Vigencia de 30 días',
        num_clases: 5,
        vigencia_dias: 30,
        monto: Math.round(base * 4.5),
      },
      mes1: {
        nombre: 'Plan 1 mes',
        descripcion: 'Acceso mensual a la actividad',
        num_clases: null,
        vigencia_dias: 30,
        monto: Math.round(base * 7),
      },
      mes3: {
        nombre: 'Plan 3 meses',
        descripcion: 'Plan trimestral preferencial',
        num_clases: null,
        vigencia_dias: 90,
        monto: Math.round(base * 18),
      },
    };
    const item = presets[preset];
    if (!item) return;
    this.planes.update(list => [...list, { ...item }]);
  }

  removePlan(index: number): void {
    if (!this.canManagePlanesSocios) return;
    this.planes.update(list => list.filter((_, i) => i !== index));
  }

  touchPlanes(): void {
    this.planes.update(list => list.map(p => ({ ...p })));
  }

  get canManageHorarios(): boolean {
    return (
      this.auth.hasPermission('actividades.lista', 'gestionar_horarios_actividades') ||
      this.auth.hasPermission('actividades.lista', 'update') ||
      this.auth.hasPermission('actividades.lista', 'create') ||
      this.auth.hasPermission('actividades.equipos', 'update')
    );
  }

  get originalFechaInicio(): string {
    return (this.originalActividad()?.fecha_inicio || this.editActividad?.fecha_inicio || '').substring(0, 10);
  }

  get isFechaInicioBloqueada(): boolean {
    if (!this.isEditing()) return false;
    const orig = this.originalFechaInicio;
    return !!orig && orig < this.hoyISO;
  }

  setFechaInicioHoy(): void {
    if (this.isFechaInicioBloqueada) return;
    this.fecha_inicio = this.hoyISO;
    if (this.fecha_fin && this.fecha_fin < this.fecha_inicio) {
      this.fecha_fin = '';
    }
  }

  onFechaInicioChange(val: string): void {
    this.fecha_inicio = val;
    if (this.fecha_fin && val && this.fecha_fin < val) {
      this.fecha_fin = '';
    }
  }

  // ── Paso 2: Grupos ──────────────────────────────────────────────────────────
  grupos = signal<WizardGrupo[]>([]);
  nuevoGrupoNombre = '';
  nuevoGrupoInstructorId: number | null = null;
  activeGrupoIndex = signal(0);

  // ── Paso 3: Horarios — se editan por grupo ──────────────────────────────────
  // horarios están dentro de cada grupo.horarios

  // Estado del panel de réplica de horarios
  replicandoDia    = signal<{ grupoIdx: number; dia: number } | null>(null);
  diasParaReplicar = signal<number[]>([]);

  // ── Paso 4: Criterios ───────────────────────────────────────────────────────
  criterios        = signal<WizardCriterio[]>([]);
  nuevoCriterioNombre = '';

  // ── Computed ────────────────────────────────────────────────────────────────
  progressPct = computed(() => ((this.currentStep() - 1) / (STEPS.length - 1)) * 100);
  isEditing   = computed(() => this.editActividad !== null);


  // ── Detección de cambios sin guardar ────────────────────────────────────────
  savedStateHash = '';
  hasUnsavedChanges = signal(false);

  getHash(): string {
    return JSON.stringify({
      club_id: this.club_id,
      nombre: this.nombre,
      descripcion: this.descripcion,
      icono: this.icono,
      color: this.color,
      banner: this.pendingBannerPreviewUrl() || (this.pendingBannerDelete() ? '__deleted__' : (this.existingBannerUrl() ?? '')),
      tipo: this.tipo,
      modo_mensajeria: this.modo_mensajeria,
      tiene_costo: this.tiene_costo,
      elegible_para_socios: this.elegible_para_socios,
      fecha_inicio: this.fecha_inicio,
      fecha_fin: this.fecha_fin,
      monto: this.monto,
      planes: this.planes(),
      grupos: this.grupos().map(({ advancedOpen, ...rest }) => rest),
      criterios: this.criterios()
    });
  }

  ngDoCheck(): void {
    if (this.isEditing() && this.savedStateHash) {
      const currentHash = this.getHash();
      this.hasUnsavedChanges.set(currentHash !== this.savedStateHash);
    }
  }


  revertChanges(): void {
    if (this.originalActividad()) {
      this.patchFromEdit(this.originalActividad()!);
      this.hasUnsavedChanges.set(false);
      this.savedStateHash = this.getHash();
    }
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────────


  ngOnInit(): void {
    document.body.style.overflow = 'hidden';
    this.loadingDetail.set(true);

    const formData$ = this.svc.getFormData();
    const detail$   = this.editActividad
      ? this.svc.getById(this.editActividad.id)
      : of(null);

    forkJoin([formData$, detail$]).subscribe({
      next: ([fdRes, detailRes]) => {
        this.formData.set(fdRes.data);
        if (detailRes) {
          this.originalActividad.set(detailRes.data);
          this.patchFromEdit(detailRes.data);
          // Wait a tick for signals to propagate before hashing
          setTimeout(() => { this.savedStateHash = this.getHash(); this.hasUnsavedChanges.set(false); }, 0);
        } else {
          setTimeout(() => { this.savedStateHash = this.getHash(); this.hasUnsavedChanges.set(false); }, 0);
        }
        this.loadingDetail.set(false);
      },
      error: () => {
        // Fallback parcial: al menos intentar parchear con datos básicos
        if (this.editActividad) this.patchFromEdit(this.editActividad);
        this.loadingDetail.set(false);
      },
    });
  }

  ngOnDestroy(): void {
    this.revokePendingBannerPreview();
    this.revokeBannerCropUrl();
  }

  private patchFromEdit(act: Actividad): void {
    this.club_id         = act.club_id;
    this.nombre          = act.nombre;
    this.descripcion     = act.descripcion ?? '';
    this.icono           = act.icono ?? '⚽';
    this.color           = act.color ?? '#6366f1';
    this.tipo            = act.tipo ?? 'deporte_equipo';
    this.modo_mensajeria = act.modo_mensajeria ?? 'bidireccional';
    this.tiene_costo     = act.tiene_costo ?? false;
    this.elegible_para_socios = act.elegible_para_socios !== false;
    this.fecha_inicio    = (act.fecha_inicio ?? '').substring(0, 10);
    this.fecha_fin       = (act.fecha_fin    ?? '').substring(0, 10);
    this.monto           = act.monto        ?? null;
    this.planes.set(
      (act.planes ?? []).map((p, idx) => ({
        id: p.id,
        nombre: p.nombre ?? '',
        descripcion: p.descripcion ?? '',
        num_clases: p.num_clases ?? null,
        vigencia_dias: p.vigencia_dias ?? null,
        monto: p.monto ?? null,
        orden: p.orden ?? idx,
      }))
    );

    this.revokePendingBannerPreview();
    this.pendingBannerFile = null;
    this.pendingBannerDelete.set(false);
    this.bannerError.set(null);
    this.existingBannerUrl.set(act.banner_url ?? null);

    const grupos: WizardGrupo[] = (act.grupos_categorias ?? []).map((g, idx) => {
      const instructorId = g.equipos?.[0]?.coach_id ?? null;
      const rawNombre = (g.nombre ?? '').trim();
      const instName = instructorId ? this.getInstructorName(instructorId).trim() : '';
      const normRaw = this.normalizeComparable(rawNombre);
      const normInst = this.normalizeComparable(instName);
      const isAutoName =
        !normRaw ||
        normRaw === 'general' ||
        /^clase\s+\d+$/i.test(normRaw) ||
        (!!normInst && normRaw === normInst);

      return {
        id:            g.id ?? null,
        equipo_id:     g.equipos?.[0]?.id ?? null,
        nombre:        rawNombre || (instName || `Clase ${idx + 1}`),
        descripcion:   g.descripcion ?? '',
        edad_min:      g.edad_min ?? null,
        edad_max:      g.edad_max ?? null,
        tiene_cupo:    g.tiene_cupo ?? false,
        cupo_maximo:   g.cupo_maximo ?? null,
        instructor_id: instructorId,
        costo_interno: act.costo_interno ?? g.equipos?.[0]?.horarios?.[0]?.costo_interno ?? null,
        is_active:     g.is_active !== false,
        advancedOpen:  false,
        equipos: [],  // no se muestran en el wizard; se sincronizan en el backend al guardar
        // Los horarios se toman del primer equipo
        horarios: (g.equipos?.[0]?.horarios ?? []).map(h => ({
          id:          h.id ?? null,
          dia_semana:  h.dia_semana,
          hora_inicio: (h.hora_inicio ?? '08:00:00').substring(0, 5),
          hora_fin:    (h.hora_fin ?? '09:00:00').substring(0, 5),
          lugar:       h.lugar ?? null,
          area_id:     h.area_id ?? null,
          profesor_id: h.profesor_id ?? g.equipos?.[0]?.coach_id ?? null,
          costo_interno: h.costo_interno ?? null,
          is_active:   h.is_active !== false,
          motivo_cancelacion: h.motivo_cancelacion ?? null,
          proxima_fecha: h.proxima_fecha ?? null,
          inscritos_sesion: h.inscritos_sesion ?? 0,
          lugares_ocupados: h.lugares_ocupados ?? [],
        })),
      };
    });
    this.grupos.set(grupos);

    const criterios: WizardCriterio[] = (act.criterios_evaluacion ?? []).map(c => ({
      id:          c.id ?? null,
      nombre:      c.nombre,
      descripcion: c.descripcion ?? '',
      escala_min:  c.escala_min ?? 1,
      escala_max:  c.escala_max ?? 5,
    }));
    this.criterios.set(criterios);
  }

  // ── Navegación ───────────────────────────────────────────────────────────────
  goTo(step: number): void {
    if (step < 1 || step > STEPS.length) return;
    if (step > this.currentStep()) {
      for (let s = this.currentStep(); s < step; s++) {
        if (!this.validateStep(s)) {
          this.currentStep.set(s);
          return;
        }
      }
    }
    this.currentStep.set(step);
    this.error.set(null);
  }

  next(): void  { this.goTo(this.currentStep() + 1); }
  prev(): void  { this.goTo(this.currentStep() - 1); }

  timeToMinutes(timeStr: string): number {
    if (!timeStr) return 0;
    const parts = timeStr.split(':');
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1] || '0', 10);
  }

  formatHora(hora: string | number): string {
    if (hora === null || hora === undefined || hora === '') return '';
    let h = 0;
    let m = '00';
    if (typeof hora === 'number') {
      h = ((hora % 24) + 24) % 24;
    } else {
      const parts = String(hora).split(':');
      h = parseInt(parts[0], 10);
      m = (parts[1] || '00').substring(0, 2).padStart(2, '0');
    }
    if (isNaN(h)) return String(hora);
    return `${String(h).padStart(2, '0')}:${m}`;
  }

  getHorarioConflict(grupoIdx: number, horarioIdx: number): string | null {
    const g = this.grupos()[grupoIdx];
    if (!g) return null;
    const h = g.horarios[horarioIdx];
    if (!h || h.is_active === false || !h.hora_inicio || !h.hora_fin) return null;

    const sA = this.timeToMinutes(h.hora_inicio);
    const eA = this.timeToMinutes(h.hora_fin);
    if (eA <= sA) {
      return 'La hora de fin debe ser posterior a la de inicio.';
    }

    const profId = h.profesor_id || g.instructor_id || this.profesor_id || null;
    if (!profId) return null;

    const profName = this.getInstructorName(Number(profId));
    const diaNombre = this.getDiaNombre(Number(h.dia_semana));

    // 1. Validar contra otros horarios dentro del mismo wizard
    for (let gi = 0; gi < this.grupos().length; gi++) {
      const otherG = this.grupos()[gi];
      for (let hi = 0; hi < otherG.horarios.length; hi++) {
        if (gi === grupoIdx && hi === horarioIdx) continue;
        const otherH = otherG.horarios[hi];
        if (otherH.is_active === false || Number(otherH.dia_semana) !== Number(h.dia_semana)) continue;

        const otherProfId = otherH.profesor_id || otherG.instructor_id || this.profesor_id || null;
        if (!otherProfId || Number(otherProfId) !== Number(profId)) continue;

        const sB = this.timeToMinutes(otherH.hora_inicio);
        const eB = this.timeToMinutes(otherH.hora_fin);

        if (sA < eB && sB < eA) {
          const targetGrp = otherG.nombre ? `la clase "${otherG.nombre}"` : 'otro horario';
          return `Empalme: ${profName} ya tiene horario en ${targetGrp} (${diaNombre} ${this.formatHora(otherH.hora_inicio)} - ${this.formatHora(otherH.hora_fin)}).`;
        }
      }
    }

    // 2. Validar contra otras actividades existentes
    if (this.allActividades && this.allActividades.length > 0) {
      for (const act of this.allActividades) {
        if (this.isEditing() && Number(act.id) === Number(this.editActividad?.id)) continue;
        if (act.is_active === false || !act.grupos_categorias) continue;

        for (const gc of act.grupos_categorias) {
          if (gc.is_active === false || !gc.equipos) continue;
          for (const eq of gc.equipos) {
            if (eq.is_active === false || !eq.horarios) continue;
            for (const extH of eq.horarios) {
              if (extH.is_active === false || Number(extH.dia_semana) !== Number(h.dia_semana)) continue;

              const extProfId = extH.profesor_id || eq.coach_id || null;
              if (!extProfId || Number(extProfId) !== Number(profId)) continue;

              const sB = this.timeToMinutes(extH.hora_inicio);
              const eB = this.timeToMinutes(extH.hora_fin);

              if (sA < eB && sB < eA) {
                const hIni = this.formatHora(extH.hora_inicio);
                const hFin = this.formatHora(extH.hora_fin);
                const grp = gc.nombre && gc.nombre !== 'General' ? ` (${gc.nombre})` : '';
                return `Empalme: ${profName} ya tiene la clase "${act.nombre}"${grp} los ${diaNombre} de ${hIni} a ${hFin}.`;
              }
            }
          }
        }
      }
    }

    return null;
  }

  findAnyInvalidTimeRange(): string | null {
    for (let gi = 0; gi < this.grupos().length; gi++) {
      const g = this.grupos()[gi];
      for (let hi = 0; hi < g.horarios.length; hi++) {
        const h = g.horarios[hi];
        if (!h || h.is_active === false || !h.hora_inicio || !h.hora_fin) continue;
        const sA = this.timeToMinutes(h.hora_inicio);
        const eA = this.timeToMinutes(h.hora_fin);
        if (eA <= sA) {
          const grpLabel = g.nombre ? ` en la clase "${g.nombre}"` : '';
          return `La hora de fin debe ser posterior a la de inicio${grpLabel}.`;
        }
      }
    }
    return null;
  }

  findAnyHorarioConflict(): string | null {
    for (let gi = 0; gi < this.grupos().length; gi++) {
      const g = this.grupos()[gi];
      for (let hi = 0; hi < g.horarios.length; hi++) {
        const conflict = this.getHorarioConflict(gi, hi);
        if (conflict) return conflict;
      }
    }
    return null;
  }

  private validateStep(step: number): boolean {
    const hoy = this.hoyISO;

    if (step === 1) {
      if (!this.club_id) {
        this.error.set('Debes seleccionar un club o sede.');
        return false;
      }
      if (!this.nombre.trim()) {
        this.error.set('El nombre de la actividad es obligatorio.');
        return false;
      }
      if (!this.fecha_inicio) {
        this.error.set('La fecha de inicio de la actividad es obligatoria.');
        return false;
      }

      const fIni = this.fecha_inicio.substring(0, 10);
      const origIni = this.originalFechaInicio;

      if (this.isEditing()) {
        if (origIni && origIni < hoy && fIni !== origIni) {
          this.error.set('No se puede cambiar la fecha de inicio de una actividad cuya fecha es anterior al día de hoy.');
          return false;
        }
        if ((!origIni || origIni >= hoy || fIni !== origIni) && fIni < hoy) {
          this.error.set('La fecha de inicio no puede ser anterior al día de hoy.');
          return false;
        }
      } else {
        if (fIni < hoy) {
          this.error.set('La fecha de inicio no puede ser anterior al día de hoy.');
          return false;
        }
      }

      if (this.fecha_fin) {
        const fFin = this.fecha_fin.substring(0, 10);
        if (fFin < fIni) {
          this.error.set('La fecha final no puede ser anterior a la fecha inicial.');
          return false;
        }
      }

      if (this.tiene_costo) {
        for (let pi = 0; pi < this.planes().length; pi++) {
          const pl = this.planes()[pi];
          if (!pl.nombre || !pl.nombre.trim()) {
            this.error.set(`El plan #${pi + 1} debe tener un nombre (ej. "Plan 1 mes" o "Una clase").`);
            return false;
          }
          if (!pl.monto || Number(pl.monto) <= 0) {
            this.error.set(`El plan "${pl.nombre}" debe tener un monto mayor a 0.`);
            return false;
          }
        }
        if ((!this.monto || this.monto <= 0) && this.planes().length > 0) {
          this.monto = Number(this.planes()[0].monto);
        }
        if (!this.monto || this.monto <= 0) {
          this.error.set('Debes ingresar un monto base a cobrar mayor a 0.');
          return false;
        }
      }
    }

    if (step === 3) {
      // Asegurar que toda clase sin nombre personalizado tome el nombre del instructor o "Clase N"
      let needsSync = false;
      const normalized = this.grupos().map((g, idx) => {
        if (!g.nombre || !g.nombre.trim()) {
          needsSync = true;
          return { ...g, nombre: this.getDefaultGrupoNombre(g.instructor_id, idx) };
        }
        return g;
      });
      if (needsSync) {
        this.grupos.set(normalized);
      }
      for (const g of this.grupos()) {
        if (g.edad_min !== null && g.edad_max !== null && Number(g.edad_max) < Number(g.edad_min)) {
          this.error.set(`En la clase "${g.nombre}", la edad máxima no puede ser menor que la edad mínima.`);
          return false;
        }
        if (g.tiene_cupo && (!g.cupo_maximo || Number(g.cupo_maximo) <= 0)) {
          this.error.set(`En la clase "${g.nombre}", debes ingresar un cupo máximo mayor a 0.`);
          return false;
        }
      }
    }

    if (step === 4) {
      const invalidTime = this.findAnyInvalidTimeRange();
      if (invalidTime) {
        this.error.set(invalidTime);
        Swal.fire({
          icon: 'warning',
          title: 'Horario inválido',
          text: invalidTime,
          confirmButtonText: 'Entendido'
        });
        return false;
      }
    }

    if (step === 5) {
      for (const c of this.criterios()) {
        if (!c.nombre || !c.nombre.trim()) {
          this.error.set('Todos los criterios de evaluación deben tener un nombre.');
          return false;
        }
        if (c.escala_max !== null && c.escala_min !== null && Number(c.escala_max) <= Number(c.escala_min)) {
          this.error.set(`En el criterio "${c.nombre}", la escala máxima debe ser mayor a la escala mínima.`);
          return false;
        }
      }
    }

    return true;
  }

  private validateCurrentStep(): boolean {
    return this.validateStep(this.currentStep());
  }

  private validateAllSteps(): boolean {
    for (const s of [1, 3, 4, 5]) {
      if (!this.validateStep(s)) {
        return false;
      }
    }
    return true;
  }

  // ── Paso 2: Grupos ───────────────────────────────────────────────────────────
  private normalizeComparable(value: string | null | undefined): string {
    return (value ?? '')
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  getDefaultGrupoNombre(instructorId: number | null, index: number): string {
    if (instructorId) {
      return this.getInstructorName(instructorId).substring(0, 100);
    }
    return `Clase ${index + 1}`;
  }

  private isAutoGeneratedGrupoNombre(nombre: string, prevInstructorId: number | null): boolean {
    const norm = this.normalizeComparable(nombre);
    if (!norm) return true;
    if (norm === 'general') return true;
    if (/^clase\s+\d+$/i.test(norm)) return true;
    if (prevInstructorId) {
      const prevInstNorm = this.normalizeComparable(this.getInstructorName(prevInstructorId));
      if (prevInstNorm && norm === prevInstNorm) {
        return true;
      }
    }
    return false;
  }

  isGrupoNameEqualToInstructor(g: WizardGrupo): boolean {
    if (!g.instructor_id) return false;
    const instNorm = this.normalizeComparable(this.getInstructorName(g.instructor_id));
    return !!instNorm && this.normalizeComparable(g.nombre) === instNorm;
  }

  hasCustomGrupoNombre(g: WizardGrupo): boolean {
    return !this.isAutoGeneratedGrupoNombre(g.nombre, g.instructor_id);
  }

  hasGrupoAdvancedBadge(g: WizardGrupo): boolean {
    return (
      this.hasCustomGrupoNombre(g) ||
      !!(g.descripcion && g.descripcion.trim()) ||
      (g.edad_min !== null && g.edad_min !== undefined) ||
      (g.edad_max !== null && g.edad_max !== undefined)
    );
  }

  toggleGrupoAdvanced(grupoIdx: number): void {
    this.grupos.update(list =>
      list.map((item, idx) => (idx === grupoIdx ? { ...item, advancedOpen: !item.advancedOpen } : item))
    );
  }

  openGrupoHorarios(grupoIdx: number): void {
    this.activeGrupoIndex.set(grupoIdx);
    this.goTo(4);
  }

  ensureGrupoNombreFallback(grupoIdx: number): void {
    const g = this.grupos()[grupoIdx];
    if (!g || (g.nombre && g.nombre.trim())) return;
    this.grupos.update(list => {
      const copy = list.map(item => ({ ...item }));
      copy[grupoIdx].nombre = this.getDefaultGrupoNombre(copy[grupoIdx].instructor_id, grupoIdx);
      return copy;
    });
  }

  addGrupo(): void {
    const nextIdx = this.grupos().length;
    const instructorId = this.nuevoGrupoInstructorId;
    const nombre = this.nuevoGrupoNombre.trim() || this.getDefaultGrupoNombre(instructorId, nextIdx);
    const existingWithSameProf = instructorId
      ? this.grupos().find(item => Number(item.instructor_id || 0) === Number(instructorId) && item.costo_interno !== null)
      : null;

    this.grupos.update(list => [
      ...list,
      {
        nombre,
        descripcion: '',
        edad_min: null,
        edad_max: null,
        tiene_cupo: false,
        cupo_maximo: null,
        instructor_id: instructorId,
        costo_interno: existingWithSameProf ? existingWithSameProf.costo_interno : null,
        advancedOpen: false,
        equipos: [],
        horarios: [],
      },
    ]);
    this.nuevoGrupoNombre = '';
    this.nuevoGrupoInstructorId = null;
    this.activeGrupoIndex.set(this.grupos().length - 1);
  }

  removeGrupo(idx: number): void {
    this.grupos.update(list => list.filter((_, i) => i !== idx));
    if (this.activeGrupoIndex() >= this.grupos().length) {
      this.activeGrupoIndex.set(Math.max(0, this.grupos().length - 1));
    }
  }

  toggleGrupoCupo(grupoIdx: number, value: boolean): void {
    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g }));
      copy[grupoIdx].tiene_cupo  = value;
      if (!value) copy[grupoIdx].cupo_maximo = null;
      return copy;
    });
  }

  setGrupoCupoMaximo(grupoIdx: number, value: number | null): void {
    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g }));
      copy[grupoIdx].cupo_maximo = value;
      return copy;
    });
  }

  setGrupoCosto(grupoIdx: number, value: number | null): void {
    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g, horarios: g.horarios.map(h => ({ ...h })) }));
      const profId = Number(copy[grupoIdx].instructor_id || 0);
      copy[grupoIdx].costo_interno = value;
      copy[grupoIdx].horarios = copy[grupoIdx].horarios.map(h => ({ ...h, costo_interno: value }));
      if (profId > 0) {
        for (const grp of copy) {
          if (Number(grp.instructor_id || 0) === profId) {
            grp.costo_interno = value;
          }
          for (const item of grp.horarios) {
            if (Number(item.profesor_id || grp.instructor_id || 0) === profId) {
              item.costo_interno = value;
            }
          }
        }
      }
      return copy;
    });
  }

  setGrupoInstructor(grupoIdx: number, value: number | null): void {
    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g, horarios: [...g.horarios] }));
      const target = copy[grupoIdx];
      if (!target) return copy;
      const prevInstructorId = target.instructor_id;
      const shouldUpdateNombre = this.isAutoGeneratedGrupoNombre(target.nombre, prevInstructorId);

      target.instructor_id = value;
      if (shouldUpdateNombre) {
        target.nombre = this.getDefaultGrupoNombre(value, grupoIdx);
      }
      if (value && target.costo_interno === null) {
        const existingWithSameProf = copy.find(
          (item, idx) => idx !== grupoIdx && Number(item.instructor_id || 0) === Number(value) && item.costo_interno !== null
        );
        if (existingWithSameProf) {
          target.costo_interno = existingWithSameProf.costo_interno;
        }
      }
      target.horarios = target.horarios.map(h => ({
        ...h,
        profesor_id: value,
        costo_interno: target.costo_interno ?? h.costo_interno,
      }));
      return copy;
    });
  }

  // ── Paso 3: Horarios ─────────────────────────────────────────────────────────
  private resolveDefaultHorarioUbicacion(list: WizardGrupo[], grupoIdx: number): { area_id: number | null; lugar: string | null } {
    const grp = list[grupoIdx];
    if (grp) {
      const grpWithArea = grp.horarios.find(h => h.is_active !== false && h.area_id);
      if (grpWithArea) {
        return { area_id: Number(grpWithArea.area_id), lugar: grpWithArea.lugar ?? null };
      }
      const grpWithLugar = grp.horarios.find(h => h.is_active !== false && h.lugar && h.lugar.trim());
      if (grpWithLugar) {
        return { area_id: null, lugar: grpWithLugar.lugar };
      }
    }
    const seenAreas = new Map<number, string | null>();
    for (const g of list) {
      for (const h of (g.horarios ?? [])) {
        if (h.is_active !== false && h.area_id) {
          const aid = Number(h.area_id);
          if (!seenAreas.has(aid)) {
            seenAreas.set(aid, h.lugar ?? null);
          }
        }
      }
    }
    if (seenAreas.size === 1) {
      const [[onlyAreaId, onlyLugar]] = Array.from(seenAreas.entries());
      return { area_id: onlyAreaId, lugar: onlyLugar };
    }
    return { area_id: null, lugar: null };
  }

  toggleDia(grupoIdx: number, dia: number): void {
    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g, horarios: [...g.horarios] }));
      const horarios = copy[grupoIdx].horarios;
      const existing = horarios.some(h => h.dia_semana === dia);
      if (existing) {
        copy[grupoIdx].horarios = horarios.filter(h => h.dia_semana !== dia);
      } else {
        const defUbic = this.resolveDefaultHorarioUbicacion(copy, grupoIdx);
        horarios.push({
          dia_semana: dia,
          hora_inicio: '08:00',
          hora_fin: '09:00',
          lugar: defUbic.lugar,
          area_id: defUbic.area_id,
          profesor_id: copy[grupoIdx].instructor_id,
          costo_interno: copy[grupoIdx].costo_interno,
        });
        copy[grupoIdx].horarios.sort((a,b) => a.dia_semana - b.dia_semana);
      }
      return copy;
    });
  }

  addHorarioOnly(grupoIdx: number, dia: number): void {
    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g, horarios: [...g.horarios] }));
      const defUbic = this.resolveDefaultHorarioUbicacion(copy, grupoIdx);
      copy[grupoIdx].horarios.push({
        dia_semana: dia,
        hora_inicio: '08:00',
        hora_fin: '09:00',
        lugar: defUbic.lugar,
        area_id: defUbic.area_id,
        profesor_id: copy[grupoIdx].instructor_id,
        costo_interno: copy[grupoIdx].costo_interno,
      });
      copy[grupoIdx].horarios.sort((a,b) => a.dia_semana - b.dia_semana);
      return copy;
    });
  }

  




  removeHorario(grupoIdx: number, index: number): void {
    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g, horarios: [...g.horarios] }));
      copy[grupoIdx].horarios.splice(index, 1);
      return copy;
    });
  }

  isDiaSelected(grupoIdx: number, dia: number): boolean {
    return this.grupos()[grupoIdx]?.horarios.some(h => h.dia_semana === dia) ?? false;
  }

  getHorario(grupoIdx: number, dia: number) {
    return this.grupos()[grupoIdx]?.horarios.find(h => h.dia_semana === dia);
  }

  getMotivosCancelacionGrouped(): { categoria: string; items: string[] }[] {
    const catalogo = this.formData()?.motivos_cancelacion;
    if (catalogo && catalogo.length > 0) {
      const map = new Map<string, string[]>();
      for (const item of catalogo) {
        const cat = item.categoria || 'General';
        if (!map.has(cat)) map.set(cat, []);
        map.get(cat)!.push(item.nombre);
      }
      return Array.from(map.entries()).map(([categoria, items]) => ({ categoria, items }));
    }
    return [
      {
        categoria: 'Cancelación',
        items: ['Motivos de lluvia', 'Mantenimiento de instalaciones', 'Cancelación'],
      },
      {
        categoria: 'Modificación',
        items: ['Cambio de Ubicación', 'Cambio de Instructor', 'Cambio de Horario'],
      },
    ];
  }

  private getMotivoIcon(nombre: string, categoria: string): string {
    const n = nombre.toLowerCase();
    if (n.includes('lluvia') || n.includes('clima')) return 'bi-cloud-rain-fill';
    if (n.includes('mantenimiento') || n.includes('instalacion')) return 'bi-tools';
    if (n.includes('ubicaci') || n.includes('área') || n.includes('area')) return 'bi-geo-alt-fill';
    if (n.includes('instructor') || n.includes('profesor')) return 'bi-person-badge-fill';
    if (n.includes('horario') || n.includes('hora')) return 'bi-clock-history';
    if (categoria.toLowerCase().includes('modific')) return 'bi-arrow-repeat';
    return 'bi-x-octagon-fill';
  }

  private getModificationType(nombre: string, categoria: string): 'ubicacion' | 'instructor' | 'horario' | null {
    const n = nombre.toLowerCase();
    if (n.includes('ubicaci') || n.includes('área') || n.includes('area') || n.includes('lugar') || n.includes('salón') || n.includes('salon')) {
      return 'ubicacion';
    }
    if (n.includes('instructor') || n.includes('profesor') || n.includes('coach')) {
      return 'instructor';
    }
    if (n.includes('horario') || n.includes('hora') || n.includes('día') || n.includes('dia')) {
      return 'horario';
    }
    return null;
  }

  async promptMotivoCancelacion(currentHorario?: {
    dia_semana: number;
    hora_inicio: string;
    hora_fin: string;
    area_id?: number | null;
    lugar?: string | null;
    profesor_id?: number | null;
  }): Promise<{
    motivo: string;
    modType: 'ubicacion' | 'instructor' | 'horario' | null;
    newSchedule?: {
      dia_semana: number;
      hora_inicio: string;
      hora_fin: string;
      area_id: number | null;
      lugar: string | null;
      profesor_id: number | null;
    };
  } | null> {
    const groups = this.getMotivosCancelacionGrouped();
    let selectedValue = '';
    let selectedModType: 'ubicacion' | 'instructor' | 'horario' | null = null;

    const areasClub = this.getAreasByClub();
    const instructores = this.formData()?.instructores ?? [];

    const curDia = Number(currentHorario?.dia_semana || 1);
    const curIni = (currentHorario?.hora_inicio || '08:00').substring(0, 5);
    const curFin = (currentHorario?.hora_fin || '09:00').substring(0, 5);
    const curAreaId = currentHorario?.area_id ? Number(currentHorario.area_id) : 0;
    const curProfId = currentHorario?.profesor_id ? Number(currentHorario.profesor_id) : 0;

    const areasOptionsHtml = areasClub
      .map(a => `<option value="${a.area_id}" ${Number(a.area_id) === curAreaId ? 'selected' : ''}>${a.area_name}</option>`)
      .join('');

    const instructoresOptionsHtml = instructores
      .map(i => `<option value="${i.id}" ${Number(i.id) === curProfId ? 'selected' : ''}>${i.full_name}</option>`)
      .join('');

    const diasNombres = [
      { num: 1, label: 'Lunes' }, { num: 2, label: 'Martes' }, { num: 3, label: 'Miércoles' },
      { num: 4, label: 'Jueves' }, { num: 5, label: 'Viernes' }, { num: 6, label: 'Sábado' }, { num: 7, label: 'Domingo' }
    ];
    const diasOptionsHtml = diasNombres
      .map(d => `<option value="${d.num}" ${d.num === curDia ? 'selected' : ''}>${d.label}</option>`)
      .join('');

    const groupsHtml = groups
      .map(g => {
        const isMod = g.categoria.toLowerCase().includes('modific');
        const badgeColor = isMod ? '#4f46e5' : '#dc2626';
        const badgeBg = isMod ? '#eef2ff' : '#fef2f2';
        const catIcon = isMod ? 'bi-arrow-left-right' : 'bi-slash-circle';

        const optionsHtml = g.items
          .map(item => {
            const icon = this.getMotivoIcon(item, g.categoria);
            const escaped = item.replace(/"/g, '&quot;');
            const modType = this.getModificationType(item, g.categoria) || '';
            return `
              <div class="motivo-option-card" data-value="${escaped}" data-modtype="${modType}" style="
                display: flex; align-items: center; gap: 8px;
                padding: 7px 10px; border-radius: 9px;
                border: 1.5px solid #e2e8f0; background: #ffffff;
                cursor: pointer; transition: all 0.14s ease;
                text-align: left; user-select: none;
              ">
                <div class="motivo-option-icon" style="
                  width: 26px; height: 26px; border-radius: 6px;
                  background: #f8fafc; color: #64748b;
                  display: flex; align-items: center; justify-content: center;
                  font-size: 0.85rem; flex-shrink: 0; transition: all 0.14s ease;
                ">
                  <i class="bi ${icon}"></i>
                </div>
                <span class="motivo-option-label" style="
                  font-size: 0.82rem; font-weight: 500; color: #1e293b; flex-grow: 1; line-height: 1.2;
                ">${item}</span>
                <div class="motivo-option-check" style="
                  width: 16px; height: 16px; border-radius: 50%;
                  border: 1.5px solid #cbd5e1; display: flex;
                  align-items: center; justify-content: center;
                  font-size: 0.6rem; color: transparent; flex-shrink: 0; transition: all 0.14s ease;
                ">
                  <i class="bi bi-check-lg"></i>
                </div>
              </div>
            `;
          })
          .join('');

        return `
          <div style="margin-bottom: 8px;">
            <div style="
              display: flex; align-items: center; gap: 5px;
              margin-bottom: 5px;
            ">
              <span style="
                display: inline-flex; align-items: center; gap: 4px;
                font-size: 0.68rem; font-weight: 700; text-transform: uppercase;
                letter-spacing: 0.5px; padding: 2px 8px; border-radius: 99px;
                color: ${badgeColor}; background: ${badgeBg};
              ">
                <i class="bi ${catIcon}"></i> ${g.categoria}
              </span>
            </div>
            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px;">
              ${optionsHtml}
            </div>
          </div>
        `;
      })
      .join('');

    const { value, isConfirmed } = await Swal.fire({
      width: 540,
      padding: '0.85rem 1rem 0.75rem',
      html: `
        <div style="text-align: left;">
          <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px;">
            <div style="
              width: 36px; height: 36px; border-radius: 9px;
              background: linear-gradient(135deg, #eff6ff, #dbeafe);
              color: #2563eb; display: flex; align-items: center;
              justify-content: center; font-size: 1.1rem; flex-shrink: 0;
            ">
              <i class="bi bi-calendar2-x-fill"></i>
            </div>
            <div>
              <h5 style="margin: 0; font-weight: 700; color: #0f172a; font-size: 1rem;">Inhabilitar horario</h5>
              <p style="margin: 1px 0 0; font-size: 0.76rem; color: #64748b;">Selecciona el motivo de cancelación o modificación</p>
            </div>
          </div>
          <div id="motivos-cards-container" style="max-height: 300px; overflow-y: auto;">
            ${groupsHtml}
          </div>

          <!-- Panel dinámico para Modificación -->
          <div id="mod-fields-wrapper" style="display: none; margin-top: 8px; padding: 10px 12px; border-radius: 10px; background: #f8fafc; border: 1.5px solid #cbd5e1;">
            <!-- Sub-panel: Cambio de Ubicación -->
            <div id="mod-panel-ubicacion" style="display: none;">
              <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #334155; margin-bottom: 5px;">
                <i class="bi bi-geo-alt-fill text-primary me-1"></i>Nueva ubicación para el horario
              </label>
              ${areasClub.length > 0 ? `
                <select id="swal-new-area" class="form-select form-select-sm" style="border-radius: 8px; font-size: 0.82rem; margin-bottom: 6px;">
                  <option value="">Selecciona un área mapeada...</option>
                  ${areasOptionsHtml}
                </select>
              ` : ''}
              <input id="swal-new-lugar" type="text" class="form-control form-control-sm" placeholder="${areasClub.length > 0 ? 'O escribe otra ubicación libre (opcional)...' : 'Escribe la nueva ubicación o salón...'}" value="${(currentHorario?.lugar || '').replace(/"/g, '&quot;')}" style="border-radius: 8px; font-size: 0.82rem;">
            </div>

            <!-- Sub-panel: Cambio de Instructor -->
            <div id="mod-panel-instructor" style="display: none;">
              <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #334155; margin-bottom: 5px;">
                <i class="bi bi-person-badge-fill text-primary me-1"></i>Nuevo instructor asignado
              </label>
              <select id="swal-new-profesor" class="form-select form-select-sm" style="border-radius: 8px; font-size: 0.82rem;">
                <option value="">Selecciona un instructor...</option>
                ${instructoresOptionsHtml}
              </select>
            </div>

            <!-- Sub-panel: Cambio de Horario -->
            <div id="mod-panel-horario" style="display: none;">
              <label style="display: block; font-size: 0.75rem; font-weight: 700; color: #334155; margin-bottom: 5px;">
                <i class="bi bi-clock-fill text-primary me-1"></i>Nuevo día y horario
              </label>
              <div style="display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: 6px; align-items: end;">
                <div>
                  <span style="font-size: 0.7rem; color: #64748b; display: block; margin-bottom: 2px;">Día</span>
                  <select id="swal-new-dia" class="form-select form-select-sm" style="border-radius: 8px; font-size: 0.8rem;">
                    ${diasOptionsHtml}
                  </select>
                </div>
                <div>
                  <span style="font-size: 0.7rem; color: #64748b; display: block; margin-bottom: 2px;">Inicio (24 h)</span>
                  <input id="swal-new-inicio" type="text" inputmode="numeric" maxlength="5" placeholder="HH:mm" class="form-control form-control-sm" value="${curIni}" style="border-radius: 8px; font-size: 0.8rem; font-variant-numeric: tabular-nums;">
                </div>
                <div>
                  <span style="font-size: 0.7rem; color: #64748b; display: block; margin-bottom: 2px;">Fin (24 h)</span>
                  <input id="swal-new-fin" type="text" inputmode="numeric" maxlength="5" placeholder="HH:mm" class="form-control form-control-sm" value="${curFin}" style="border-radius: 8px; font-size: 0.8rem; font-variant-numeric: tabular-nums;">
                </div>
              </div>
            </div>
          </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: '<i class="bi bi-slash-circle me-1"></i>Inhabilitar horario',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#2563eb',
      cancelButtonColor: '#94a3b8',
      reverseButtons: true,
      focusConfirm: false,
      didOpen: (popup) => {
        const htmlContainer = popup.querySelector<HTMLElement>('.swal2-html-container');
        if (htmlContainer) {
          htmlContainer.style.margin = '0';
          htmlContainer.style.padding = '0';
        }
        const actionsEl = popup.querySelector<HTMLElement>('.swal2-actions');
        if (actionsEl) {
          actionsEl.style.width = '100%';
          actionsEl.style.display = 'flex';
          actionsEl.style.justifyContent = 'space-between';
          actionsEl.style.margin = '0.35rem 0 0 0';
          actionsEl.style.padding = '0';
        }
        const confirmBtn = popup.querySelector<HTMLElement>('.swal2-confirm');
        const cancelBtn = popup.querySelector<HTMLElement>('.swal2-cancel');
        [confirmBtn, cancelBtn].forEach(btn => {
          if (btn) {
            btn.style.fontSize = '0.75rem';
            btn.style.padding = '0.25rem 0.65rem';
            btn.style.borderRadius = '6px';
            btn.style.margin = '0';
            btn.style.fontWeight = '600';
            btn.style.lineHeight = '1.2';
          }
        });

        const wrapperEl = popup.querySelector<HTMLElement>('#mod-fields-wrapper');
        const pUbicacion = popup.querySelector<HTMLElement>('#mod-panel-ubicacion');
        const pInstructor = popup.querySelector<HTMLElement>('#mod-panel-instructor');
        const pHorario = popup.querySelector<HTMLElement>('#mod-panel-horario');

        ['#swal-new-inicio', '#swal-new-fin'].forEach(sel => {
          const el = popup.querySelector<HTMLInputElement>(sel);
          if (!el) return;
          el.addEventListener('blur', () => {
            const norm = normalizeTime24(el.value);
            if (norm) el.value = norm;
          });
        });

        const cards = popup.querySelectorAll<HTMLElement>('.motivo-option-card');
        cards.forEach(card => {
          card.addEventListener('mouseenter', () => {
            if (card.getAttribute('data-selected') !== 'true') {
              card.style.borderColor = '#93c5fd';
              card.style.background = '#f8fafc';
            }
          });
          card.addEventListener('mouseleave', () => {
            if (card.getAttribute('data-selected') !== 'true') {
              card.style.borderColor = '#e2e8f0';
              card.style.background = '#ffffff';
            }
          });
          card.addEventListener('click', () => {
            selectedValue = card.getAttribute('data-value') || '';
            const rawMod = card.getAttribute('data-modtype') || '';
            selectedModType = (rawMod === 'ubicacion' || rawMod === 'instructor' || rawMod === 'horario') ? rawMod : null;

            Swal.resetValidationMessage();
            cards.forEach(c => {
              c.setAttribute('data-selected', 'false');
              c.style.borderColor = '#e2e8f0';
              c.style.background = '#ffffff';
              c.style.boxShadow = 'none';
              const iconEl = c.querySelector<HTMLElement>('.motivo-option-icon');
              const checkEl = c.querySelector<HTMLElement>('.motivo-option-check');
              const labelEl = c.querySelector<HTMLElement>('.motivo-option-label');
              if (iconEl) { iconEl.style.background = '#f8fafc'; iconEl.style.color = '#64748b'; }
              if (checkEl) { checkEl.style.background = 'transparent'; checkEl.style.borderColor = '#cbd5e1'; checkEl.style.color = 'transparent'; }
              if (labelEl) { labelEl.style.color = '#1e293b'; labelEl.style.fontWeight = '500'; }
            });

            card.setAttribute('data-selected', 'true');
            card.style.borderColor = '#2563eb';
            card.style.background = '#eff6ff';
            card.style.boxShadow = '0 2px 8px rgba(37, 99, 235, 0.12)';
            const iconEl = card.querySelector<HTMLElement>('.motivo-option-icon');
            const checkEl = card.querySelector<HTMLElement>('.motivo-option-check');
            const labelEl = card.querySelector<HTMLElement>('.motivo-option-label');
            if (iconEl) { iconEl.style.background = '#2563eb'; iconEl.style.color = '#ffffff'; }
            if (checkEl) { checkEl.style.background = '#2563eb'; checkEl.style.borderColor = '#2563eb'; checkEl.style.color = '#ffffff'; }
            if (labelEl) { labelEl.style.color = '#1e40af'; labelEl.style.fontWeight = '600'; }

            if (wrapperEl && pUbicacion && pInstructor && pHorario) {
              pUbicacion.style.display = selectedModType === 'ubicacion' ? 'block' : 'none';
              pInstructor.style.display = selectedModType === 'instructor' ? 'block' : 'none';
              pHorario.style.display = selectedModType === 'horario' ? 'block' : 'none';
              wrapperEl.style.display = selectedModType ? 'block' : 'none';
            }

            if (confirmBtn) {
              confirmBtn.innerHTML = selectedModType
                ? '<i class="bi bi-arrow-repeat me-1"></i>Aplicar cambio'
                : '<i class="bi bi-slash-circle me-1"></i>Inhabilitar horario';
            }
          });
        });
      },
      preConfirm: () => {
        if (!selectedValue) {
          Swal.showValidationMessage('Por favor selecciona un motivo de la lista');
          return false;
        }

        const popup = Swal.getPopup();
        let finalMotivo = selectedValue;
        const newSchedule = {
          dia_semana: curDia,
          hora_inicio: curIni,
          hora_fin: curFin,
          area_id: currentHorario?.area_id ?? null,
          lugar: currentHorario?.lugar ?? null,
          profesor_id: currentHorario?.profesor_id ?? null,
        };

        if (selectedModType === 'ubicacion' && popup) {
          const areaSelect = popup.querySelector<HTMLSelectElement>('#swal-new-area');
          const lugarInput = popup.querySelector<HTMLInputElement>('#swal-new-lugar');
          const newAreaId = areaSelect?.value ? Number(areaSelect.value) : null;
          const newLugar = lugarInput?.value?.trim() || null;

          if (!newAreaId && !newLugar) {
            Swal.showValidationMessage('Selecciona o escribe la nueva ubicación');
            return false;
          }

          newSchedule.area_id = newAreaId;
          newSchedule.lugar = newLugar;

          const areaName = newAreaId
            ? areasClub.find(a => Number(a.area_id) === newAreaId)?.area_name
            : null;
          const descUbicacion = [areaName, newLugar].filter(Boolean).join(' - ');
          finalMotivo = `${selectedValue} (${descUbicacion})`;
        } else if (selectedModType === 'instructor' && popup) {
          const profSelect = popup.querySelector<HTMLSelectElement>('#swal-new-profesor');
          const newProfId = profSelect?.value ? Number(profSelect.value) : null;

          if (!newProfId) {
            Swal.showValidationMessage('Selecciona el nuevo instructor');
            return false;
          }
          if (curProfId && newProfId === curProfId) {
            Swal.showValidationMessage('Selecciona un instructor distinto al actual');
            return false;
          }

          newSchedule.profesor_id = newProfId;
          const profName = instructores.find(i => Number(i.id) === newProfId)?.full_name || `#${newProfId}`;
          finalMotivo = `${selectedValue} (${profName})`;
        } else if (selectedModType === 'horario' && popup) {
          const diaSelect = popup.querySelector<HTMLSelectElement>('#swal-new-dia');
          const iniInput = popup.querySelector<HTMLInputElement>('#swal-new-inicio');
          const finInput = popup.querySelector<HTMLInputElement>('#swal-new-fin');

          const newDia = diaSelect?.value ? Number(diaSelect.value) : curDia;
          const newIni = normalizeTime24(iniInput?.value || '');
          const newFin = normalizeTime24(finInput?.value || '');

          if (!newIni || !newFin) {
            Swal.showValidationMessage('Ingresa la hora de inicio y fin del nuevo horario');
            return false;
          }
          if (this.timeToMinutes(newFin) <= this.timeToMinutes(newIni)) {
            Swal.showValidationMessage('La hora de fin debe ser posterior a la de inicio');
            return false;
          }
          if (newDia === curDia && newIni === curIni && newFin === curFin) {
            Swal.showValidationMessage('El nuevo horario debe ser distinto al horario actual');
            return false;
          }

          newSchedule.dia_semana = newDia;
          newSchedule.hora_inicio = newIni;
          newSchedule.hora_fin = newFin;
          const diaLabel = this.getDiaNombre(newDia);
          finalMotivo = `${selectedValue} (${diaLabel} ${this.formatHora(newIni)} - ${this.formatHora(newFin)})`;
        }

        return {
          motivo: finalMotivo,
          modType: selectedModType,
          newSchedule: selectedModType ? newSchedule : undefined,
        };
      }
    });

    return isConfirmed && value ? value : null;
  }

  updateHorarioField(grupoIdx: number, index: number, field: 'hora_inicio' | 'hora_fin' | 'lugar' | 'area_id' | 'profesor_id' | 'costo_interno' | 'is_active' | 'motivo_cancelacion', value: string | number | boolean | null): void {
    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g, horarios: g.horarios.map(h => ({ ...h })) }));
      const h = copy[grupoIdx].horarios[index];
      if (!h) return copy;
      (h as any)[field] = value;

      if (field === 'costo_interno') {
        const profId = Number(h.profesor_id || copy[grupoIdx].instructor_id || 0);
        if (profId > 0) {
          for (const grp of copy) {
            if (Number(grp.instructor_id || 0) === profId) {
              grp.costo_interno = value as number | null;
            }
            for (const item of grp.horarios) {
              if (Number(item.profesor_id || grp.instructor_id || 0) === profId) {
                item.costo_interno = value as number | null;
              }
            }
          }
        }
      } else if (field === 'profesor_id' && value) {
        const profId = Number(value);
        let existingCosto: number | null = null;
        for (const grp of copy) {
          for (const item of grp.horarios) {
            if (Number(item.profesor_id || grp.instructor_id || 0) === profId && item.costo_interno !== null && item.costo_interno !== undefined && Number(item.costo_interno) > 0) {
              existingCosto = Number(item.costo_interno);
              break;
            }
          }
          if (existingCosto !== null) break;
        }
        if (existingCosto !== null) {
          h.costo_interno = existingCosto;
        }
      }

      return copy;
    });
  }

  async toggleWizardHorarioActive(grupoIdx: number, index: number, event: Event): Promise<void> {
    const g = this.grupos()[grupoIdx];
    const h = g?.horarios[index];
    if (!h) return;
    const checkbox = event?.target as HTMLInputElement | null;
    const newVal = h.is_active === false ? true : false;

    if (!newVal) {
      const promptResult = await this.promptMotivoCancelacion({
        dia_semana: Number(h.dia_semana),
        hora_inicio: h.hora_inicio,
        hora_fin: h.hora_fin,
        area_id: h.area_id ?? null,
        lugar: h.lugar ?? null,
        profesor_id: h.profesor_id || g.instructor_id || null,
      });
      if (!promptResult) {
        if (checkbox) checkbox.checked = true;
        return;
      }

      this.grupos.update(list => {
        const copy = list.map(grp => ({ ...grp, horarios: grp.horarios.map(item => ({ ...item })) }));
        const target = copy[grupoIdx].horarios[index];
        if (target) {
          target.is_active = false;
          target.motivo_cancelacion = promptResult.motivo;
        }
        if (promptResult.newSchedule) {
          copy[grupoIdx].horarios.push({
            dia_semana: promptResult.newSchedule.dia_semana,
            hora_inicio: promptResult.newSchedule.hora_inicio,
            hora_fin: promptResult.newSchedule.hora_fin,
            area_id: promptResult.newSchedule.area_id,
            lugar: promptResult.newSchedule.lugar,
            profesor_id: promptResult.newSchedule.profesor_id,
            costo_interno: target?.costo_interno ?? copy[grupoIdx].costo_interno ?? null,
            is_active: true,
            motivo_cancelacion: null,
          });
          copy[grupoIdx].horarios.sort((a, b) => a.dia_semana - b.dia_semana);
        }
        return copy;
      });
    } else {
      this.grupos.update(list => {
        const copy = list.map(grp => ({ ...grp, horarios: grp.horarios.map(item => ({ ...item })) }));
        const target = copy[grupoIdx].horarios[index];
        if (target) {
          target.is_active = true;
          target.motivo_cancelacion = null;
        }
        return copy;
      });
    }
  }

  // ── Réplica de horarios ──────────────────────────────────────────────────────────────────
  toggleReplicar(grupoIdx: number, dia: number): void {
    const current = this.replicandoDia();
    if (current?.grupoIdx === grupoIdx && current?.dia === dia) {
      this.cerrarReplicar();
    } else {
      this.replicandoDia.set({ grupoIdx, dia });
      this.diasParaReplicar.set([]);
    }
  }

  
  getHorariosByDia(grupoIdx: number, dia: number) {
    return this.grupos()[grupoIdx]?.horarios
      .map((item, index) => ({ item, originalIndex: index }))
      .filter(x => x.item.dia_semana === dia) ?? [];
  }



  cerrarReplicar(): void {
    this.replicandoDia.set(null);
    this.diasParaReplicar.set([]);
  }

  isDiaParaReplicar(dia: number): boolean {
    return this.diasParaReplicar().includes(dia);
  }

  tieneDestinosConConflicto(grupoIdx: number): boolean {
    return this.diasParaReplicar().some(n => this.isDiaSelected(grupoIdx, n));
  }

  toggleDiaReplica(dia: number, checked: boolean): void {
    this.diasParaReplicar.update((list: number[]) =>
      checked ? [...list, dia] : list.filter((d: number) => d !== dia)
    );
  }

  aplicarReplica(grupoIdx: number, diaFuente: number): void {
    const destinos = this.diasParaReplicar();
    if (!destinos.length) return;

    this.grupos.update(list => {
      const copy = list.map(g => ({ ...g, horarios: g.horarios.map(h => ({ ...h })) }));
      const fuente = copy[grupoIdx].horarios.filter(h => h.dia_semana === diaFuente);

      for (const dest of destinos) {
        // Quitar horarios del día destino
        copy[grupoIdx].horarios = copy[grupoIdx].horarios.filter(h => h.dia_semana !== dest);
        // Copiar los del fuente con el día destino (sin id para crear nuevos horarios)
        for (const h of fuente) {
          copy[grupoIdx].horarios.push({ ...h, id: null, dia_semana: dest });
        }
      }
      copy[grupoIdx].horarios.sort((a, b) => a.dia_semana - b.dia_semana);
      return copy;
    });

    this.cerrarReplicar();
  }

  /** Filtra las áreas mapeadas por el club seleccionado en Paso 1 */
  getAreasByClub(): AreaMapeada[] {
    if (!this.club_id || !this.formData()) return [];
    return (this.formData()!.areas_mapeadas ?? []).filter(
      a => Number(a.acceso_club_id) === Number(this.club_id)
    );
  }

  /** Nombre del área dado su id */
  getAreaName(areaId: number | null): string {
    if (!areaId) return '—';
    return this.formData()?.areas_mapeadas?.find(a => Number(a.area_id) === Number(areaId))?.area_name ?? `Área ${areaId}`;
  }

  /** Devuelve el AreaMapeada completo para el club seleccionado y area_id */
  getAreaByClubAndId(areaId: number | null | undefined): AreaMapeada | null {
    if (!areaId || !this.formData()) return null;
    const list = this.formData()!.areas_mapeadas ?? [];
    if (this.club_id) {
      const exact = list.find(a => Number(a.area_id) === Number(areaId) && Number(a.acceso_club_id) === Number(this.club_id));
      if (exact) return exact;
    }
    return list.find(a => Number(a.area_id) === Number(areaId)) ?? null;
  }

  /** Etiqueta enriquecida para el selector de Área en Horarios */
  getAreaOptionLabel(area: AreaMapeada): string {
    const seats = area.lugares_count ?? 0;
    if (seats > 0) {
      return `${area.area_name} · ${seats} ${seats === 1 ? 'lugar' : 'lugares'}`;
    }
    return area.area_name;
  }

  /** Vista previa expandible de lugares en Paso 4 (Horarios) */
  expandedHorarioMapKey = signal<string | null>(null);

  toggleHorarioSeatPreview(grupoIdx: number, horarioIdx: number): void {
    const key = `${grupoIdx}-${horarioIdx}`;
    this.expandedHorarioMapKey.set(this.expandedHorarioMapKey() === key ? null : key);
  }

  isHorarioSeatPreviewOpen(grupoIdx: number, horarioIdx: number): boolean {
    return this.expandedHorarioMapKey() === `${grupoIdx}-${horarioIdx}`;
  }

  /** Construye la cuadrícula 2D de posiciones de un área homologada con la App (INSTRUCTOR fijo arriba, ocultando columna 0 vacía legado) */
  getAreaGridCells(area: AreaMapeada | null, ocupados: string[] = []): Array<Array<{
    etiqueta: string;
    tipo: string;
    isActive: boolean;
    isOccupied: boolean;
  }>> {
    if (!area || !area.layout_id || !area.filas || !area.columnas) return [];
    const rows = Number(area.filas);
    const cols = Number(area.columnas);
    if (rows <= 0 || cols <= 0) return [];

    const rawPos = area.posiciones ?? [];
    const hasSeatsCol0 = rawPos.some(
      p => p.columna_index === 0 && p.tipo === 'lugar' && p.is_active
    );

    const posMap = new Map<string, { etiqueta: string; tipo: string; is_active: boolean }>();
    for (const p of rawPos) {
      posMap.set(`${p.fila_index}-${p.columna_index}`, p);
    }
    const occSet = new Set((ocupados ?? []).map(s => String(s).trim().toUpperCase()));

    const grid: Array<Array<{ etiqueta: string; tipo: string; isActive: boolean; isOccupied: boolean }>> = [];
    for (let r = 0; r < rows; r++) {
      const rowArr: Array<{ etiqueta: string; tipo: string; isActive: boolean; isOccupied: boolean }> = [];
      for (let c = 0; c < cols; c++) {
        if (c === 0 && !hasSeatsCol0) continue; // Ocultar columna 0 legado del instructor lateral, igual que en la App

        const found = posMap.get(`${r}-${c}`);
        if (!found || !found.is_active || found.tipo === 'vacio' || found.tipo === 'instructor') {
          rowArr.push({ etiqueta: '', tipo: 'vacio', isActive: false, isOccupied: false });
        } else {
          const etq = (found.etiqueta || '').trim();
          rowArr.push({
            etiqueta: etq,
            tipo: 'lugar',
            isActive: true,
            isOccupied: etq !== '' && occSet.has(etq.toUpperCase()),
          });
        }
      }
      if (rowArr.some(cell => cell.isActive)) {
        grid.push(rowArr);
      }
    }
    return grid;
  }

  /** Resume las áreas con mapa de lugares usadas en una clase (WizardGrupo) */
  getGrupoAreasConLugares(g: WizardGrupo): Array<{
    area: AreaMapeada;
    horariosCount: number;
    rangoEtiquetas: string;
    ocupadosProximaSesion: string[];
  }> {
    const map = new Map<number, { area: AreaMapeada; count: number; occ: Set<string> }>();
    for (const h of (g.horarios ?? [])) {
      if (h.is_active === false || !h.area_id) continue;
      const area = this.getAreaByClubAndId(h.area_id);
      if (!area) continue;
      const aid = Number(area.area_id);
      if (!map.has(aid)) {
        map.set(aid, { area, count: 0, occ: new Set<string>() });
      }
      const entry = map.get(aid)!;
      entry.count++;
      for (const s of (h.lugares_ocupados ?? [])) {
        if (s) entry.occ.add(s);
      }
    }
    return Array.from(map.values()).map(({ area, count, occ }) => {
      const tags = area.etiquetas_lugares ?? [];
      let rango = '';
      if (tags.length === 1) {
        rango = tags[0];
      } else if (tags.length > 1) {
        rango = tags.length <= 6 ? tags.join(', ') : `${tags[0]} – ${tags[tags.length - 1]}`;
      }
      return {
        area,
        horariosCount: count,
        rangoEtiquetas: rango,
        ocupadosProximaSesion: Array.from(occ),
      };
    });
  }

  /** Resumen global de lugares para la fila principal en Paso 6 (Resumen) */
  getResumenLugaresGlobal(): {
    tieneMapa: boolean;
    totalLugares: number | null;
    areaNombre: string | null;
    rangoEtiquetas: string | null;
    esCupoManual: boolean;
  } {
    for (const g of this.grupos()) {
      const areas = this.getGrupoAreasConLugares(g);
      const conMapa = areas.find(x => (x.area.lugares_count ?? 0) > 0);
      if (conMapa) {
        return {
          tieneMapa: true,
          totalLugares: conMapa.area.lugares_count ?? 0,
          areaNombre: conMapa.area.area_name,
          rangoEtiquetas: conMapa.rangoEtiquetas || null,
          esCupoManual: false,
        };
      }
    }
    for (const g of this.grupos()) {
      if (g.tiene_cupo && g.cupo_maximo) {
        return {
          tieneMapa: false,
          totalLugares: g.cupo_maximo,
          areaNombre: null,
          rangoEtiquetas: null,
          esCupoManual: true,
        };
      }
    }
    return {
      tieneMapa: false,
      totalLugares: null,
      areaNombre: null,
      rangoEtiquetas: null,
      esCupoManual: false,
    };
  }

  // ── Semanas Tipo Inline (Sin modales extra) ──────────────────────────────────
  guardandoSemanaInline = signal(false);
  nuevaSemanaNombre = '';
  nuevaSemanaTemporada: 'otono' | 'verano' | 'invierno' | 'primavera' | 'general' = 'otono';
  appliedSemanaId = signal<number | null>(null);

  getSemanasTipoCatalog() {
    return this.svc.getSemanasTipoList(this.formData()?.semanas_tipo);
  }

  getShortSemanaLabel(nombre: string): string {
    return nombre
      .replace(/^Semana\s+/i, '')
      .replace(/\s*\/.*?\(/, ' (')
      .replace(/\s+Vespertino\)/i, ')')
      .replace(/\s+Matutino\)/i, ')')
      .replace(/\s+Compacto\)/i, ')')
      .replace(/\s+Tarde Extendida\)/i, ')');
  }

  getTemporadaEmoji(temporada: string): string {
    switch ((temporada || '').toLowerCase()) {
      case 'otono': return '🍂';
      case 'verano': return '☀️';
      case 'invierno': return '❄️';
      case 'primavera': return '🌸';
      default: return '📅';
    }
  }

  aplicarSemanaTipoInline(grupoIdx: number, st: any): void {
    this.appliedSemanaId.set(st.id);
    this.grupos.update(list => {
      const copy = list.map(grp => ({ ...grp, horarios: grp.horarios.map(h => ({ ...h })) }));
      const target = copy[grupoIdx];
      if (!target) return copy;

      const defUbic = this.resolveDefaultHorarioUbicacion(copy, grupoIdx);
      const nuevos: any[] = [];
      for (const dia of (st.dias || [])) {
        for (const f of (st.franjas || [])) {
          nuevos.push({
            dia_semana: Number(dia),
            hora_inicio: (f.hora_inicio || '16:00').substring(0, 5),
            hora_fin: (f.hora_fin || '17:00').substring(0, 5),
            lugar: defUbic.lugar,
            area_id: defUbic.area_id,
            profesor_id: target.instructor_id,
            costo_interno: target.costo_interno,
            is_active: true,
            motivo_cancelacion: null,
          });
        }
      }
      nuevos.sort((a, b) => a.dia_semana - b.dia_semana || a.hora_inicio.localeCompare(b.hora_inicio));
      target.horarios = nuevos;
      return copy;
    });
  }

  abrirGuardarSemanaInline(grupoIdx: number): void {
    const g = this.grupos()[grupoIdx];
    this.nuevaSemanaNombre = g?.nombre ? `${g.nombre}` : '';
    this.nuevaSemanaTemporada = 'general';
    this.guardandoSemanaInline.set(true);
  }

  async confirmarGuardarSemanaInline(grupoIdx: number): Promise<void> {
    const g = this.grupos()[grupoIdx];
    const nom = this.nuevaSemanaNombre.trim();
    if (!g || !g.horarios.length || !nom) return;

    const activos = g.horarios.filter(h => h.is_active !== false);
    const dias = Array.from(new Set(activos.map(h => Number(h.dia_semana)))).sort((a, b) => a - b);
    const fMap = new Map<string, { hora_inicio: string; hora_fin: string }>();
    for (const h of activos) {
      const hi = (h.hora_inicio || '16:00').substring(0, 5);
      const hf = (h.hora_fin || '17:00').substring(0, 5);
      fMap.set(`${hi}-${hf}`, { hora_inicio: hi, hora_fin: hf });
    }
    const franjas = Array.from(fMap.values()).sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));

    const updated = await this.svc.persistSemanaTipo(
      {
        nombre: nom,
        temporada: this.nuevaSemanaTemporada,
        dias,
        franjas,
      },
      null,
      this.formData()?.semanas_tipo
    );
    this.formData.update(fd => fd ? { ...fd, semanas_tipo: updated } : fd);
    this.guardandoSemanaInline.set(false);
    this.nuevaSemanaNombre = '';
  }

  async eliminarSemanaTipoInline(id: number, event: Event): Promise<void> {
    event.stopPropagation();
    const updated = await this.svc.removeSemanaTipo(id, this.formData()?.semanas_tipo);
    this.formData.update(fd => fd ? { ...fd, semanas_tipo: updated } : fd);
    if (this.appliedSemanaId() === id) {
      this.appliedSemanaId.set(null);
    }
  }

  // ── Paso 4: Criterios ────────────────────────────────────────────────────────
  addCriterio(): void {
    const nombre = this.nuevoCriterioNombre.trim();
    if (!nombre) return;
    this.criterios.update(list => [
      ...list,
      { nombre, descripcion: '', escala_min: 1, escala_max: 5 },
    ]);
    this.nuevoCriterioNombre = '';
  }

  removeCriterio(idx: number): void {
    this.criterios.update(list => list.filter((_, i) => i !== idx));
  }

  // ── Publicar ─────────────────────────────────────────────────────────────────
  async publish(closeModal = true): Promise<void> {
    if (!this.validateAllSteps()) return;

    this.saving.set(true);
    this.error.set(null);

    const user = this.auth.getCurrentUser();
    const userId = user?.id ?? 0;

    try {
      let actividadId: number;
      
      let oldState: any = null;
      if (this.isEditing() && this.savedStateHash) {
         try { oldState = JSON.parse(this.savedStateHash); } catch(e){}
      }
      const gruposCriteriosChanged = !oldState ||
          JSON.stringify(this.grupos()) !== JSON.stringify(oldState.grupos) ||
          JSON.stringify(this.criterios()) !== JSON.stringify(oldState.criterios);

      const normalizedPlanes = this.tiene_costo
        ? this.planes().map((p, idx) => ({
            nombre: p.nombre.trim(),
            descripcion: p.descripcion ? p.descripcion.trim() : null,
            num_clases: p.num_clases ? Number(p.num_clases) : null,
            vigencia_dias: p.vigencia_dias ? Number(p.vigencia_dias) : null,
            monto: Number(p.monto),
            orden: idx,
          }))
        : [];

      const wizardGruposPayload = this.grupos().map((g, idx) => {
        const { advancedOpen, ...rest } = g;
        const resolvedNombre = (g.nombre || '').trim() || this.getDefaultGrupoNombre(g.instructor_id, idx);
        return {
          ...rest,
          nombre: resolvedNombre.substring(0, 100),
          descripcion: g.descripcion?.trim() || '',
          horarios: (g.horarios || []).map(h => ({
            ...h,
            profesor_id: (h.profesor_id || g.instructor_id) ?? null,
            is_active: h.is_active !== false,
            motivo_cancelacion: h.is_active === false ? (h.motivo_cancelacion ?? null) : null,
          })),
        };
      });

      const wizardCriteriosPayload = this.criterios().map(c => ({
        ...c,
        nombre: c.nombre.trim(),
        descripcion: c.descripcion?.trim() || '',
      }));

      let updatedActividadData: Actividad | null = null;

      if (this.isEditing()) {
        const updatePayload: any = {
          club_id:         this.club_id ?? undefined,
          nombre:          this.nombre.trim(),
          descripcion:     this.descripcion.trim() || undefined,
          icono:           this.icono,
          color:           this.color,
          tipo:            this.tipo,
          modo_mensajeria: this.modo_mensajeria,
          elegible_para_socios: this.elegible_para_socios,
          tiene_costo:     this.tiene_costo,
          fecha_inicio:    this.fecha_inicio ? this.fecha_inicio.substring(0, 10) : null,
          fecha_fin:       this.fecha_fin    ? this.fecha_fin.substring(0, 10)    : null,
          monto:           this.tiene_costo ? (this.monto ?? null) : null,
          planes:          normalizedPlanes,
        };
        if (gruposCriteriosChanged) {
          updatePayload.wizard_grupos = wizardGruposPayload;
          updatePayload.wizard_criterios = wizardCriteriosPayload;
        }
        const res = await firstValueFrom(this.svc.update(this.editActividad!.id, updatePayload));
        actividadId = res.data.id;
        updatedActividadData = res.data;
      } else {
        const res = await firstValueFrom(this.svc.create({
          club_id:          this.club_id!,
          nombre:           this.nombre.trim(),
          descripcion:      this.descripcion.trim() || undefined,
          icono:            this.icono,
          color:            this.color,
          tipo:             this.tipo,
          modo_mensajeria:  this.modo_mensajeria,
          elegible_para_socios: this.elegible_para_socios,
          tiene_costo:      this.tiene_costo,
          fecha_inicio:     this.fecha_inicio || undefined,
          fecha_fin:        this.fecha_fin    || undefined,
          monto:            this.tiene_costo ? (this.monto ?? undefined) : undefined,
          planes:           normalizedPlanes,
          is_active:        true,
          created_by:       userId,
          wizard_grupos:    wizardGruposPayload,
          wizard_criterios: wizardCriteriosPayload,
        }));
        actividadId = res.data.id;
        updatedActividadData = res.data;
      }

      if (this.pendingBannerFile) {
        const bRes = await firstValueFrom(this.svc.uploadBanner(actividadId, this.pendingBannerFile));
        this.existingBannerUrl.set(bRes.data?.banner_url ?? null);
        this.revokePendingBannerPreview();
        this.pendingBannerFile = null;
        this.pendingBannerDelete.set(false);
      } else if (this.pendingBannerDelete() && this.isEditing()) {
        await firstValueFrom(this.svc.deleteBanner(actividadId));
        this.existingBannerUrl.set(null);
        this.pendingBannerDelete.set(false);
      }

      this.saving.set(false);
      if (closeModal) {
        document.body.style.overflow = '';
        this.saved.emit(this.isEditing() ? 'Actividad actualizada' : 'Actividad creada correctamente');
      } else {
        const detailData = (updatedActividadData && updatedActividadData.grupos_categorias)
          ? updatedActividadData
          : (await firstValueFrom(this.svc.getById(actividadId!))).data;
        this.originalActividad.set(detailData);
        if (gruposCriteriosChanged) {
          this.patchFromEdit(detailData);
        }
        setTimeout(() => { this.savedStateHash = this.getHash(); this.hasUnsavedChanges.set(false); }, 0);
        this.silentlySaved.emit();
      }

    } catch (err: any) {
      this.saving.set(false);
      const msg = err?.error?.message || 'Error al guardar la actividad. Verifica los datos e intenta de nuevo.';
      this.error.set(msg);
      Swal.fire({
        icon: 'error',
        title: 'Error al guardar',
        text: msg,
        confirmButtonText: 'Entendido'
      });
    }
  }

  @HostListener('document:keydown.escape', ['$event'])
  onKeydownHandler(event: Event) {
    if (this.wizardCropDialog()?.nativeElement.open) {
      return;
    }
    this.cancel();
  }

  // ── Gestión de Banner Vertical (9:16) en Wizard ──────────────────────────────
  onBannerFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.openWizardBannerCropper(file);
  }

  onBannerDragOver(event: DragEvent): void {
    event.preventDefault();
    this.bannerDragOver.set(true);
  }

  onBannerDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.bannerDragOver.set(false);
  }

  onBannerDrop(event: DragEvent): void {
    event.preventDefault();
    this.bannerDragOver.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    this.openWizardBannerCropper(file);
  }

  private openWizardBannerCropper(file: File): void {
    this.bannerError.set(null);
    if (!file.type.startsWith('image/')) {
      this.bannerError.set('Selecciona un archivo de imagen válido (JPG, PNG o WEBP).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      this.bannerError.set('La imagen original supera los 15 MB. Elige un archivo más ligero.');
      return;
    }

    this.revokeBannerCropUrl();
    this.bannerCroppedBlob = null;
    this.bannerCropSourceUrl.set(URL.createObjectURL(file));
    this.cdr.detectChanges();

    const dlg = this.wizardCropDialog()?.nativeElement;
    if (dlg && !dlg.open) {
      dlg.showModal();
    }
  }

  onWizardBannerCropped(event: ImageCroppedEvent): void {
    this.bannerCroppedBlob = event.blob ?? null;
  }

  onWizardBannerLoadFailed(): void {
    this.bannerError.set('No se pudo cargar la imagen seleccionada. Usa JPG, PNG o WEBP.');
    this.closeWizardCropDialog();
  }

  applyWizardBannerCrop(): void {
    if (!this.bannerCroppedBlob) return;
    if (this.bannerCroppedBlob.size > 5 * 1024 * 1024) {
      this.bannerError.set('El banner recortado supera el límite de 5 MB.');
      return;
    }

    const file = new File([this.bannerCroppedBlob], 'actividad-banner-vertical.jpg', {
      type: this.bannerCroppedBlob.type || 'image/jpeg',
    });

    this.revokePendingBannerPreview();
    this.pendingBannerFile = file;
    this.pendingBannerPreviewUrl.set(URL.createObjectURL(file));
    this.pendingBannerDelete.set(false);
    this.bannerError.set(null);
    this.closeWizardCropDialog();
    this.cdr.markForCheck();
  }

  clearWizardBanner(event?: Event): void {
    event?.stopPropagation();
    this.revokePendingBannerPreview();
    this.pendingBannerFile = null;
    if (this.existingBannerUrl()) {
      this.pendingBannerDelete.set(true);
    }
    this.bannerError.set(null);
    this.cdr.markForCheck();
  }

  closeWizardCropDialog(): void {
    const dlg = this.wizardCropDialog()?.nativeElement;
    if (dlg?.open) {
      dlg.close();
    } else {
      this.onWizardCropDialogClosed();
    }
  }

  onWizardCropDialogClosed(): void {
    const dlg = this.wizardCropDialog()?.nativeElement;
    if (dlg) {
      dlg.returnValue = '';
    }
    this.revokeBannerCropUrl();
    this.bannerCroppedBlob = null;
    this.cdr.markForCheck();
  }

  private revokePendingBannerPreview(): void {
    const prev = this.pendingBannerPreviewUrl();
    if (prev?.startsWith('blob:')) {
      URL.revokeObjectURL(prev);
    }
    this.pendingBannerPreviewUrl.set(null);
  }

  private revokeBannerCropUrl(): void {
    const url = this.bannerCropSourceUrl();
    if (url?.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
    this.bannerCropSourceUrl.set(null);
  }

  onOverlayClick(event: MouseEvent) {
    if ((event.target as HTMLElement).classList.contains('wizard-overlay')) {
      this.cancel();
    }
  }

  cancel(): void {
    document.body.style.overflow = '';
    this.cancelled.emit();
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────
  labelTipo(t: string): string {
    const map: Record<string, string> = {
      deporte_equipo:      'Deporte de equipo',
      deporte_individual:  'Deporte individual',
      arte:                'Arte',
      otro:                'Otro',
    };
    return map[t] ?? t;
  }

  labelMensajeria(m: string): string {
    const map: Record<string, string> = {
      bidireccional:  'Bidireccional',
      solo_respuesta: 'Solo respuesta',
      solo_lectura:   'Solo lectura',
    };
    return map[m] ?? m;
  }

  labelDia(n: number): string {
    return DIAS.find(d => d.num === n)?.label ?? `${n}`;
  }

  getDiaNombre(n: number): string {
    const nombres = ['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
    return nombres[n - 1] ?? '';
  }

  totalHorarios(): number {
    return this.grupos().reduce((acc, g) => acc + g.horarios.length, 0);
  }

  getInstructorName(id: number | null): string {
    if (!id) return 'Sin instructor';
    const inst = this.formData()?.instructores?.find(i => i.id === id);
    return inst ? inst.full_name : `Profesor #${id}`;
  }

  trackByIdx(_i: number, _v: any): number { return _i; }

  
}
