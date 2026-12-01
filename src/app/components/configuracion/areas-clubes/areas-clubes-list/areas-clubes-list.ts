import {
  Component,
  OnInit,
  OnDestroy,
  ElementRef,
  signal,
  viewChild,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  output
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ImageCropperComponent, ImageCroppedEvent } from 'ngx-image-cropper';
import {
  AreaClubService,
  AreaConClubes,
  ClubAsignado,
  LayoutPorClub,
  Club
} from '../../../../services/area-club.service';
import Swal from 'sweetalert2';

interface PhotoModalTarget {
  area: AreaConClubes;
  club: Club;
  assignment: ClubAsignado;
}

@Component({
  selector: 'app-areas-clubes-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, ImageCropperComponent],
  templateUrl: './areas-clubes-list.html',
  styleUrls: ['./areas-clubes-list.scss']
})
export class AreasClubesListComponent implements OnInit, OnDestroy {
  openEditor = output<{ area: AreaConClubes; clubId: number; clubes: Club[] }>();

  readonly photoDialog = viewChild<ElementRef<HTMLDialogElement>>('photoDialog');
  readonly zoomDialog  = viewChild<ElementRef<HTMLDialogElement>>('zoomDialog');

  areas            = signal<AreaConClubes[]>([]);
  clubes           = signal<Club[]>([]);
  loading          = signal(true);
  error            = signal('');
  search           = signal('');
  saving           = signal<number | null>(null);
  canManageCatalog = signal(false);
  manageCatalog    = signal(false);

  // ── Estado para Foto Vertical (9:16) + Cropper + Zoom ──
  photoTarget     = signal<PhotoModalTarget | null>(null);
  photoStep       = signal<'dropzone' | 'crop'>('dropzone');
  isDragOver      = signal(false);
  draggingCellKey = signal<string | null>(null);
  cropSourceUrl   = signal<string | null>(null);
  photoUploading  = signal(false);
  photoError      = signal<string | null>(null);
  zoomOpen        = signal(false);
  zoomScale       = signal<1 | 2>(1);

  private croppedBlob: Blob | null = null;
  private photoPressedOutside = false;
  private zoomPressedOutside = false;
  private readonly supportsNativeClosedBy =
    typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
  private readonly MAX_RAW_INPUT_BYTES = 25 * 1024 * 1024; // 25 MB antes de recortar (cámaras móviles de alta resolución)
  private readonly MAX_UPLOAD_BYTES = 5 * 1024 * 1024;     // 5 MB ya recortado

  constructor(private areaClubSvc: AreaClubService, private cdr: ChangeDetectorRef) {}

  ngOnInit(): void { this.loadAreas(); }

  ngOnDestroy(): void {
    this.revokeCropUrl();
  }

  loadAreas(): void {
    this.loading.set(true);
    this.error.set('');
    this.areaClubSvc.getAreas(this.manageCatalog()).subscribe({
      next: res => {
        if (res.success) {
          this.areas.set(res.data.areas);
          this.clubes.set(res.data.clubes);
          this.canManageCatalog.set(!!res.data.can_manage_catalog);
        } else {
          this.error.set(res.message);
        }
        this.loading.set(false);
        this.cdr.markForCheck();
      },
      error: () => {
        this.error.set('Error al cargar las áreas.');
        this.loading.set(false);
        this.cdr.markForCheck();
      }
    });
  }

  toggleManageCatalog(): void {
    this.manageCatalog.set(!this.manageCatalog());
    this.loadAreas();
  }

  toggleAreaDeportiva(area: AreaConClubes): void {
    if (this.saving() !== null) return;
    const nextVal = !area.es_deportiva;
    this.saving.set(area.id);
    this.areaClubSvc.toggleDeportiva(area.id, nextVal).subscribe({
      next: res => {
        if (res.success) {
          const updated = this.areas().map(a =>
            a.id === area.id
              ? { ...a, es_deportiva: nextVal, clubes: nextVal ? a.clubes : [] }
              : a
          );
          this.areas.set(updated);
        } else {
          Swal.fire('Aviso', res.message || 'No se pudo actualizar el área', 'warning');
        }
        this.saving.set(null);
        this.cdr.markForCheck();
      },
      error: err => {
        const msg = err?.error?.message || 'No se pudo actualizar la visibilidad del área.';
        Swal.fire('Aviso', msg, 'warning');
        this.saving.set(null);
        this.cdr.markForCheck();
      }
    });
  }

  get filteredAreas(): AreaConClubes[] {
    const q = this.search().toLowerCase().trim();
    if (!q) return this.areas();
    return this.areas().filter(a => a.name.toLowerCase().includes(q));
  }

  getClubAssignment(area: AreaConClubes, clubId: number): ClubAsignado | null {
    return area.clubes.find(c => c.acceso_club_id === clubId) ?? null;
  }

  hasClub(area: AreaConClubes, clubId: number): boolean {
    return !!this.getClubAssignment(area, clubId);
  }

  getPhotoUrl(area: AreaConClubes, clubId: number): string | null {
    const assignment = this.getClubAssignment(area, clubId);
    return this.areaClubSvc.resolveImageUrl(assignment?.image_url ?? null);
  }

  getCurrentTargetPhotoUrl(): string | null {
    const target = this.photoTarget();
    return this.areaClubSvc.resolveImageUrl(target?.assignment.image_url ?? null);
  }

  isSaving(areaId: number): boolean {
    return this.saving() === areaId;
  }

  toggleClub(area: AreaConClubes, clubId: number): void {
    if (this.saving() !== null) return;
    this.saving.set(area.id);
    this.areaClubSvc.assignClub(area.id, clubId).subscribe({
      next: res => {
        if (res.success && res.data) {
          const updatedAreas = this.areas().map(a => {
            if (a.id !== area.id) return a;
            let clubes = [...a.clubes];
            if (res.data!.action === 'assigned') {
              const clubName = this.clubes().find(c => c.id === clubId)?.name ?? '';
              clubes.push({
                area_club_id: res.data!.id!,
                acceso_club_id: clubId,
                club_name: clubName,
                image_url: null
              });
            } else {
              clubes = clubes.filter(c => c.acceso_club_id !== clubId);
            }
            return { ...a, clubes };
          });
          this.areas.set(updatedAreas);
          this.cdr.markForCheck();
        }
        this.saving.set(null);
        this.cdr.markForCheck();
      },
      error: () => {
        Swal.fire('Error', 'No se pudo actualizar la asignación', 'error');
        this.saving.set(null);
        this.cdr.markForCheck();
      }
    });
  }

  getLayoutForClub(area: AreaConClubes, clubId: number): LayoutPorClub | null {
    return area.layouts_por_club?.find(l => l.acceso_club_id === clubId) ?? null;
  }

  onOpenEditor(area: AreaConClubes, clubId: number): void {
    this.openEditor.emit({ area, clubId, clubes: this.clubes() });
  }

  trackByArea(_: number, area: AreaConClubes): number {
    return area.id;
  }

  // ─────────────────────────────────────────────────────────────
  // Gestión de Foto Vertical (9:16) con Drag & Drop y Recorte
  // ─────────────────────────────────────────────────────────────

  openPhotoModal(area: AreaConClubes, club: Club): void {
    const assignment = this.getClubAssignment(area, club.id);
    if (!assignment) return;

    this.revokeCropUrl();
    this.croppedBlob = null;
    this.photoError.set(null);
    this.isDragOver.set(false);
    this.photoStep.set('dropzone');
    this.photoTarget.set({ area, club, assignment });
    this.openDialogElement();
  }

  closePhotoModal(): void {
    this.closeZoomModal();
    const dlg = this.photoDialog()?.nativeElement;
    if (dlg?.open) {
      dlg.close();
    } else {
      this.cleanupPhotoState();
    }
  }

  onDialogClosed(): void {
    const dlg = this.photoDialog()?.nativeElement;
    if (dlg) {
      dlg.returnValue = '';
    }
    this.cleanupPhotoState();
  }

  openZoomModal(event?: Event): void {
    event?.stopPropagation();
    if (!this.getCurrentTargetPhotoUrl()) return;
    this.zoomScale.set(1);
    this.zoomOpen.set(true);
    this.cdr.detectChanges();
    const zDlg = this.zoomDialog()?.nativeElement;
    if (zDlg && !zDlg.open) {
      zDlg.showModal();
    }
  }

  closeZoomModal(): void {
    const zDlg = this.zoomDialog()?.nativeElement;
    if (zDlg?.open) {
      zDlg.close();
    } else {
      this.zoomOpen.set(false);
      this.zoomScale.set(1);
    }
  }

  onZoomDialogClosed(): void {
    const zDlg = this.zoomDialog()?.nativeElement;
    if (zDlg) {
      zDlg.returnValue = '';
    }
    this.zoomOpen.set(false);
    this.zoomScale.set(1);
    this.cdr.markForCheck();
  }

  toggleZoomScale(): void {
    this.zoomScale.set(this.zoomScale() === 1 ? 2 : 1);
  }

  private isPointerOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
    const r = dialog.getBoundingClientRect();
    return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
  }

  onPhotoDialogPointerDown(event: PointerEvent): void {
    if (this.supportsNativeClosedBy || this.photoUploading() || this.photoStep() === 'crop') {
      this.photoPressedOutside = false;
      return;
    }
    const dlg = this.photoDialog()?.nativeElement;
    this.photoPressedOutside = !!dlg && event.target === dlg && this.isPointerOutsideDialog(event, dlg);
  }

  onPhotoDialogPointerUp(event: PointerEvent): void {
    if (this.supportsNativeClosedBy || !this.photoPressedOutside || this.photoUploading() || this.photoStep() === 'crop') {
      this.photoPressedOutside = false;
      return;
    }
    const dlg = this.photoDialog()?.nativeElement;
    if (dlg && event.target === dlg && this.isPointerOutsideDialog(event, dlg)) {
      dlg.close();
    }
    this.photoPressedOutside = false;
  }

  onZoomDialogPointerDown(event: PointerEvent): void {
    if (this.supportsNativeClosedBy) {
      this.zoomPressedOutside = false;
      return;
    }
    const dlg = this.zoomDialog()?.nativeElement;
    this.zoomPressedOutside = !!dlg && event.target === dlg && this.isPointerOutsideDialog(event, dlg);
  }

  onZoomDialogPointerUp(event: PointerEvent): void {
    if (this.supportsNativeClosedBy || !this.zoomPressedOutside) {
      this.zoomPressedOutside = false;
      return;
    }
    const dlg = this.zoomDialog()?.nativeElement;
    if (dlg && event.target === dlg && this.isPointerOutsideDialog(event, dlg)) {
      dlg.close();
    }
    this.zoomPressedOutside = false;
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.startCropWithFile(file);
  }

  onModalDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragOver.set(true);
  }

  onModalDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.isDragOver.set(false);
  }

  onModalDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragOver.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    this.startCropWithFile(file);
  }

  cellKey(areaId: number, clubId: number): string {
    return `${areaId}_${clubId}`;
  }

  onCellDragOver(event: DragEvent, areaId: number, clubId: number): void {
    event.preventDefault();
    const key = this.cellKey(areaId, clubId);
    if (this.draggingCellKey() !== key) {
      this.draggingCellKey.set(key);
    }
  }

  onCellDragLeave(event: DragEvent, areaId: number, clubId: number): void {
    event.preventDefault();
    if (this.draggingCellKey() === this.cellKey(areaId, clubId)) {
      this.draggingCellKey.set(null);
    }
  }

  onCellDrop(event: DragEvent, area: AreaConClubes, club: Club): void {
    event.preventDefault();
    this.draggingCellKey.set(null);
    const assignment = this.getClubAssignment(area, club.id);
    if (!assignment) return;

    const file = event.dataTransfer?.files?.[0];
    if (!file) return;

    this.photoTarget.set({ area, club, assignment });
    this.photoError.set(null);
    this.openDialogElement();
    this.startCropWithFile(file);
  }

  private startCropWithFile(file: File): void {
    this.photoError.set(null);

    if (!file.type.startsWith('image/')) {
      this.photoError.set('Selecciona un archivo de imagen válido (JPG, PNG o WEBP).');
      return;
    }

    if (file.size > this.MAX_RAW_INPUT_BYTES) {
      this.photoError.set('La imagen original supera los 25 MB. Elige un archivo más ligero.');
      return;
    }

    this.revokeCropUrl();
    this.croppedBlob = null;
    this.cropSourceUrl.set(URL.createObjectURL(file));
    this.photoStep.set('crop');
    this.cdr.markForCheck();
  }

  onImageCropped(event: ImageCroppedEvent): void {
    this.croppedBlob = event.blob ?? null;
  }

  onLoadImageFailed(): void {
    this.photoError.set('No se pudo cargar la imagen seleccionada. Intenta con JPG, PNG o WEBP.');
    this.cancelCropStep();
  }

  cancelCropStep(): void {
    this.revokeCropUrl();
    this.croppedBlob = null;
    this.photoStep.set('dropzone');
    this.cdr.markForCheck();
  }

  applyCropAndUpload(): void {
    const target = this.photoTarget();
    if (!target || !this.croppedBlob || this.photoUploading()) return;

    if (this.croppedBlob.size > this.MAX_UPLOAD_BYTES) {
      this.photoError.set('La imagen recortada supera el límite de 5 MB.');
      return;
    }

    const file = new File(
      [this.croppedBlob],
      `area-${target.area.id}-club-${target.club.id}.jpg`,
      { type: this.croppedBlob.type || 'image/jpeg' }
    );

    this.photoUploading.set(true);
    this.photoError.set(null);

    this.areaClubSvc.uploadPhoto(target.assignment.area_club_id, file).subscribe({
      next: res => {
        this.photoUploading.set(false);
        if (res.success && res.data) {
          this.updateAssignmentPhotoInState(
            target.area.id,
            target.club.id,
            res.data.image_url
          );
          this.closePhotoModal();
          Swal.fire({
            toast: true,
            position: 'top-end',
            icon: 'success',
            title: 'Foto vertical guardada',
            timer: 2000,
            showConfirmButton: false
          });
        } else {
          this.photoError.set(res.message || 'No se pudo subir la imagen.');
        }
        this.cdr.markForCheck();
      },
      error: err => {
        this.photoUploading.set(false);
        this.photoError.set(err?.error?.message || 'Error al subir la foto del área.');
        this.cdr.markForCheck();
      }
    });
  }

  deleteCurrentPhoto(): void {
    const target = this.photoTarget();
    if (!target || !target.assignment.image_url || this.photoUploading()) return;

    this.photoUploading.set(true);
    this.photoError.set(null);

    this.areaClubSvc.deletePhoto(target.assignment.area_club_id).subscribe({
      next: res => {
        this.photoUploading.set(false);
        if (res.success) {
          this.updateAssignmentPhotoInState(target.area.id, target.club.id, null);
          Swal.fire({
            toast: true,
            position: 'top-end',
            icon: 'success',
            title: 'Foto eliminada',
            timer: 1800,
            showConfirmButton: false
          });
        } else {
          this.photoError.set(res.message || 'No se pudo eliminar la foto.');
        }
        this.cdr.markForCheck();
      },
      error: err => {
        this.photoUploading.set(false);
        this.photoError.set(err?.error?.message || 'Error al eliminar la foto del área.');
        this.cdr.markForCheck();
      }
    });
  }

  private updateAssignmentPhotoInState(areaId: number, clubId: number, imageUrl: string | null): void {
    const updatedAreas = this.areas().map(a => {
      if (a.id !== areaId) return a;
      const clubes = a.clubes.map(c =>
        c.acceso_club_id === clubId ? { ...c, image_url: imageUrl } : c
      );
      return { ...a, clubes };
    });
    this.areas.set(updatedAreas);

    const current = this.photoTarget();
    if (current && current.area.id === areaId && current.club.id === clubId) {
      const refreshedArea = updatedAreas.find(a => a.id === areaId) ?? current.area;
      const refreshedAssignment = refreshedArea.clubes.find(c => c.acceso_club_id === clubId) ?? current.assignment;
      this.photoTarget.set({
        area: refreshedArea,
        club: current.club,
        assignment: refreshedAssignment
      });
    }
  }

  private openDialogElement(): void {
    this.cdr.detectChanges();
    const dlg = this.photoDialog()?.nativeElement;
    if (dlg && !dlg.open) {
      dlg.showModal();
    }
  }

  private cleanupPhotoState(): void {
    this.revokeCropUrl();
    this.croppedBlob = null;
    this.photoUploading.set(false);
    this.photoError.set(null);
    this.isDragOver.set(false);
    this.zoomOpen.set(false);
    this.zoomScale.set(1);
    this.photoStep.set('dropzone');
    this.photoTarget.set(null);
    this.cdr.markForCheck();
  }

  private revokeCropUrl(): void {
    const url = this.cropSourceUrl();
    if (url?.startsWith('blob:')) {
      URL.revokeObjectURL(url);
    }
    this.cropSourceUrl.set(null);
  }
}
