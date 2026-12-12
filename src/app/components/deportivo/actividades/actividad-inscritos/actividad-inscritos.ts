import {
  Component,
  OnInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  inject,
  signal,
  computed,
} from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { NgSelectModule } from '@ng-select/ng-select';
import Swal from 'sweetalert2';

import {
  ActividadHorarioCatalogo,
  ActividadInscritoItem,
  ActividadPlan,
} from '../../../../models/deportivo/actividad.model';
import { ActividadService } from '../../../../services/deportivo/actividad.service';
import { AuthService } from '../../../../services/auth.service';

export interface SeatMapCellView {
  isBlank: boolean;
  label: string;
  isOccupied: boolean;
  occupiedBy: string | null;
  occupiedInscritoId: number | null;
  isSelected: boolean;
  isOriginalSeat: boolean;
}

export interface SeatMapView {
  mode: 'matrix' | 'numeric' | 'none';
  areaName: string | null;
  totalSeats: number;
  occupiedCount: number;
  freeCount: number;
  rows: SeatMapCellView[][];
  numericSeats: SeatMapCellView[];
}

@Component({
  selector: 'app-actividad-inscritos',
  standalone: true,
  imports: [CommonModule, FormsModule, NgSelectModule],
  templateUrl: './actividad-inscritos.html',
  styleUrl: './actividad-inscritos.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActividadInscritosComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly svc = inject(ActividadService);
  private readonly auth = inject(AuthService);
  private readonly cdr = inject(ChangeDetectorRef);

  actividadId = signal<number>(0);
  actividadNombre = signal<string>('Cargando actividad...');
  loading = signal<boolean>(true);

  inscritosList = signal<ActividadInscritoItem[]>([]);
  horariosCatalog = signal<ActividadHorarioCatalogo[]>([]);
  planesCatalog = signal<ActividadPlan[]>([]);

  // Filtros principales de la tabla
  filterMode = signal<'vigentes' | 'todos'>('vigentes');
  filterHorarioId = signal<number | null>(null);
  searchQuery = signal<string>('');

  // Horario visualizado en el mapa cuando no hay socio en edición
  previewHorarioId = signal<number | null>(null);

  // Socio seleccionado en el panel derecho
  selectedInscritoId = signal<number | null>(null);
  detailTab = signal<'lugar' | 'vigencia'>('lugar');
  savingId = signal<number | null>(null);

  editForm: {
    horario_id: number | null;
    lugar_seleccionado: string;
    fecha_sesion: string;
    fecha_fin_plan: string;
    plan_id: number | null;
    plan_nombre: string;
    nota: string;
  } = {
    horario_id: null,
    lugar_seleccionado: '',
    fecha_sesion: '',
    fecha_fin_plan: '',
    plan_id: null,
    plan_nombre: '',
    nota: '',
  };

  get canManageLugaresSocios(): boolean {
    return (
      this.auth.hasPermission('actividades.lista', 'update') ||
      this.auth.hasPermission('actividades.lista', 'gestionar_horarios_actividades') ||
      this.auth.hasPermission('actividades.equipos', 'update') ||
      this.auth.hasPermission('actividades.lista', 'gestionar_planes_socios_actividades')
    );
  }

  usaMapaLugares = computed<boolean>(() =>
    this.horariosCatalog().some(
      h =>
        (h.plano && (h.plano.posiciones?.length ?? 0) > 0) ||
        (h.tiene_cupo && (h.cupo_maximo ?? 0) > 0 && (h.cupo_maximo ?? 0) <= 40)
    )
  );

  vigentesCount = computed<number>(() =>
    this.inscritosList().filter(i => i.is_active).length
  );

  filterHorarioOptions = computed<Array<{ id: number | null; label: string; displayLabel: string }>>(() => {
    const list = this.horariosCatalog();
    const allItems = this.inscritosList();
    return [
      {
        id: null,
        label: `Todos los horarios (${list.length})`,
        displayLabel: `Todos los horarios (${list.length})`,
      },
      ...list.map(h => {
        const count = allItems.filter(
          i => i.is_active && Number(i.horario_id || 0) === h.id
        ).length;
        return {
          id: h.id,
          label: h.label,
          displayLabel: `${h.label} (${count})`,
        };
      }),
    ];
  });

  historialCount = computed<number>(() =>
    this.inscritosList().filter(i => !i.is_active).length
  );

  selectedInscrito = computed<ActividadInscritoItem | null>(() => {
    const id = this.selectedInscritoId();
    if (!id) return null;
    return this.inscritosList().find(i => i.id === id) ?? null;
  });

  filteredInscritos = computed<ActividadInscritoItem[]>(() => {
    const mode = this.filterMode();
    const horId = this.filterHorarioId();
    const q = this.searchQuery().trim().toLowerCase();

    return this.inscritosList().filter(item => {
      if (mode === 'vigentes' && !item.is_active) return false;
      if (horId !== null && Number(item.horario_id || 0) !== Number(horId)) return false;
      if (!q) return true;
      return (
        item.socio_nombre.toLowerCase().includes(q) ||
        (item.numero_socio ?? '').toLowerCase().includes(q) ||
        (item.lugar_seleccionado ?? '').toLowerCase().includes(q) ||
        (item.plan_nombre ?? '').toLowerCase().includes(q) ||
        (item.pago_orden ?? '').toLowerCase().includes(q) ||
        item.horario_label.toLowerCase().includes(q)
      );
    });
  });

  /** Horario activo en el panel derecho (el del socio editado o el horario filtrado/preview) */
  activeMapHorario = computed<ActividadHorarioCatalogo | null>(() => {
    const horList = this.horariosCatalog();
    if (horList.length === 0) return null;

    if (this.selectedInscritoId()) {
      const targetId = Number(this.editForm.horario_id || 0);
      return horList.find(h => h.id === targetId) ?? horList[0];
    }

    const filterHor = this.filterHorarioId();
    if (filterHor !== null) {
      return horList.find(h => h.id === Number(filterHor)) ?? horList[0];
    }

    const prevHor = this.previewHorarioId();
    if (prevHor !== null) {
      return horList.find(h => h.id === Number(prevHor)) ?? horList[0];
    }

    return horList[0];
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const id = Number(params.get('id') || 0);
      if (!id) {
        this.goBack();
        return;
      }
      this.actividadId.set(id);
      this.loadData(id);
    });
  }

  goBack(): void {
    if (typeof window !== 'undefined' && (window.history.state?.navigationId ?? 1) > 1) {
      this.location.back();
      return;
    }
    this.router.navigate(['/deportivo/actividades']);
  }

  loadData(id = this.actividadId()): void {
    if (!id) return;
    this.loading.set(true);
    this.svc.getInscritos(id).subscribe({
      next: res => {
        this.loading.set(false);
        if (res.success && res.data) {
          this.actividadNombre.set(res.data.actividad_nombre || `Actividad #${id}`);
          const inscritos = res.data.inscritos || [];
          const horarios = res.data.horarios || [];
          this.inscritosList.set(inscritos);
          this.horariosCatalog.set(horarios);
          this.planesCatalog.set(res.data.planes || []);

          // Inicializar horario de vista previa del mapa (priorizar uno con inscritos vigentes o plano)
          if (this.previewHorarioId() === null && horarios.length > 0) {
            const firstActiveWithSeat = inscritos.find(i => i.is_active && i.horario_id);
            const defaultHor =
              (firstActiveWithSeat
                ? horarios.find(h => h.id === firstActiveWithSeat.horario_id)
                : null) ??
              horarios.find(h => h.plano && (h.plano.posiciones?.length ?? 0) > 0) ??
              horarios[0];
            if (defaultHor) {
              this.previewHorarioId.set(defaultHor.id);
            }
          }

          // Si el socio seleccionado ya no existe, limpiar selección
          const selId = this.selectedInscritoId();
          if (selId && !inscritos.some(i => i.id === selId)) {
            this.selectedInscritoId.set(null);
          }
        }
        this.cdr.markForCheck();
      },
      error: () => {
        this.loading.set(false);
        this.cdr.markForCheck();
      },
    });
  }

  onFilterHorarioChange(val: number | null | undefined): void {
    const normalized = val ?? null;
    this.filterHorarioId.set(normalized);
    if (normalized !== null) {
      this.previewHorarioId.set(normalized);
    }
  }

  onPreviewHorarioChange(val: number | null): void {
    this.previewHorarioId.set(val);
  }

  countInscritosEnHorario(horarioId: number): number {
    return this.inscritosList().filter(
      i => i.is_active && Number(i.horario_id || 0) === horarioId
    ).length;
  }

  selectInscrito(item: ActividadInscritoItem, preferredTab?: 'lugar' | 'vigencia'): void {
    if (!this.canManageLugaresSocios) return;
    this.selectedInscritoId.set(item.id);
    this.editForm = {
      horario_id: item.horario_id,
      lugar_seleccionado: item.lugar_seleccionado ?? '',
      fecha_sesion: item.fecha_sesion ?? item.fecha_ingreso ?? '',
      fecha_fin_plan: item.fecha_fin_plan ?? '',
      plan_id: item.plan_id ?? null,
      plan_nombre: item.plan_nombre ?? '',
      nota: '',
    };

    if (preferredTab) {
      this.detailTab.set(preferredTab);
    } else {
      this.detailTab.set(this.usaMapaLugares() ? 'lugar' : 'vigencia');
    }
  }

  clearSelection(): void {
    this.selectedInscritoId.set(null);
  }

  readonly horarioSearchFn = (
    term: string,
    item: { label?: string; displayLabel?: string }
  ): boolean => {
    if (!term) return true;
    const normalize = (val: string) =>
      (val || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
    const haystack = normalize(item.displayLabel || item.label || '');
    const tokens = normalize(term).trim().split(/\s+/).filter(Boolean);
    return tokens.every(tok => haystack.includes(tok));
  };

  onEditHorarioChange(): void {
    const hor = this.horariosCatalog().find(
      h => h.id === Number(this.editForm.horario_id || 0)
    );
    if (!hor) {
      this.cdr.markForCheck();
      return;
    }
    const validSeats = this.getValidSeatLabels(hor);
    if (
      validSeats.length > 0 &&
      this.editForm.lugar_seleccionado &&
      !validSeats.includes(this.editForm.lugar_seleccionado)
    ) {
      this.editForm.lugar_seleccionado = '';
    } else if (validSeats.length === 0) {
      this.editForm.lugar_seleccionado = '';
    }
    this.cdr.markForCheck();
  }

  private getValidSeatLabels(hor: ActividadHorarioCatalogo | null): string[] {
    if (!hor) return [];
    if (hor.lugares_disponibles_catalogo?.length) {
      return hor.lugares_disponibles_catalogo;
    }
    if (hor.tiene_cupo && (hor.cupo_maximo ?? 0) > 0 && (hor.cupo_maximo ?? 0) <= 40) {
      return Array.from({ length: hor.cupo_maximo! }, (_, idx) => `${idx + 1}`);
    }
    return [];
  }

  /**
   * Construye el mapa 2D tanto en modo Vista General del Horario como en modo Edición de Socio.
   */
  buildSeatMap(): SeatMapView {
    const hor = this.activeMapHorario();
    if (!hor) {
      return {
        mode: 'none',
        areaName: null,
        totalSeats: 0,
        occupiedCount: 0,
        freeCount: 0,
        rows: [],
        numericSeats: [],
      };
    }

    const editingItem = this.selectedInscrito();
    const editingId = editingItem?.id ?? null;
    const targetHorarioId = hor.id;

    const checkStart = editingId
      ? this.editForm.fecha_sesion || '0000-01-01'
      : '0000-01-01';
    const checkEnd = editingId
      ? this.editForm.fecha_fin_plan || this.editForm.fecha_sesion || '9999-12-31'
      : '9999-12-31';

    const occupiedMap = new Map<string, { nombre: string; inscritoId: number }>();
    for (const ins of this.inscritosList()) {
      if (!ins.is_active || !ins.lugar_seleccionado) continue;
      if (editingId !== null && ins.id === editingId) continue;
      if (Number(ins.horario_id || 0) !== targetHorarioId) continue;

      if (editingId !== null) {
        const oStart = ins.fecha_sesion || '0000-01-01';
        const oEnd = ins.fecha_fin_plan || (ins.fecha_sesion ? oStart : '9999-12-31');
        if (oStart <= checkEnd && oEnd >= checkStart) {
          occupiedMap.set(ins.lugar_seleccionado, {
            nombre: ins.socio_nombre,
            inscritoId: ins.id,
          });
        }
      } else {
        occupiedMap.set(ins.lugar_seleccionado, {
          nombre: ins.socio_nombre,
          inscritoId: ins.id,
        });
      }
    }

    const currentSelected = editingId
      ? (this.editForm.lugar_seleccionado || '').trim()
      : '';
    const originalSeat =
      editingItem && Number(editingItem.horario_id || 0) === targetHorarioId
        ? (editingItem.lugar_seleccionado || '').trim()
        : '';

    let totalSeats = 0;
    let occupiedCount = 0;

    if (
      hor.plano &&
      hor.plano.filas > 0 &&
      hor.plano.columnas > 0 &&
      hor.plano.posiciones?.length
    ) {
      const posiciones = hor.plano.posiciones;
      const hasSeatsCol0 = posiciones.some(
        p =>
          p.columna_index === 0 &&
          p.tipo !== 'instructor' &&
          p.tipo !== 'vacio' &&
          p.is_active
      );

      const rows: SeatMapCellView[][] = [];
      for (let f = 0; f < hor.plano.filas; f++) {
        const rowCells: SeatMapCellView[] = [];
        for (let c = 0; c < hor.plano.columnas; c++) {
          if (c === 0 && !hasSeatsCol0) continue;

          const pos = posiciones.find(
            p => p.fila_index === f && p.columna_index === c
          );
          if (
            !pos ||
            !pos.is_active ||
            pos.tipo === 'vacio' ||
            pos.tipo === 'instructor'
          ) {
            rowCells.push({
              isBlank: true,
              label: '',
              isOccupied: false,
              occupiedBy: null,
              occupiedInscritoId: null,
              isSelected: false,
              isOriginalSeat: false,
            });
          } else {
            const lbl = (pos.etiqueta || '').trim();
            const occ = occupiedMap.get(lbl) ?? null;
            const isSel = editingId !== null && currentSelected === lbl;
            totalSeats++;
            if (occ || isSel) occupiedCount++;

            rowCells.push({
              isBlank: false,
              label: lbl,
              isOccupied: occ !== null,
              occupiedBy: occ?.nombre ?? null,
              occupiedInscritoId: occ?.inscritoId ?? null,
              isSelected: isSel,
              isOriginalSeat: editingId !== null && originalSeat === lbl,
            });
          }
        }
        if (rowCells.some(cell => !cell.isBlank)) {
          rows.push(rowCells);
        }
      }

      return {
        mode: 'matrix',
        areaName: hor.area_name,
        totalSeats,
        occupiedCount,
        freeCount: Math.max(0, totalSeats - occupiedCount),
        rows,
        numericSeats: [],
      };
    }

    if (
      hor.tiene_cupo &&
      (hor.cupo_maximo ?? 0) > 0 &&
      (hor.cupo_maximo ?? 0) <= 40
    ) {
      const numericSeats: SeatMapCellView[] = Array.from(
        { length: hor.cupo_maximo! },
        (_, idx) => {
          const lbl = `${idx + 1}`;
          const occ = occupiedMap.get(lbl) ?? null;
          const isSel = editingId !== null && currentSelected === lbl;
          totalSeats++;
          if (occ || isSel) occupiedCount++;
          return {
            isBlank: false,
            label: lbl,
            isOccupied: occ !== null,
            occupiedBy: occ?.nombre ?? null,
            occupiedInscritoId: occ?.inscritoId ?? null,
            isSelected: isSel,
            isOriginalSeat: editingId !== null && originalSeat === lbl,
          };
        }
      );

      return {
        mode: 'numeric',
        areaName: hor.area_name,
        totalSeats,
        occupiedCount,
        freeCount: Math.max(0, totalSeats - occupiedCount),
        rows: [],
        numericSeats,
      };
    }

    return {
      mode: 'none',
      areaName: hor.area_name,
      totalSeats: 0,
      occupiedCount: 0,
      freeCount: 0,
      rows: [],
      numericSeats: [],
    };
  }

  onSeatClick(cell: SeatMapCellView): void {
    if (cell.isBlank) return;

    // En modo Vista General: al hacer clic en un asiento ocupado, seleccionamos a ese socio
    if (!this.selectedInscritoId()) {
      if (cell.isOccupied && cell.occupiedInscritoId) {
        const target = this.inscritosList().find(
          i => i.id === cell.occupiedInscritoId
        );
        if (target) {
          this.selectInscrito(target, 'lugar');
        }
      }
      return;
    }

    // En modo Edición de Socio: clic en asiento libre lo asigna al socio
    if (cell.isOccupied) return;
    this.editForm.lugar_seleccionado = cell.label;
  }

  getSeatTooltip(cell: SeatMapCellView): string {
    if (!this.selectedInscritoId()) {
      return cell.isOccupied
        ? `${cell.label} · Reservado por ${cell.occupiedBy} (clic para gestionar)`
        : `${cell.label} · Lugar libre`;
    }
    if (cell.isOccupied) {
      return `${cell.label} · Ocupado por ${cell.occupiedBy}`;
    }
    if (cell.isSelected) {
      return `${cell.label} · Lugar seleccionado para el socio`;
    }
    return `Asignar lugar ${cell.label}`;
  }

  hasPendingChanges(item: ActividadInscritoItem): boolean {
    const origSeat = (item.lugar_seleccionado || '').trim();
    const newSeat = (this.editForm.lugar_seleccionado || '').trim();
    const origFecha = item.fecha_sesion ?? item.fecha_ingreso ?? '';
    const origFin = item.fecha_fin_plan ?? '';
    return (
      Number(this.editForm.horario_id || 0) !== Number(item.horario_id || 0) ||
      newSeat !== origSeat ||
      this.editForm.fecha_sesion !== origFecha ||
      this.editForm.fecha_fin_plan !== origFin ||
      (this.editForm.plan_id ?? null) !== (item.plan_id ?? null) ||
      this.editForm.nota.trim() !== '' ||
      !item.is_active
    );
  }

  getPlanEffectiveDays(plan: ActividadPlan): number {
    if (plan.vigencia_dias && Number(plan.vigencia_dias) > 0) {
      return Number(plan.vigencia_dias);
    }
    if (plan.num_clases && Number(plan.num_clases) > 1) {
      return Number(plan.num_clases) * 7;
    }
    return 1;
  }

  getCurrentInscritoPlanDays(item: ActividadInscritoItem): number {
    if (item.plan_vigencia_dias && item.plan_vigencia_dias > 0) {
      return item.plan_vigencia_dias;
    }
    if (this.editForm.plan_id) {
      const foundPlan = this.planesCatalog().find(
        p => p.id === this.editForm.plan_id
      );
      if (foundPlan) return this.getPlanEffectiveDays(foundPlan);
    }
    if (this.editForm.fecha_sesion && this.editForm.fecha_fin_plan) {
      const s = new Date(this.editForm.fecha_sesion + 'T12:00:00');
      const e = new Date(this.editForm.fecha_fin_plan + 'T12:00:00');
      if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && e >= s) {
        return Math.max(1, Math.round((e.getTime() - s.getTime()) / 86400000) + 1);
      }
    }
    return 1;
  }

  aplicarVigenciaDePlan(plan: ActividadPlan): void {
    const baseStartStr =
      this.editForm.fecha_sesion || new Date().toISOString().slice(0, 10);
    const startDt = new Date(baseStartStr + 'T12:00:00');
    if (isNaN(startDt.getTime())) return;

    const effDays = this.getPlanEffectiveDays(plan);
    this.editForm.fecha_sesion = startDt.toISOString().slice(0, 10);
    this.editForm.plan_id = plan.id ?? null;
    this.editForm.plan_nombre = plan.nombre;

    if (effDays <= 1) {
      this.editForm.fecha_fin_plan = '';
    } else {
      const endDt = new Date(startDt.getTime());
      endDt.setDate(endDt.getDate() + (effDays - 1));
      this.editForm.fecha_fin_plan = endDt.toISOString().slice(0, 10);
    }
  }

  aplazarPorDias(offsetDays: number, item: ActividadInscritoItem): void {
    const baseStartStr =
      this.editForm.fecha_sesion || new Date().toISOString().slice(0, 10);
    const startDt = new Date(baseStartStr + 'T12:00:00');
    if (isNaN(startDt.getTime())) return;

    const planDays = this.getCurrentInscritoPlanDays(item);
    startDt.setDate(startDt.getDate() + offsetDays);
    this.editForm.fecha_sesion = startDt.toISOString().slice(0, 10);

    if (planDays > 1 || this.editForm.fecha_fin_plan) {
      const span = Math.max(1, planDays - 1);
      const newEndDt = new Date(startDt.getTime());
      newEndDt.setDate(newEndDt.getDate() + span);
      this.editForm.fecha_fin_plan = newEndDt.toISOString().slice(0, 10);
    }
  }

  saveChanges(item: ActividadInscritoItem): void {
    const actId = this.actividadId();
    if (!actId) return;

    this.savingId.set(item.id);
    this.svc
      .updateInscrito(actId, item.id, {
        horario_id: this.editForm.horario_id,
        lugar_seleccionado: this.editForm.lugar_seleccionado.trim() || null,
        fecha_sesion: this.editForm.fecha_sesion || null,
        fecha_fin_plan: this.editForm.fecha_fin_plan || null,
        plan_id: this.editForm.plan_id,
        plan_nombre: this.editForm.plan_nombre || undefined,
        reactivar: true,
        nota: this.editForm.nota.trim() || null,
      })
      .subscribe({
        next: res => {
          this.savingId.set(null);
          if (res.success) {
            if (this.editForm.horario_id) {
              this.previewHorarioId.set(Number(this.editForm.horario_id));
            }
            this.selectedInscritoId.set(null);
            this.loadData(actId);
            Swal.fire({
              toast: true,
              position: 'top-end',
              icon: 'success',
              title: 'Cambios guardados correctamente',
              timer: 2200,
              showConfirmButton: false,
            });
          }
          this.cdr.markForCheck();
        },
        error: err => {
          this.savingId.set(null);
          Swal.fire({
            icon: 'warning',
            title: 'No se pudo actualizar',
            text:
              err?.error?.message ||
              'Verifica que el lugar no esté ocupado en esas fechas.',
            confirmButtonText: 'Entendido',
          });
          this.cdr.markForCheck();
        },
      });
  }

  async confirmLiberar(item: ActividadInscritoItem, event?: Event): Promise<void> {
    event?.stopPropagation();
    const actId = this.actividadId();
    if (!actId) return;

    const result = await Swal.fire({
      icon: 'question',
      title: item.lugar_seleccionado
        ? `¿Liberar lugar ${item.lugar_seleccionado} de ${item.socio_nombre}?`
        : `¿Dar de baja a ${item.socio_nombre}?`,
      input: 'text',
      inputLabel: 'Motivo (opcional)',
      inputPlaceholder: 'Ej. Cancelación solicitada por el socio',
      showCancelButton: true,
      confirmButtonText: item.lugar_seleccionado ? 'Sí, liberar lugar' : 'Sí, dar de baja',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#dc2626',
    });
    if (!result.isConfirmed) return;

    this.savingId.set(item.id);
    this.svc.liberarInscrito(actId, item.id, result.value || '').subscribe({
      next: () => {
        this.savingId.set(null);
        if (this.selectedInscritoId() === item.id) {
          this.selectedInscritoId.set(null);
        }
        this.loadData(actId);
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'success',
          title: item.lugar_seleccionado ? 'Lugar liberado' : 'Inscripción dada de baja',
          timer: 1800,
          showConfirmButton: false,
        });
      },
      error: err => {
        this.savingId.set(null);
        Swal.fire({
          icon: 'error',
          title: 'Error',
          text: err?.error?.message || 'No se pudo liberar el lugar.',
        });
      },
    });
  }
}
