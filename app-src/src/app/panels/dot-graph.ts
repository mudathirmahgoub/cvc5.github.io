import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  input,
  signal,
  viewChild,
} from '@angular/core';

/** Graphs larger than this are slow to lay out: they are offered as a file instead. */
const MAX_DOT_CHARS = 400_000;

/**
 * A proof in DOT, drawn by Graphviz (compiled to WebAssembly, loaded on demand).
 *
 *   <app-dot-graph [dot]="'digraph { a -> b }'" />
 */
@Component({
  selector: 'app-dot-graph',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tools">
      <button
        type="button"
        class="icon-btn"
        title="Zoom out"
        aria-label="Zoom out"
        (click)="zoom(1 / 1.25)"
      >
        <i class="codicon codicon-zoom-out" aria-hidden="true"></i>
      </button>
      <span class="scale">{{ (scale() * 100).toFixed(0) }}%</span>
      <button
        type="button"
        class="icon-btn"
        title="Zoom in"
        aria-label="Zoom in"
        (click)="zoom(1.25)"
      >
        <i class="codicon codicon-zoom-in" aria-hidden="true"></i>
      </button>
      <button type="button" class="btn btn-small" (click)="fit()">Fit</button>
      <button type="button" class="btn btn-small" (click)="scale.set(1)">100%</button>
    </div>
    <div #canvas class="canvas">
      @switch (state()) {
        @case ('drawing') {
          <div class="empty"><span class="spinner"></span> Drawing the graph…</div>
        }
        @case ('large') {
          <div class="empty">
            <p>This graph is too large to draw here. Download it, or show it as text.</p>
          </div>
        }
        @case ('failed') {
          <div class="notice notice-error">The graph could not be drawn: {{ error() }}</div>
        }
      }
      <div #svg class="svg" [style.zoom]="scale()"></div>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
    }
    .tools {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px 6px;
      border-bottom: 1px solid var(--border);
    }
    .scale {
      min-width: 44px;
      color: var(--text-muted);
      font-size: 12px;
      text-align: center;
    }
    .canvas {
      flex: 1;
      overflow: auto;
      /* Graphviz draws black on white. */
      background: #ffffff;
      color: #1b1f24;
    }
    .svg {
      width: max-content;
      padding: 12px;
    }
  `,
})
export class DotGraph {
  readonly dot = input('');
  protected readonly state = signal<'drawing' | 'ready' | 'large' | 'failed'>('drawing');
  protected readonly error = signal('');
  protected readonly scale = signal(1);
  private readonly svg = viewChild.required<ElementRef<HTMLElement>>('svg');
  private readonly canvas = viewChild.required<ElementRef<HTMLElement>>('canvas');

  constructor() {
    effect(() => void this.draw(this.dot()));
  }

  /** The whole graph in view: proofs are often much wider than the panel. */
  protected fit(): void {
    const svg = this.svg().nativeElement.querySelector('svg');
    const canvas = this.canvas().nativeElement;
    if (!svg) {
      return;
    }
    const width = svg.width.baseVal.value + 24;
    const height = svg.height.baseVal.value + 24;
    this.scale.set(
      Math.min(
        Math.max(Math.min(canvas.clientWidth / width, canvas.clientHeight / height), 0.05),
        1,
      ),
    );
  }

  protected zoom(factor: number): void {
    this.scale.update((scale) => Math.min(Math.max(scale * factor, 0.05), 4));
  }

  private async draw(dot: string): Promise<void> {
    const host = this.svg().nativeElement;
    host.replaceChildren();
    if (dot.length > MAX_DOT_CHARS) {
      this.state.set('large');
      return;
    }
    this.state.set('drawing');
    try {
      const [{ instance }, { default: purify }] = await Promise.all([
        import('@viz-js/viz'),
        import('dompurify'),
      ]);
      const viz = await instance();
      const svg = viz.renderString(dot, { format: 'svg', engine: 'dot' });
      // The labels come from the problem, which may come from a link: no links or scripts in the drawing.
      const clean = purify.sanitize(svg, {
        USE_PROFILES: { svg: true },
        FORBID_TAGS: ['a', 'script', 'foreignObject'],
        FORBID_ATTR: ['href', 'xlink:href'],
      });
      if (this.dot() === dot) {
        host.innerHTML = clean;
        this.state.set('ready');
        this.fit();
      }
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : String(error));
      this.state.set('failed');
    }
  }
}
