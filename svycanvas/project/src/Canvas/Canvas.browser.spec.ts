import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Component, ViewChild, signal, ChangeDetectionStrategy } from '@angular/core';
import { ServoyApiTesting, ServoyPublicService, WindowRefService } from '@servoy/public';
import { Canvas, canvasObject, CanvasOptions } from './Canvas';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { describe, it, expect, vi } from 'vitest';

@Component({
    template: `
        <div style="width: 800px; height: 500px;">
            <svycanvas-Canvas #element
                [servoyApi]="servoyApi"
                [canvasObjects]="canvasObjects()"
                [showGrid]="showGrid()"
                [snapToGrid]="snapToGrid()"
                [gridSize]="gridSize()"
                [canvasOptions]="canvasOptions()"
                [imagesLoader]="imagesLoader()"
                [styleClass]="styleClass()"
                [defObj]="defObj()"
                [isDrawing]="isDrawing()"
                [onReady]="onReadyCallback"
                style="width: 100%; height: 500px">
            </svycanvas-Canvas>
        </div>
    `,
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: true,
    imports: [Canvas],
    schemas: [CUSTOM_ELEMENTS_SCHEMA]
})
class WrapperComponent {
    canvasObjects = signal<canvasObject[]>([]);
    showGrid = signal<boolean>(true);
    snapToGrid = signal<boolean>(true);
    gridSize = signal<number>(50);
    canvasOptions = signal<CanvasOptions>({
        selectable: 1,
        skipTargetFind: false,
        hasRotatingPoint: 1,
        renderOnAddRemove: false,
        skipOffscreen: true,
        ZoomOnMouseScroll: 0,
        animationSpeed: 100
    } as any);
    imagesLoader = signal<any>({});
    styleClass = signal<string>('canvas-border');
    defObj = signal<any>({
        id: '', angle: 0, fontSize: 8, text: '', fontFamily: 'Times New Roman',
        scaleX: 1, scaleY: 1, left: 0, top: 0, width: 50, height: 300, radius: 0,
        fill: '#000000', opacity: 1, mediaName: '', stroke: '', strokeWidth: 1,
        spriteName: '', spriteWidth: 50, spriteHeight: 72, spriteIndex: 0,
        frameTime: 100, objectType: '', rx: 0, ry: 0, flipX: 0, flipY: 0,
        textAlign: 'left', selectable: null, ctrl: null, objects: null, points: null, path: ''
    });
    isDrawing = signal<boolean>(false);
    servoyApi: any;

    private _resolveReady!: () => void;
    readonly gridReady = new Promise<void>(resolve => this._resolveReady = resolve);
    userOnReady?: () => void;

    readonly onReadyCallback = () => {
        this._resolveReady();
        this.userOnReady?.();
    };

    @ViewChild('element') element!: Canvas;
}

async function setupCanvas(overrides?: {
    onReady?: () => void;
    waitForReady?: boolean;
}): Promise<ComponentFixture<WrapperComponent>> {
    const mockWindowRef = {
        nativeWindow: {
            ...window,
            cancelAnimationFrame: vi.fn(),
        },
    };

    await TestBed.configureTestingModule({
        imports: [WrapperComponent],
        schemas: [CUSTOM_ELEMENTS_SCHEMA],
        providers: [
            { provide: ServoyPublicService, useValue: {} },
            { provide: WindowRefService, useValue: mockWindowRef },
        ],
        teardown: { destroyAfterEach: false }
    }).compileComponents();

    const fixture = TestBed.createComponent(WrapperComponent);
    const wrapper = fixture.componentInstance;
    wrapper.servoyApi = new ServoyApiTesting() as any;
    if (overrides?.onReady) wrapper.userOnReady = overrides.onReady;
    fixture.detectChanges();

    if (overrides?.waitForReady !== false) {
        await wrapper.gridReady;
        fixture.detectChanges();
    }

    return fixture;
}

describe('Canvas - browser rendering', () => {
    it('should mount the canvas component', async () => {
        const fixture = await setupCanvas();
        const el = fixture.nativeElement.querySelector('svycanvas-Canvas');
        expect(el).not.toBeNull();
    });

    it('should call onReady when canvas is initialized', async () => {
        const onReady = vi.fn();
        await setupCanvas({ onReady });
        expect(onReady).toHaveBeenCalled();
    });

    it('should add an object to the canvas', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        expect(canvas.canvas).toBeTruthy();

        const fakeUUID = 'test-uuid-12345';
        (window as any).application = {
            getUUID: () => ({ toString: () => fakeUUID })
        };

        const obj = {
            id: fakeUUID,
            objectType: 'Rect',
            scaleX: 1, scaleY: 1,
            left: 200, width: 100, height: 100,
            angle: 0, opacity: 1,
            strokeWidth: 1, stroke: '#000000',
            top: 100, ctrl: { mtr: false }
        };

        canvas.addObject([obj], true);
        const addedObj = canvas.canvas.getObjects().find((o: any) => o.id === fakeUUID);
        expect(addedObj).toBeTruthy();
        expect(addedObj.id).toBe(fakeUUID);
    });
});

// ---------------------------------------------------------------------------
// Real fabric.js rendering in Chromium. These cover the parts that need a real
// 2d canvas context (draw, object creation, selection, fabric events), which
// the jsdom suite in Canvas.spec.ts cannot exercise.
// ---------------------------------------------------------------------------

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Builds a loaded image from a generated canvas, so no network or media files are needed.
async function makeImage(width: number, height: number): Promise<HTMLImageElement> {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f00';
    ctx.fillRect(0, 0, width, height);
    const img = new Image();
    await new Promise<void>(resolve => {
        img.onload = () => resolve();
        img.src = c.toDataURL('image/png');
    });
    return img;
}

const rect = (id: string, extra: any = {}) => ({
    id, objectType: 'Rect', left: 10, top: 10, width: 40, height: 40, fill: '#00f', scaleX: 1, scaleY: 1, ...extra
});

describe('Canvas - drawing objects', () => {
    it('draw creates every supported object type from the model', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        const canvas = wrapper.element;
        canvas.images['pic.png'] = await makeImage(50, 50);
        canvas.images['sprite.png'] = await makeImage(100, 72);

        wrapper.showGrid.set(false);
        wrapper.canvasObjects.set([
            rect('r'),
            { id: 'c', objectType: 'Circle', left: 0, top: 0, radius: 10 },
            { id: 't', objectType: 'Triangle', left: 0, top: 0, width: 20, height: 20 },
            { id: 'e', objectType: 'Ellipse', left: 0, top: 0, rx: 10, ry: 5 },
            { id: 'p', objectType: 'Polygon', left: 0, top: 0, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 10 }] },
            { id: 'pa', objectType: 'Path', left: 0, top: 0, path: 'M 0 0 L 10 10' },
            { id: 'l', objectType: 'Line', left: 0, top: 0, path: [0, 0, 10, 10] },
            { id: 'tx', objectType: 'Text', left: 0, top: 0, text: 'hello' },
            { id: 'img', objectType: 'Image', left: 0, top: 0, mediaName: 'pic.png' },
            { id: 'sp', objectType: 'Sprite', left: 0, top: 0, spriteName: 'sprite.png', spriteWidth: 50, spriteHeight: 72 },
            { id: 'g', objectType: 'Group', left: 0, top: 0, objects: [rect('g1'), rect('g2', { left: 60 })] },
            { id: 'missing', objectType: 'Image', mediaName: 'nope.png' },
            null
        ] as any);
        fixture.detectChanges();
        canvas.draw();

        const ids = canvas.canvas.getObjects().map((o: any) => o.id);
        expect(ids).toEqual(expect.arrayContaining(['r', 'c', 't', 'e', 'p', 'pa', 'l', 'tx', 'img', 'sp', 'g']));
        expect(ids).not.toContain('missing');
        expect(canvas.objects['g'].getObjects().length).toBe(2);
        canvas.objects['sp'].stop();
    });

    it('draw adds grid lines when showGrid is on', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        // only grid lines, no model objects
        expect(canvas.canvas.getObjects().length).toBeGreaterThan(0);
        expect(canvas.canvas.getObjects().every((o: any) => o.type === 'line')).toBe(true);
    });

    it('draw applies the zoom set by ZoomOnPoint', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.zoom = 2;
        canvas.zoomX = 10;
        canvas.zoomY = 10;
        canvas.draw();
        expect(canvas.canvas.getZoom()).toBe(2);
    });

    it('draw falls back to default canvas options', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        wrapper.canvasOptions.set(undefined as any);
        fixture.detectChanges();
        wrapper.element.draw();
        expect(wrapper.element.canvas.selection).toBe(0);
    });

    it('Sprite slices the sheet into frames and animates them', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.images['sheet.png'] = await makeImage(150, 72);

        // fake timers keep the frame stepping deterministic (real timers are flaky under load);
        // they are only installed after the image has loaded, which needs real timers
        vi.useFakeTimers();
        try {
            const sprite: any = canvas.createObject('Sprite', { id: 's', spriteName: 'sheet.png', spriteWidth: 50, spriteHeight: 72, frameTime: 20 });

            expect(sprite.spriteImages.length).toBe(3);
            expect(sprite.width).toBe(50);
            vi.advanceTimersByTime(40);
            expect(sprite.spriteIndex).toBe(2);
            vi.advanceTimersByTime(20);
            expect(sprite.spriteIndex).toBe(0); // wraps around after the last frame

            sprite.play(); // already playing: no second interval
            vi.advanceTimersByTime(20);
            expect(sprite.spriteIndex).toBe(1);

            sprite.stop();
            vi.advanceTimersByTime(100);
            expect(sprite.spriteIndex).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('Canvas - selection and editing', () => {
    it('addObject adds the objects, selects them and fires onModified', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        const onModified = vi.fn();
        // handlers are signal inputs; swap the signal for a getter returning the spy
        (canvas as any).onModified = () => onModified;

        canvas.addObject([rect('a'), rect('b', { left: 80 })], true);
        expect(canvas.canvas.getObjects().map((o: any) => o.id)).toEqual(expect.arrayContaining(['a', 'b']));
        expect(onModified).toHaveBeenCalled();
        await wait(80);
        const active = canvas.canvas.getActiveObject();
        expect(active.getObjects().map((o: any) => o.id)).toEqual(['a', 'b']);
    });

    it('addObject with a single object and setActive false discards the selection', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.addObject(rect('single'), false);
        expect(canvas.canvas.getObjects().some((o: any) => o.id === 'single')).toBe(true);
        expect(canvas.canvas.getActiveObject()).toBeFalsy();
    });

    it('setSelectedObject selects by id and applies the ctrl visibility', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.addObject([rect('x', { ctrl: { mtr: false } }), rect('y')], false);
        canvas.setSelectedObject(['x', 'y', 'unknown']);
        const active = canvas.canvas.getActiveObject();
        expect(active.getObjects().map((o: any) => o.id)).toEqual(['x', 'y']);
        expect(active.isControlVisible('mtr')).toBe(false);
    });

    it('getSelectedObject resolves the active selection to model objects', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        wrapper.canvasObjects.set([rect('m1'), rect('m2', { left: 80 })] as any);
        fixture.detectChanges();
        wrapper.element.draw();
        wrapper.element.setSelectedObject(['m1', 'm2']);

        const result = await new Promise<any[]>(resolve => wrapper.element.getSelectedObject((os: any[]) => resolve(os)));
        expect(result.map(o => o.id)).toEqual(['m1', 'm2']);
    });

    it('removeObject removes a selected group of objects from canvas and model', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        wrapper.canvasObjects.set([rect('d1'), rect('d2', { left: 80 }), rect('keep', { left: 160 })] as any);
        fixture.detectChanges();
        const canvas = wrapper.element;
        canvas.draw();
        canvas.setSelectedObject(['d1', 'd2']);

        canvas.removeObject();
        expect(canvas.canvas.getObjects().map((o: any) => o.id)).not.toContain('d1');
        expect(canvas.canvasObjects().map(o => o.id)).toEqual(['keep']);
    });

    it('copySelectedObject clones the selection with new ids', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.addObject(rect('orig'), false);
        canvas.setSelectedObject(['orig']);
        const before = canvas.canvas.getObjects().length;

        await canvas.copySelectedObject();
        expect(canvas.canvas.getObjects().length).toBe(before + 1);
        expect(canvas.reselect.length).toBe(1);
        expect(canvas.reselect[0]).not.toBe('orig');
    });

    it('copySelectedObject does nothing without selection', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        const before = canvas.canvas.getObjects().length;
        await canvas.copySelectedObject();
        expect(canvas.canvas.getObjects().length).toBe(before);
    });

    it('rotate groups all objects and rotates them', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        wrapper.showGrid.set(false);
        fixture.detectChanges();
        const canvas = wrapper.element;
        canvas.draw();
        canvas.rotate(45); // empty canvas: no-op
        canvas.addObject(rect('rot'), false);
        expect(() => canvas.rotate(45)).not.toThrow();
    });

    it('getImageUrl returns base64 png data of the real canvas', async () => {
        const fixture = await setupCanvas();
        const url = fixture.componentInstance.element.getImageUrl();
        expect(url.length).toBeGreaterThan(10);
        expect(url.startsWith('data:')).toBe(false);
    });
});

describe('Canvas - fabric events', () => {
    it('object:moving snaps the target to the grid', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.addObject(rect('mv'), false);
        const target = canvas.canvas.getObjects().find((o: any) => o.id === 'mv');
        canvas.canvas.setActiveObject(target);
        target.set({ left: 73, top: 26 });

        canvas.canvas.fire('object:moving', { target });
        expect(target.left).toBe(50);
        expect(target.top).toBe(50);
        expect(target.opacity).toBe(0.3);
    });

    it('object:scaling snaps the scaled edge to the grid for every corner', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.addObject(rect('sc', { left: 48, top: 48, width: 50, height: 50 }), false);
        const target = canvas.canvas.getObjects().find((o: any) => o.id === 'sc');
        canvas.canvas.setActiveObject(target);

        for (const corner of ['tl', 'mt', 'tr', 'ml', 'mr', 'bl', 'mb', 'br']) {
            target.set({ left: 48, top: 48, scaleX: 1.04, scaleY: 1.04 });
            target.__corner = corner;
            canvas.canvas.fire('object:scaling', { target });
            expect(Number.isFinite(target.scaleX)).toBe(true);
            expect(Number.isFinite(target.scaleY)).toBe(true);
        }
        expect(target.opacity).toBe(0.3);
    });

    it('object:modified writes the changes to the model and fires onModified', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        wrapper.canvasObjects.set([rect('mod')] as any);
        fixture.detectChanges();
        const canvas = wrapper.element;
        const onModified = vi.fn();
        (canvas as any).onModified = () => onModified;
        canvas.draw();

        const target = canvas.canvas.getObjects().find((o: any) => o.id === 'mod');
        canvas.canvas.setActiveObject(target);
        target.set({ left: 150 });
        canvas.canvas.fire('object:modified', { target });

        expect(onModified).toHaveBeenCalled();
        expect((canvas.canvasObjects()[0] as any).left).toBe(150);
        expect(target.opacity).toBe(1);
    });

    it('selection:cleared adds objects created on the canvas to the model', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.addObject(rect('new1'), false);
        canvas.canvas.fire('selection:cleared', {});
        const model = canvas.canvasObjects().find(o => o.id === 'new1');
        expect(model).toBeTruthy();
        expect(model!.objectType).toBe('Rect');
    });

    it('mouse:up fires onClick for a non selectable canvas', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        wrapper.canvasOptions.set({ ...wrapper.canvasOptions(), selectable: 0 });
        wrapper.canvasObjects.set([rect('clk')] as any);
        fixture.detectChanges();
        const canvas = wrapper.element;
        const onClick = vi.fn();
        (canvas as any).onClick = () => onClick;
        canvas.draw();

        const target = canvas.canvas.getObjects().find((o: any) => o.id === 'clk');
        canvas.canvas.setActiveObject(target);
        canvas.canvas.fire('mouse:up', { e: new MouseEvent('mouseup'), target });
        expect(onClick).toHaveBeenCalledWith('clk', expect.anything());
    });

    it('mouse:dblclick fires onDoubleClick and suppresses the single click', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        const onDoubleClick = vi.fn();
        (canvas as any).onDoubleClick = () => onDoubleClick;
        canvas.addObject(rect('dbl'), false);

        canvas.canvas.fire('mouse:dblclick', { e: new MouseEvent('dblclick'), target: null });
        expect(onDoubleClick).toHaveBeenCalled();
        expect(canvas.preventClick).toBe(true);
    });

    it('mouse:down with a right click fires onRightClick', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        const onRightClick = vi.fn();
        (canvas as any).onRightClick = () => onRightClick;

        const e = new MouseEvent('contextmenu', { cancelable: true });
        canvas.canvas.fire('mouse:down', { e });
        expect(onRightClick).toHaveBeenCalledWith(e);
        canvas.canvas.fire('contextmenu', { e });
        expect(onRightClick).toHaveBeenCalledTimes(2);
    });

    it('alt + drag pans the viewport', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        canvas.canvas.fire('mouse:down', { e: new MouseEvent('mousedown', { altKey: true, clientX: 10, clientY: 10 }) });
        expect(canvas.isDragging).toBe(true);

        canvas.canvas.fire('mouse:move', { e: new MouseEvent('mousemove', { clientX: 30, clientY: 25 }) });
        expect(canvas.canvas.viewportTransform[4]).toBe(20);
        expect(canvas.canvas.viewportTransform[5]).toBe(15);

        canvas.canvas.fire('mouse:up', { e: new MouseEvent('mouseup') });
        expect(canvas.isDragging).toBe(false);
    });

    it('mouse:wheel zooms only when ZoomOnMouseScroll is enabled', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        const canvas = wrapper.element;
        const wheel = () => ({ e: Object.assign(new WheelEvent('wheel', { deltaY: 500, cancelable: true }), {}) });

        canvas.canvas.fire('mouse:wheel', wheel());
        expect(canvas.zoom).toBeNull();

        wrapper.canvasOptions.set({ ...wrapper.canvasOptions(), ZoomOnMouseScroll: 1 });
        fixture.detectChanges();
        canvas.draw();
        canvas.canvas.fire('mouse:wheel', wheel());
        expect(canvas.zoom).toBe(1.5);
    });

    it('touch:longpress fires onLongPress for a non selectable canvas', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        wrapper.canvasOptions.set({ ...wrapper.canvasOptions(), selectable: 0 });
        wrapper.canvasObjects.set([rect('lp')] as any);
        fixture.detectChanges();
        const canvas = wrapper.element;
        const onLongPress = vi.fn();
        (canvas as any).onLongPress = () => onLongPress;
        canvas.draw();

        canvas.canvas.setActiveObject(canvas.canvas.getObjects().find((o: any) => o.id === 'lp'));
        canvas.canvas.fire('touch:longpress', {});
        expect(onLongPress).toHaveBeenCalledWith('lp', expect.objectContaining({ id: 'lp' }));
    });

    it('mouse:over shows a pointer cursor for a non selectable canvas', async () => {
        const fixture = await setupCanvas();
        const wrapper = fixture.componentInstance;
        wrapper.canvasOptions.set({ ...wrapper.canvasOptions(), selectable: 0 });
        fixture.detectChanges();
        wrapper.element.draw();
        const target: any = {};
        wrapper.element.canvas.fire('mouse:over', { target });
        expect(target.hoverCursor).toBe('pointer');
    });

    it('after:render calls afterRender', async () => {
        const fixture = await setupCanvas();
        const canvas = fixture.componentInstance.element;
        const afterRender = vi.fn();
        (canvas as any).afterRender = () => afterRender;
        canvas.canvas.renderAll();
        expect(afterRender).toHaveBeenCalled();
    });
});
