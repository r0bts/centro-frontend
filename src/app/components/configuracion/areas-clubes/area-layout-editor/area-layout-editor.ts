import {
  Component, OnInit, OnChanges, SimpleChanges, Input,
  signal, ChangeDetectionStrategy, ChangeDetectorRef, output, computed
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  AreaClubService,
  LayoutPosition,
  AreaConClubes,
  Club
} from '../../../../services/area-club.service';
import Swal from 'sweetalert2';

/** Celda del grid en memoria */
interface GridCell {
  fila: number;
  columna: number;
  etiqueta: string;
  tipo: 'instructor' | 'lugar' | 'vacio';
}

@Component({
  selector: 'app-area-layout-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
  templateUrl: './area-layout-editor.html',
  styleUrls: ['./area-layout-editor.scss']
})
export class AreaLayoutEditorComponent implements OnInit, OnChanges {
  @Input() area!: AreaConClubes;
  /** Lista de todos los clubes disponibles (para el selector) */
  @Input() clubes: Club[] = [];
  /** Club con el que debe iniciarse el editor */
  @Input() initialClubId: number = 0;

  /** Emite cuando se cierra el editor */
  close = output<void>();
  /** Emite cuando el layout se guardó (para actualizar la lista) */
  saved = output<AreaConClubes>();

  // ── Configuración del plano ────────────────────────────────
  nombre   = signal('Plano principal');
  filas    = signal(4);
  columnas = signal(6);
  loading  = signal(true);
  saving   = signal(false);
  layoutId = signal<number | null>(null);

  /** Club actualmente seleccionado en el editor */
  selectedClubId = signal<number>(0);

  /** Clubs asignados a esta área (para el selector) */
  get areaClubs(): Club[] {
    return this.clubes.filter(c => this.area?.clubes?.some(ac => ac.acceso_club_id === c.id));
  }

  // ── Grid en memoria ────────────────────────────────────────
  grid = signal<GridCell[][]>([]);

  constructor(
    private areaClubSvc: AreaClubService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this._initClub();
    this.loadLayout();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['area'] && !changes['area'].firstChange) {
      this._initClub();
      this.loadLayout();
    }
  }

  private _initClub(): void {
    // Usar el club indicado por el padre, o el primero asignado al área
    const preferred = this.initialClubId > 0 ? this.initialClubId : (this.area?.clubes?.[0]?.acceso_club_id ?? 0);
    if (this.selectedClubId() === 0 || !this.area?.clubes?.some(ac => ac.acceso_club_id === this.selectedClubId())) {
      this.selectedClubId.set(preferred);
    }
  }

  // ─────────────────────────────────────────────────────────
  // Cambio de club en el selector → recargar plano
  // ─────────────────────────────────────────────────────────
  onClubChange(clubId: number): void {
    this.selectedClubId.set(+clubId);
    this.layoutId.set(null);
    this.nombre.set('Plano principal');
    this.filas.set(4);
    this.columnas.set(6);
    this.loadLayout();
  }

  // ─────────────────────────────────────────────────────────
  // Carga el layout existente o genera uno vacío (normalizando legado donde Col 0 era el instructor lateral)
  // ─────────────────────────────────────────────────────────
  loadLayout(): void {
    if (!this.area) return;
    this.loading.set(true);
    this.areaClubSvc.getLayout(this.area.id, this.selectedClubId()).subscribe({
      next: res => {
        if (res.success && res.data.layout) {
          const l = res.data.layout;
          const rawPositions = res.data.positions ?? [];
          const normalized = this.normalizeLegacyPositions(l.filas, l.columnas, rawPositions);
          this.layoutId.set(l.id);
          this.nombre.set(l.nombre);
          this.filas.set(normalized.filas);
          this.columnas.set(normalized.columnas);
          this.buildGrid(normalized.positions);
        } else {
          // Sin layout: construir grid vacío con defaults (Instructor arriba, como en la App)
          this.layoutId.set(null);
          this.buildGrid([]);
        }
        this.loading.set(false);
        this.cdr.markForCheck();
      },
      error: () => {
        this.buildGrid([]);
        this.loading.set(false);
        this.cdr.markForCheck();
      }
    });
  }

  /**
   * Si el plano venía del formato anterior (donde toda la Columna 0 se usaba solo para poner al Instructor a la izquierda),
   * desplaza las columnas de lugares 1 posición a la izquierda (Col 1..N -> Col 0..N-1) para que el plano coincida 1:1
   * con la App ArzSuite (píldora INSTRUCTOR centrada en la parte superior y lugares debajo).
   */
  private normalizeLegacyPositions(
    rawFilas: number,
    rawColumnas: number,
    positions: LayoutPosition[]
  ): { filas: number; columnas: number; positions: LayoutPosition[] } {
    if (!positions.length) {
      return { filas: rawFilas, columnas: rawColumnas, positions: [] };
    }
    const hasSeatInCol0 = positions.some(
      p => p.columna_index === 0 && p.tipo === 'lugar' && p.is_active
    );
    const hasInstructorInCol0 = positions.some(
      p => p.columna_index === 0 && p.tipo === 'instructor'
    );

    if (!hasSeatInCol0 && (hasInstructorInCol0 || rawColumnas > 1)) {
      const shifted: LayoutPosition[] = positions
        .filter(p => p.columna_index > 0 && p.tipo !== 'instructor')
        .map(p => ({
          ...p,
          columna_index: p.columna_index - 1,
        }));
      return {
        filas: rawFilas,
        columnas: Math.max(1, rawColumnas - 1),
        positions: shifted,
      };
    }

    // Si ya tiene lugares desde Col 0 (ej. Salón de Spinning donde Instructor estaba incrustado en una celda),
    // convertir celdas de tipo 'instructor' en espacio vacío ('vacio') porque el Instructor ahora está fijo arriba
    const cleaned = positions.map(p =>
      p.tipo === 'instructor'
        ? { ...p, tipo: 'vacio' as const, etiqueta: '', is_active: false }
        : p
    );
    return {
      filas: rawFilas,
      columnas: rawColumnas,
      positions: cleaned,
    };
  }

  // ─────────────────────────────────────────────────────────
  // Construye (o reconstruye) el grid en memoria (todas las celdas son lugares o huecos; INSTRUCTOR está arriba)
  // ─────────────────────────────────────────────────────────
  buildGrid(savedPositions: LayoutPosition[]): void {
    const f = this.filas();
    const c = this.columnas();

    const posMap: Map<string, LayoutPosition> = new Map();
    savedPositions.forEach(p => posMap.set(`${p.fila_index}-${p.columna_index}`, p));
    const isFreshEmpty = savedPositions.length === 0;

    const newGrid: GridCell[][] = [];
    for (let fi = 0; fi < f; fi++) {
      const row: GridCell[] = [];
      for (let ci = 0; ci < c; ci++) {
        const key = `${fi}-${ci}`;
        if (posMap.has(key)) {
          const saved = posMap.get(key)!;
          const isLugar = saved.is_active !== false && saved.tipo === 'lugar';
          row.push({
            fila: fi,
            columna: ci,
            etiqueta: isLugar ? (saved.etiqueta || this.autoLabel(fi, ci)) : '',
            tipo: isLugar ? 'lugar' : 'vacio',
          });
        } else {
          row.push({
            fila: fi,
            columna: ci,
            etiqueta: isFreshEmpty ? this.autoLabel(fi, ci) : '',
            tipo: isFreshEmpty ? 'lugar' : 'vacio',
          });
        }
      }
      newGrid.push(row);
    }
    this.grid.set(newGrid);
  }

  /** Genera etiqueta automática: A1, A2, B1, B2... empezando desde columna 0 -> 1 */
  autoLabel(fila: number, columna: number): string {
    const letra = String.fromCharCode(65 + fila); // A, B, C...
    return `${letra}${columna + 1}`;              // A1, A2, B3...
  }

  // ─────────────────────────────────────────────────────────
  // Click en celda: activa / desactiva lugar igual que las píldoras de la App
  // ─────────────────────────────────────────────────────────
  onCellClick(cell: GridCell): void {
    if (this.saving()) return;

    if (cell.tipo === 'lugar') {
      cell.tipo     = 'vacio';
      cell.etiqueta = '';
    } else {
      cell.tipo     = 'lugar';
      cell.etiqueta = cell.etiqueta?.trim() || this.autoLabel(cell.fila, cell.columna);
    }
    this.grid.set([...this.grid()]);
  }

  /** Permite renombrar todas las etiquetas activas consecutivamente (ej. B1..B14 o A1, A2...) */
  renumerarEtiquetas(modo: 'filas' | 'consecutivo', prefijo = 'B'): void {
    let seq = 1;
    const updated = this.grid().map((row, fi) =>
      row.map((cell, ci) => {
        if (cell.tipo !== 'lugar') return cell;
        const etiqueta = modo === 'consecutivo'
          ? `${prefijo}${seq++}`
          : this.autoLabel(fi, ci);
        return { ...cell, etiqueta };
      })
    );
    this.grid.set(updated);
  }

  // ─────────────────────────────────────────────────────────
  // Al cambiar filas/columnas: reconstruir el grid
  // ─────────────────────────────────────────────────────────
  onDimensionChange(): void {
    const f = Math.max(1, Math.min(50, this.filas()));
    const c = Math.max(1, Math.min(30, this.columnas()));
    this.filas.set(f);
    this.columnas.set(c);

    const current: LayoutPosition[] = [];
    this.grid().forEach(row => row.forEach(cell => {
      current.push({
        fila_index: cell.fila,
        columna_index: cell.columna,
        etiqueta: cell.etiqueta,
        tipo: cell.tipo === 'lugar' ? 'lugar' : 'vacio',
        is_active: cell.tipo === 'lugar',
      });
    }));
    this.buildGrid(current);
  }

  // ─────────────────────────────────────────────────────────
  // Guardar el plano
  // ─────────────────────────────────────────────────────────
  saveLayout(): void {
    if (this.saving()) return;
    this.saving.set(true);

    const positions: LayoutPosition[] = [];
    this.grid().forEach(row => row.forEach(cell => {
      positions.push({
        fila_index: cell.fila,
        columna_index: cell.columna,
        etiqueta: cell.etiqueta,
        tipo: cell.tipo,
        is_active: cell.tipo !== 'vacio'
      });
    }));

    this.areaClubSvc.saveLayout({
      area_id:        this.area.id,
      acceso_club_id: this.selectedClubId(),
      nombre:         this.nombre(),
      filas:          this.filas(),
      columnas:       this.columnas(),
      positions
    }).subscribe({
      next: res => {
        this.saving.set(false);
        if (res.success && res.data) {
          this.layoutId.set(res.data.layout_id);
          Swal.fire({
            icon: 'success',
            title: 'Plano guardado',
            text: `${res.data.lugares_activos} lugares en el plano`,
            timer: 2000,
            showConfirmButton: false
          });
          const updated: AreaConClubes = {
            ...this.area,
            layouts_por_club: [
              ...(this.area.layouts_por_club ?? []).filter(l => l.acceso_club_id !== this.selectedClubId()),
              {
                acceso_club_id: this.selectedClubId(),
                has_layout: true,
                layout_id: res.data.layout_id,
                filas: this.filas(),
                columnas: this.columnas(),
              }
            ]
          };
          this.saved.emit(updated);
        } else {
          Swal.fire('Error', res.message, 'error');
        }
        this.cdr.markForCheck();
      },
      error: () => {
        this.saving.set(false);
        Swal.fire('Error', 'No se pudo guardar el plano', 'error');
        this.cdr.markForCheck();
      }
    });
  }

  // ─────────────────────────────────────────────────────────
  // Eliminar el plano
  // ─────────────────────────────────────────────────────────
  deleteLayout(): void {
    if (!this.layoutId()) return;
    Swal.fire({
      title: '¿Eliminar plano?',
      text: 'Se borrarán todas las posiciones configuradas.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#dc3545'
    }).then(result => {
      if (!result.isConfirmed) return;
      this.areaClubSvc.deleteLayout(this.layoutId()!).subscribe({
        next: () => {
          this.layoutId.set(null);
          this.buildGrid([]);
          Swal.fire({ icon: 'success', title: 'Plano eliminado', timer: 1500, showConfirmButton: false });
          this.cdr.markForCheck();
        },
        error: () => Swal.fire('Error', 'No se pudo eliminar el plano', 'error')
      });
    });
  }

  // ─────────────────────────────────────────────────────────
  // Helpers visuales
  // ─────────────────────────────────────────────────────────
  cellClass(cell: GridCell): string {
    if (cell.tipo === 'lugar') return 'cell-lugar';
    return 'cell-vacio';
  }

  get lugaresActivos(): number {
    return this.grid().flat().filter(c => c.tipo === 'lugar').length;
  }

  get rowRange(): number[] {
    return Array.from({ length: this.filas() }, (_, i) => i);
  }

  get colRange(): number[] {
    return Array.from({ length: this.columnas() }, (_, i) => i);
  }

  onClose(): void {
    this.close.emit();
  }
}
