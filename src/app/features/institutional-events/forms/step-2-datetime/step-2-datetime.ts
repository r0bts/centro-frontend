import { Component, ChangeDetectionStrategy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { NgSelectModule } from '@ng-select/ng-select';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { EventFormStateService } from '../../services/event-form-state.service';
import { EventModality } from '../../models/institutional-event.model';

@Component({
  selector: 'app-step-2-datetime',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, ReactiveFormsModule, NgSelectModule],
  templateUrl: './step-2-datetime.html',
  styleUrl: './step-2-datetime.scss',
})
export class Step2DatetimeComponent {
  readonly state = inject(EventFormStateService);

  get group() { return this.state.datetimeGroup; }

  /** Modalidad activa (reactiva). */
  readonly modalidad = toSignal(
    this.state.datetimeGroup.get('event_modality')!.valueChanges.pipe(
      map(v => v as EventModality)
    ),
    { initialValue: (this.state.datetimeGroup.get('event_modality')!.value as EventModality) ?? 'presencial' }
  );

  /** Nombre de la sede seleccionada en el Paso 1. */
  readonly sedeNombre = toSignal(
    this.state.identityGroup.get('location_id')!.valueChanges.pipe(
      map(id => this.state.locations().find(l => l.id === Number(id))?.name ?? 'la sede seleccionada')
    ),
    { initialValue: (() => {
        const id = this.state.identityGroup.get('location_id')?.value;
        return this.state.locations().find(l => l.id === Number(id))?.name ?? 'la sede seleccionada';
      })()
    }
  );

  selectModalidad(val: EventModality): void {
    this.group.get('event_modality')!.setValue(val);
  }

  get startDateOnly(): string {
    const val = this.group.get('start_date')?.value;
    if (!val) return '';
    return val.split('T')[0]?.split(' ')[0] || '';
  }

  get endDateOnly(): string {
    const val = this.group.get('end_date')?.value;
    if (!val) return '';
    return val.split('T')[0]?.split(' ')[0] || '';
  }

  onStartDateChange(event: Event): void {
    const date = (event.target as HTMLInputElement).value;
    if (!date) {
      this.group.get('start_date')?.setValue('');
      return;
    }
    this.group.get('start_date')?.setValue(`${date}T00:00`);
    this.group.get('start_date')?.markAsDirty();

    // Auto-rellenar Fecha de fin con el mismo día si está vacía o es anterior
    const currentEndDate = this.endDateOnly;
    if (!currentEndDate || currentEndDate < date) {
      this.group.get('end_date')?.setValue(`${date}T23:59`);
      this.group.get('end_date')?.markAsDirty();
    }
  }

  onEndDateChange(event: Event): void {
    const date = (event.target as HTMLInputElement).value;
    if (!date) {
      this.group.get('end_date')?.setValue('');
      return;
    }
    this.group.get('end_date')?.setValue(`${date}T23:59`);
    this.group.get('end_date')?.markAsDirty();
  }

  submitted = false;

  irSiguiente(): void {
    this.submitted = true;
    this.state.tryNext(this.group);
  }
  irAtras(): void { this.state.prev(); }
}
