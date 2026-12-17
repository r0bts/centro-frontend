import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  forwardRef,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

export function normalizeTime24(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const matchColon = trimmed.match(/^(\d{1,2})(?::(\d{1,2}))?(?::\d{1,2})?$/);
  if (matchColon) {
    const h = Math.min(23, Math.max(0, parseInt(matchColon[1], 10)));
    const mRaw = matchColon[2] ?? '00';
    const m = Math.min(59, Math.max(0, parseInt(mRaw.length === 1 ? `${mRaw}0` : mRaw, 10)));
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length <= 2) {
    const h = Math.min(23, Math.max(0, parseInt(digits, 10)));
    return `${String(h).padStart(2, '0')}:00`;
  }
  const hPart = digits.length === 3 ? digits.slice(0, 1) : digits.slice(0, 2);
  const mPart = digits.length === 3 ? digits.slice(1, 3) : digits.slice(2, 4);
  const h = Math.min(23, Math.max(0, parseInt(hPart, 10)));
  const m = Math.min(59, Math.max(0, parseInt(mPart, 10)));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

@Component({
  selector: 'app-time-24-input',
  standalone: true,
  imports: [CommonModule],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Time24InputComponent),
      multi: true,
    },
  ],
  template: `
    <div class="t24-wrap" [class.t24-compact]="compact">
      <input
        #inputEl
        type="text"
        inputmode="numeric"
        autocomplete="off"
        maxlength="5"
        placeholder="HH:mm"
        [class]="computedInputClasses"
        [disabled]="isDisabled"
        [attr.title]="titleAttr || null"
        [value]="displayText()"
        (input)="onRawInput($event)"
        (keydown)="onKeyDown($event)"
        (blur)="onInputBlur()"
      />
      @if (!compact) {
        <button
          type="button"
          class="t24-clock-btn"
          tabindex="-1"
          [disabled]="isDisabled"
          aria-label="Seleccionar hora (24 h)"
          (mousedown)="onClockMouseDown($event)"
        >
          <i class="bi bi-clock"></i>
        </button>
      }

      @if (isOpen()) {
        <div
          #popoverEl
          class="t24-popover shadow"
          [style.top.px]="popoverTop()"
          [style.left.px]="popoverLeft()"
          (mousedown)="$event.preventDefault()"
        >
          <div class="t24-popover-header">
            <span>Hora (24 h)</span>
            <span>Min</span>
          </div>
          <div class="t24-columns">
            <div #hoursCol class="t24-col">
              @for (hr of hoursList; track hr) {
                <button
                  type="button"
                  class="t24-opt"
                  [attr.data-hour]="hr"
                  [class.active]="selectedHour() === hr"
                  (click)="pickHour(hr)"
                >
                  {{ hr }}
                </button>
              }
            </div>
            <div class="t24-col">
              @for (mn of minutesOptions(); track mn) {
                <button
                  type="button"
                  class="t24-opt"
                  [class.active]="selectedMinute() === mn"
                  (click)="pickMinute(mn)"
                >
                  {{ mn }}
                </button>
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
      }
      .t24-wrap {
        position: relative;
        display: flex;
        align-items: center;
        width: 100%;
      }
      .t24-wrap:not(.t24-compact) input {
        padding-right: 1.9rem !important;
        font-variant-numeric: tabular-nums;
      }
      .t24-wrap.t24-compact input {
        font-variant-numeric: tabular-nums;
      }
      .t24-clock-btn {
        position: absolute;
        right: 0.45rem;
        top: 50%;
        transform: translateY(-50%);
        border: 0;
        background: transparent;
        color: #475569;
        padding: 0 0.2rem;
        line-height: 1;
        font-size: 0.85rem;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .t24-clock-btn:hover:not(:disabled) {
        color: #1d4ed8;
      }
      .t24-clock-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .t24-popover {
        position: fixed;
        z-index: 2050;
        width: 152px;
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 12px;
        overflow: hidden;
        user-select: none;
      }
      .t24-popover-header {
        display: grid;
        grid-template-columns: 1fr 1fr;
        text-align: center;
        font-size: 0.68rem;
        font-weight: 700;
        color: #64748b;
        background: #f8fafc;
        border-bottom: 1px solid #e2e8f0;
        padding: 5px 4px;
      }
      .t24-columns {
        display: grid;
        grid-template-columns: 1fr 1fr;
        height: 196px;
      }
      .t24-col {
        overflow-y: auto;
        padding: 4px;
        scrollbar-width: thin;
      }
      .t24-col:first-child {
        border-right: 1px solid #f1f5f9;
      }
      .t24-opt {
        display: block;
        width: 100%;
        border: 0;
        background: transparent;
        border-radius: 6px;
        padding: 4px 0;
        font-size: 0.8rem;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        color: #1e293b;
        text-align: center;
        cursor: pointer;
      }
      .t24-opt:hover {
        background: #eff6ff;
        color: #1d4ed8;
      }
      .t24-opt.active {
        background: #2563eb;
        color: #ffffff;
        font-weight: 700;
      }
    `,
  ],
})
export class Time24InputComponent implements ControlValueAccessor, OnChanges, OnDestroy {
  @Input() value: string | null | undefined = '';
  @Input() inputClass = 'form-control form-control-sm rounded-pill bg-white';
  @Input() invalid = false;
  @Input() textDanger = false;
  @Input() strikethrough = false;
  @Input() disabled = false;
  @Input() compact = false;
  @Input() titleAttr = '';

  @Output() valueChange = new EventEmitter<string>();

  @ViewChild('inputEl') inputRef?: ElementRef<HTMLInputElement>;
  @ViewChild('hoursCol') hoursColRef?: ElementRef<HTMLElement>;

  readonly hoursList: string[] = Array.from({ length: 24 }, (_, i) =>
    String(i).padStart(2, '0')
  );
  private readonly baseMinutes: string[] = Array.from({ length: 12 }, (_, i) =>
    String(i * 5).padStart(2, '0')
  );

  displayText = signal<string>('');
  isOpen = signal<boolean>(false);
  popoverTop = signal<number>(0);
  popoverLeft = signal<number>(0);

  private cvaDisabled = false;
  private lastCommitted = '';
  private onChangeFn: (val: string) => void = () => {};
  private onTouchedFn: () => void = () => {};
  private boundScrollClose = () => {
    if (this.isOpen()) this.isOpen.set(false);
  };

  constructor(private hostRef: ElementRef<HTMLElement>) {
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', this.boundScrollClose, true);
      window.addEventListener('resize', this.boundScrollClose);
    }
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', this.boundScrollClose, true);
      window.removeEventListener('resize', this.boundScrollClose);
    }
  }

  get isDisabled(): boolean {
    return this.disabled || this.cvaDisabled;
  }

  get computedInputClasses(): string {
    const classes = [this.inputClass];
    if (this.invalid) classes.push('border-danger');
    if (this.textDanger) classes.push('text-danger');
    if (this.strikethrough) classes.push('text-decoration-line-through');
    return classes.join(' ');
  }

  selectedHour(): string {
    const norm = normalizeTime24(this.displayText()) || '08:00';
    return norm.substring(0, 2);
  }

  selectedMinute(): string {
    const norm = normalizeTime24(this.displayText()) || '08:00';
    return norm.substring(3, 5);
  }

  minutesOptions(): string[] {
    const cur = this.selectedMinute();
    if (this.baseMinutes.includes(cur)) return this.baseMinutes;
    return [...this.baseMinutes, cur].sort();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['value']) {
      const norm = normalizeTime24(this.value);
      this.lastCommitted = norm;
      this.displayText.set(norm);
    }
  }

  writeValue(val: string | null | undefined): void {
    const norm = normalizeTime24(val);
    this.lastCommitted = norm;
    this.displayText.set(norm);
  }

  registerOnChange(fn: (val: string) => void): void {
    this.onChangeFn = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouchedFn = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.cvaDisabled = isDisabled;
  }

  onRawInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const raw = input.value;
    const prev = this.displayText();
    const isDeleting = raw.length < prev.length;

    const cleaned = raw.replace(/[^\d:]/g, '');
    let formatted = cleaned;

    if (!cleaned.includes(':')) {
      const digits = cleaned.replace(/\D/g, '').slice(0, 4);
      if (digits.length >= 3) {
        formatted = `${digits.slice(0, 2)}:${digits.slice(2)}`;
      } else if (digits.length === 2 && !isDeleting) {
        const hCand = parseInt(digits, 10);
        if (hCand <= 23) {
          formatted = `${digits}:`;
        } else {
          formatted = `0${digits[0]}:${digits[1]}`;
        }
      } else {
        formatted = digits;
      }
    } else {
      const [hRaw, ...rest] = cleaned.split(':');
      const mRaw = rest.join('').replace(/\D/g, '').slice(0, 2);
      formatted = `${hRaw.slice(0, 2)}:${mRaw}`;
    }

    input.value = formatted;
    this.displayText.set(formatted);

    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(formatted)) {
      this.commitValue(formatted);
    }
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.finalizeInput();
      this.isOpen.set(false);
      return;
    }
    if (event.key === 'Escape') {
      if (this.isOpen()) {
        event.preventDefault();
        event.stopPropagation();
        this.isOpen.set(false);
      }
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const delta = event.key === 'ArrowUp' ? 1 : -1;
      const input = event.target as HTMLInputElement;
      const pos = input.selectionStart ?? 0;
      const base = normalizeTime24(this.displayText()) || '08:00';
      let h = parseInt(base.slice(0, 2), 10);
      let m = parseInt(base.slice(3, 5), 10);

      if (pos <= 2) {
        h = (h + delta + 24) % 24;
      } else {
        const step = event.shiftKey ? 5 : 1;
        let total = h * 60 + m + delta * step;
        total = ((total % 1440) + 1440) % 1440;
        h = Math.floor(total / 60);
        m = total % 60;
      }

      const next = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      this.displayText.set(next);
      this.commitValue(next);
      queueMicrotask(() => {
        if (pos <= 2) {
          input.setSelectionRange(0, 2);
        } else {
          input.setSelectionRange(3, 5);
        }
      });
    }
  }

  onInputBlur(): void {
    this.finalizeInput();
    this.onTouchedFn();
  }

  private finalizeInput(): void {
    const raw = this.displayText().trim();
    if (!raw) {
      if (this.lastCommitted) {
        this.displayText.set(this.lastCommitted);
      }
      return;
    }
    const norm = normalizeTime24(raw);
    this.displayText.set(norm);
    if (norm) {
      this.commitValue(norm);
    }
  }

  private commitValue(next: string): void {
    if (next === this.lastCommitted) return;
    this.lastCommitted = next;
    this.onChangeFn(next);
    this.valueChange.emit(next);
  }

  onClockMouseDown(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.isDisabled) return;
    if (this.isOpen()) {
      this.isOpen.set(false);
      return;
    }
    this.openPopover();
  }

  private openPopover(): void {
    const el = this.inputRef?.nativeElement;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const popH = 228;
    const popW = 152;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= popH + 8 || rect.top < popH + 8
        ? rect.bottom + 4
        : rect.top - popH - 4;
    const left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, window.innerWidth - popW - 8)
    );
    this.popoverTop.set(top);
    this.popoverLeft.set(left);
    this.isOpen.set(true);

    setTimeout(() => {
      const col = this.hoursColRef?.nativeElement;
      const activeBtn = col?.querySelector<HTMLElement>(
        `[data-hour="${this.selectedHour()}"]`
      );
      if (col && activeBtn) {
        col.scrollTop = Math.max(0, activeBtn.offsetTop - 64);
      }
    }, 0);
  }

  pickHour(hr: string): void {
    const mn = this.selectedMinute();
    const next = `${hr}:${mn}`;
    this.displayText.set(next);
    this.commitValue(next);
  }

  pickMinute(mn: string): void {
    const hr = this.selectedHour();
    const next = `${hr}:${mn}`;
    this.displayText.set(next);
    this.commitValue(next);
    this.isOpen.set(false);
  }

  @HostListener('document:mousedown', ['$event'])
  onDocumentMouseDown(event: MouseEvent): void {
    if (!this.isOpen()) return;
    const target = event.target as Node | null;
    if (target && !this.hostRef.nativeElement.contains(target)) {
      this.isOpen.set(false);
    }
  }
}
