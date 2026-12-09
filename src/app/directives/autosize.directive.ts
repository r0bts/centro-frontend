import { AfterViewInit, Directive, ElementRef, HostListener, OnDestroy, Optional } from '@angular/core';
import { NgModel } from '@angular/forms';
import { Subscription } from 'rxjs';

@Directive({
  selector: '[appAutosize]',
  standalone: true
})
export class AutosizeDirective implements AfterViewInit, OnDestroy {
  private resizeObserver: ResizeObserver | null = null;
  private modelSub: Subscription | null = null;

  constructor(
    private el: ElementRef,
    @Optional() private ngModel: NgModel
  ) {}

  ngAfterViewInit() {
    this.adjust();
    // Re-adjust after a slight delay for initial binding, slide-over animations and accordions
    setTimeout(() => this.adjust(), 50);
    setTimeout(() => this.adjust(), 250);
    setTimeout(() => this.adjust(), 450);

    // Listen to programmatic ngModel updates (e.g., syncFromNetSuite or profile load)
    if (this.ngModel && this.ngModel.valueChanges) {
      this.modelSub = this.ngModel.valueChanges.subscribe(() => {
        setTimeout(() => this.adjust(), 0);
      });
    }

    // Listen to width changes (window resize, DevTools responsive mode, accordion expand)
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.adjust();
      });
      this.resizeObserver.observe(this.el.nativeElement);
    }
  }

  ngOnDestroy() {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }
    if (this.modelSub) {
      this.modelSub.unsubscribe();
    }
  }

  @HostListener('input')
  onInput() {
    this.adjust();
  }

  @HostListener('window:resize')
  onWindowResize() {
    this.adjust();
  }

  private adjust() {
    const textarea = this.el.nativeElement as HTMLTextAreaElement;
    if (textarea && (textarea.offsetParent !== null || textarea.getClientRects().length > 0)) {
      textarea.style.overflow = 'hidden';
      textarea.style.height = 'auto';
      textarea.style.height = Math.max(textarea.scrollHeight, 33) + 'px';
    }
  }
}
