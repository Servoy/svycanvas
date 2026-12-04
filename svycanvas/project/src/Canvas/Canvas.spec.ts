import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ServoyPublicService, WindowRefService } from '@servoy/public';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';

import { Canvas, CanvasOptions } from './Canvas';

// ---------------------------------------------------------------------------
// jsdom unit tests for the Canvas glue logic.
// jsdom has no real <canvas> (no 2d context), so fabric.js cannot render here.
// These tests never run draw(): svyOnInit() runs under fake timers that are
// never advanced, and a plain fake object stands in for the fabric canvas.
// Everything that needs real fabric rendering lives in Canvas.browser.spec.ts.
// ---------------------------------------------------------------------------

const OPTIONS: CanvasOptions = {
    selectable: 1,
    skipTargetFind: false,
    hasRotatingPoint: 1,
    renderOnAddRemove: false,
    skipOffscreen: true,
    ZoomOnMouseScroll: 0,
    animationSpeed: 100
} as CanvasOptions;

// Minimal stand-in for a fabric.Canvas: only what the tested methods touch.
function fakeFabricCanvas(objects: any[] = []) {
    return {
        _objects: objects,
        getObjects: vi.fn(() => objects),
        getActiveObject: vi.fn(() => null as any),
        discardActiveObject: vi.fn(),
        renderAll: vi.fn(),
        requestRenderAll: vi.fn(),
        remove: vi.fn(),
        clear: vi.fn(),
        toDataURL: vi.fn(() => 'data:image/png;base64,AAAA')
    };
}

describe('Canvas', () => {
    let component: Canvas;
    let fixture: ComponentFixture<Canvas>;
    let mockWindowRef: any;

    beforeEach(async () => {
        mockWindowRef = {
            nativeWindow: {
                ...window,
                cancelAnimationFrame: vi.fn(),
                webkitCancelRequestAnimationFrame: undefined,
                mozCancelRequestAnimationFrame: undefined,
                oCancelRequestAnimationFrame: undefined,
                msCancelRequestAnimationFrame: undefined,
            },
        };

        await TestBed.configureTestingModule({
            imports: [Canvas],
            schemas: [CUSTOM_ELEMENTS_SCHEMA],
            providers: [
                { provide: ServoyPublicService, useValue: {} },
                { provide: WindowRefService, useValue: mockWindowRef },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(Canvas);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('servoyApi', {
            getMarkupId: vi.fn().mockReturnValue('test-id'),
            trustAsHtml: vi.fn(),
            registerComponent: vi.fn(),
            unRegisterComponent: vi.fn(),
        });
        fixture.componentRef.setInput('canvasOptions', { ...OPTIONS });
        fixture.componentRef.setInput('canvasObjects', []);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    // Runs svyOnInit without letting its queued draw()/loadImg() timers fire.
    function init() {
        vi.useFakeTimers();
        component.svyOnInit();
        // drop the draw()/loadImg() timers svyOnInit queued, they need a real canvas
        vi.clearAllTimers();
        component.isDrawing = false;
    }

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    describe('svyOnInit', () => {
        it('sets up the default object, markup id and state', () => {
            init();
            expect(component.svyMarkupId).toBe('test-id');
            expect(component.defObj.fontFamily).toBe('Times New Roman');
            expect(component.defObj.spriteHeight).toBe(72);
            expect(component.canvas).toBeNull();
            expect(component.isReady).toBe(false);
            expect(component.zoom).toBeNull();
        });

        it('installs a cancelRequestAnimFrame on the native window', () => {
            init();
            expect(typeof mockWindowRef.nativeWindow.cancelRequestAnimFrame).toBe('function');
        });

        it('queues a draw', () => {
            vi.useFakeTimers();
            const draw = vi.spyOn(component, 'draw').mockImplementation(() => undefined);
            component.svyOnInit();
            expect(component.isDrawing).toBe(true);
            vi.runAllTimers();
            expect(draw).toHaveBeenCalled();
        });
    });

    describe('svyOnChanges', () => {
        it('loads images when imagesLoader gets its first value and queues a draw', () => {
            init();
            const loadImg = vi.spyOn(component, 'loadImg').mockImplementation(() => undefined);
            const drawTimeout = vi.spyOn(component, 'drawTimeout').mockImplementation(() => undefined);
            component.svyOnChanges({
                imagesLoader: { currentValue: ['a'], previousValue: undefined, firstChange: true, isFirstChange: () => true }
            } as any);
            expect(loadImg).toHaveBeenCalled();
            expect(drawTimeout).toHaveBeenCalled();
        });

        it('does not reload images when imagesLoader already had a value', () => {
            init();
            const loadImg = vi.spyOn(component, 'loadImg').mockImplementation(() => undefined);
            vi.spyOn(component, 'drawTimeout').mockImplementation(() => undefined);
            component.svyOnChanges({
                imagesLoader: { currentValue: ['b'], previousValue: ['a'], firstChange: false, isFirstChange: () => false }
            } as any);
            expect(loadImg).not.toHaveBeenCalled();
        });
    });

    describe('drawTimeout', () => {
        it('schedules one draw and ignores calls while drawing', () => {
            init();
            const draw = vi.spyOn(component, 'draw').mockImplementation(() => undefined);
            component.drawTimeout(10);
            component.drawTimeout(10);
            vi.advanceTimersByTime(10);
            expect(draw).toHaveBeenCalledTimes(1);
        });
    });

    describe('loadImg', () => {
        it('creates one Image per media name and redraws when the last one loads', () => {
            init();
            // Servoy media urls: resources/fs/<solution>/<media>, the 4th segment is the name
            fixture.componentRef.setInput('imagesLoader', [
                'resources/fs/sol/a.png?x=1',
                'resources/fs/sol/b.png',
                null
            ]);
            const drawTimeout = vi.spyOn(component, 'drawTimeout').mockImplementation(() => undefined);
            component.loadImg();

            expect(Object.keys(component.images)).toEqual(['a.png', 'b.png']);
            expect(component.images['a.png'].src).toContain('resources/fs/sol/a.png?x=1');
            component.images['b.png'].onload();
            expect(drawTimeout).toHaveBeenCalled();
        });

        it('does nothing without images', () => {
            init();
            fixture.componentRef.setInput('imagesLoader', []);
            component.loadImg();
            expect(component.images).toEqual({});
        });
    });

    describe('object helpers', () => {
        it('clone returns primitives as-is and copies own properties of objects', () => {
            expect(component.clone(5)).toBe(5);
            expect(component.clone(null)).toBeNull();
            const src = { a: 1, b: 'x' };
            const copy = component.clone(src);
            expect(copy).toEqual(src);
            expect(copy).not.toBe(src);
        });

        it('getObjectById finds the model object or returns null', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a' }, { id: 'b' }]);
            expect(component.getObjectById('b')).toEqual({ id: 'b' });
            expect(component.getObjectById('zz')).toBeNull();
        });

        it('updateModelObject copies non-null canvas values but keeps the id', () => {
            const model: any = { id: 'm', left: 1, top: 2, fill: 'red' };
            component.updateModelObject({ id: 'other', left: 10, top: null, fill: 'blue' }, model);
            expect(model).toEqual({ id: 'm', left: 10, top: 2, fill: 'blue' });
        });

        it('getObjectsFromEvent handles a single target and updates it', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a', left: 0 }]);
            const result = component.getObjectsFromEvent({ target: { id: 'a', left: 42 } }, true);
            expect(result).toEqual([{ id: 'a', left: 42 }]);
        });

        it('getObjectsFromEvent handles a group target and skips children without id', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a', left: 0 }, { id: 'b', left: 0 }]);
            const evt = { target: { _objects: [{ id: 'a', left: 5 }, { left: 1 }, { id: 'b', left: 6 }] } };
            expect(component.getObjectsFromEvent(evt, false)).toEqual([{ id: 'a', left: 0 }, { id: 'b', left: 0 }]);
            expect(component.getObjectsFromEvent(evt, true)).toEqual([{ id: 'a', left: 5 }, { id: 'b', left: 6 }]);
        });

        it('getObjectsFromEvent returns an empty list without a target', () => {
            expect(component.getObjectsFromEvent(null, false)).toEqual([]);
            expect(component.getObjectsFromEvent({ target: {} }, false)).toEqual([]);
        });

        it('uuidv4 produces distinct UUID shaped ids', () => {
            const a = component.uuidv4();
            const b = component.uuidv4();
            expect(a).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[0-9A-F]{4}-[0-9A-F]{12}$/);
            expect(a).not.toBe(b);
        });
    });

    describe('cloneAndSave', () => {
        beforeEach(() => init());

        it('copies the defObj properties of the canvas object into the model', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a', left: 0, objectType: 'Rect' }]);
            component.cloneAndSave({ id: 'a', type: 'rect', left: 33, top: 44, objectType: 'Rect' });
            const saved: any = component.canvasObjects()[0];
            expect(saved.left).toBe(33);
            expect(saved.top).toBe(44);
            expect(saved.id).toBe('a');
        });

        it('derives objectType from the fabric type, mapping Textbox to Text', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 't' }, { id: 'c' }]);
            component.cloneAndSave({ id: 't', type: 'textbox' });
            component.cloneAndSave({ id: 'c', type: 'circle' });
            expect(component.canvasObjects()[0].objectType).toBe('Text');
            expect(component.canvasObjects()[1].objectType).toBe('Circle');
        });

        it('takes media and sprite names from the image src', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'i' }]);
            // absolute media url: http://<host>/resources/fs/<solution>/<media>
            component.cloneAndSave({ id: 'i', type: 'image', objectType: 'Image', src: 'http://host/resources/fs/sol/pic.png?v=2' });
            expect(component.canvasObjects()[0].mediaName).toBe('pic.png');
            expect(component.canvasObjects()[0].spriteName).toBe('pic.png');
        });

        it('recurses into grouped objects', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'g' }, { id: 'child' }]);
            component.cloneAndSave({ id: 'g', type: 'group', _objects: [{ id: 'child', type: 'rect', left: 7 }] });
            expect((component.canvasObjects()[1] as any).left).toBe(7);
        });

        it('ignores a missing object', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a' }]);
            component.cloneAndSave(null);
            expect(component.canvasObjects()).toEqual([{ id: 'a' }]);
        });
    });

    describe('updateModelObj', () => {
        it('fills the model from the object, falling back to defObj values', () => {
            init();
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a' }]);
            component.updateModelObj({ id: 'a', type: 'rect', left: 12, fill: null });
            const m: any = component.canvasObjects()[0];
            expect(m.left).toBe(12);
            expect(m.fill).toBe('#000000');
        });

        it('skips objects without id', () => {
            init();
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a' }]);
            component.updateModelObj({ type: 'rect', left: 12 });
            expect(component.canvasObjects()).toEqual([{ id: 'a' }]);
        });
    });

    describe('model api', () => {
        beforeEach(() => init());

        it('saveCanvas hands the model as JSON to the callback', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a' }]);
            const cb = vi.fn();
            component.saveCanvas(cb);
            expect(cb).toHaveBeenCalledWith('[{"id":"a"}]');
            expect(() => component.saveCanvas(undefined)).not.toThrow();
        });

        it('loadCanvas parses the data into the model and redraws', () => {
            const drawTimeout = vi.spyOn(component, 'drawTimeout').mockImplementation(() => undefined);
            component.loadCanvas('[{"id":"x","objectType":"Rect"}]');
            expect(component.canvasObjects()).toEqual([{ id: 'x', objectType: 'Rect' }]);
            expect(drawTimeout).toHaveBeenCalled();
        });

        it('loadCanvas ignores empty data', () => {
            component.loadCanvas('');
            component.loadCanvas(null);
            expect(component.canvasObjects()).toEqual([]);
        });

        it('updateObject merges the given objects, fires onModified and reselects', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a', left: 0 }, { id: 'b', left: 0 }]);
            const onModified = vi.fn();
            fixture.componentRef.setInput('onModified', onModified);
            vi.spyOn(component, 'drawTimeout').mockImplementation(() => undefined);
            const setSelected = vi.spyOn(component, 'setSelectedObject').mockImplementation(() => undefined);

            const changes = [{ id: 'b', left: 99 }];
            component.updateObject(changes, true);

            expect((component.canvasObjects()[1] as any).left).toBe(99);
            expect(onModified).toHaveBeenCalledWith(changes);
            vi.advanceTimersByTime(250);
            expect(setSelected).toHaveBeenCalledWith(['b']);
        });

        it('updateObject wraps a single object for onModified', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a', left: 0 }]);
            const onModified = vi.fn();
            fixture.componentRef.setInput('onModified', onModified);
            vi.spyOn(component, 'drawTimeout').mockImplementation(() => undefined);
            const single = { 0: { id: 'a', left: 5 } };
            component.updateObject(single, false);
            expect(onModified).toHaveBeenCalledWith([single]);
        });

        it('updateObject does nothing without input', () => {
            const drawTimeout = vi.spyOn(component, 'drawTimeout');
            component.updateObject(null, true);
            expect(drawTimeout).not.toHaveBeenCalled();
        });

        it('ZoomOnPoint stores the zoom and redraws', () => {
            const drawTimeout = vi.spyOn(component, 'drawTimeout').mockImplementation(() => undefined);
            component.ZoomOnPoint(10, 20, 2);
            expect(component.zoomX).toBe(10);
            expect(component.zoomY).toBe(20);
            expect(component.zoom).toBe(2);
            expect(drawTimeout).toHaveBeenCalledWith(0);
        });
    });

    describe('canvas api (fake fabric canvas)', () => {
        let fake: ReturnType<typeof fakeFabricCanvas>;

        beforeEach(() => {
            init();
            fake = fakeFabricCanvas();
            component.canvas = fake;
        });

        it('getImageUrl strips the data url prefix', () => {
            expect(component.getImageUrl()).toBe('AAAA');
            expect(fake.toDataURL).toHaveBeenCalledWith({ format: 'png', quality: 1.0 });
        });

        it('saveAsImage hands the data url to the callback', () => {
            const cb = vi.fn();
            component.saveAsImage(cb);
            expect(cb).toHaveBeenCalledWith('data:image/png;base64,AAAA');
        });

        it('bringToFront moves the matching object up and re-renders', () => {
            const a = { id: 'a', bringToFront: vi.fn() };
            const b = { id: 'b', bringToFront: vi.fn() };
            fake._objects.push(a, b);
            component.bringToFront('b');
            expect(b.bringToFront).toHaveBeenCalled();
            expect(a.bringToFront).not.toHaveBeenCalled();
            expect(fake.renderAll).toHaveBeenCalled();
        });

        it('clearCanvas clears and redraws', () => {
            const drawTimeout = vi.spyOn(component, 'drawTimeout').mockImplementation(() => undefined);
            component.clearCanvas();
            expect(fake.clear).toHaveBeenCalled();
            expect(drawTimeout).toHaveBeenCalled();
        });

        it('removeObject removes the active object from canvas and model', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a' }, { id: 'b' }]);
            const active = { id: 'a' };
            fake.getActiveObject.mockReturnValue(active);
            component.removeObject();
            expect(fake.remove).toHaveBeenCalledWith(active);
            expect(component.canvasObjects()).toEqual([{ id: 'b' }]);
            expect(fake.discardActiveObject).toHaveBeenCalled();
        });

        it('removeObject does nothing without an active object', () => {
            component.removeObject();
            expect(fake.remove).not.toHaveBeenCalled();
        });

        it('stopAnimate clears a running animation', () => {
            const clear = vi.spyOn(globalThis, 'clearInterval');
            component.render = 123;
            component.stopAnimate();
            expect(clear).toHaveBeenCalledWith(123);
            expect(component.render).toBeNull();
            expect(fake.requestRenderAll).toHaveBeenCalled();
        });

        it('startAnimate is a no-op while already animating', () => {
            component.render = 1;
            const setI = vi.spyOn(globalThis, 'setInterval');
            component.startAnimate();
            expect(setI).not.toHaveBeenCalled();
        });

        it('startAnimate clamps the speed to at least 50ms and renders on each tick', () => {
            fixture.componentRef.setInput('canvasOptions', { ...OPTIONS, animationSpeed: 10 });
            fake._objects.push({ id: 'a' }, { id: 'grid' });
            component.startAnimate();
            expect(component.canvasOptions().animationSpeed).toBe(50);
            vi.advanceTimersByTime(50);
            expect(fake.requestRenderAll).toHaveBeenCalled();
            component.stopAnimate();
        });

        it('fireClickHandler calls onClick only for a non selectable canvas', () => {
            const onClick = vi.fn();
            fixture.componentRef.setInput('onClick', onClick);
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a' }]);

            component.fireClickHandler({ id: 'a' });
            expect(onClick).not.toHaveBeenCalled();

            fixture.componentRef.setInput('canvasOptions', { ...OPTIONS, selectable: 0 });
            component.fireClickHandler({ id: 'a' });
            expect(onClick).toHaveBeenCalledWith('a', { id: 'a' });
            expect(fake.discardActiveObject).toHaveBeenCalled();
        });

        it('getSelectedObject returns the model objects for a given selection', () => {
            fixture.componentRef.setInput('canvasObjects', [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
            const cb = vi.fn((x: any) => x);
            expect(component.getSelectedObject(cb, ['c', 'a'])).toEqual([{ id: 'a' }, { id: 'c' }]);
        });

        it('getSelectedObject returns null when nothing is selected', () => {
            expect(component.getSelectedObject(undefined)).toBeNull();
        });
    });
});
