/**
 * Orbital camera controller with mouse-driven rotation, pan, and zoom.
 *
 * Uses spherical coordinates (theta, phi, radius) around the camera target.
 * Supports smooth damping/inertia.
 */

import type { IDisposable } from '../utils/disposable';
import type { Camera } from './camera';
import { vec3 } from '../utils/math';
import { EPSILON, DEG_TO_RAD } from '../utils/math';

export class OrbitalController implements IDisposable {
  /** Angular speed multiplier for orbit. */
  rotateSpeed = 1.0;

  /** Translation speed multiplier for pan. */
  panSpeed = 1.0;

  /** Zoom speed multiplier. */
  zoomSpeed = 1.0;

  /** Damping factor (0 = no damping, 1 = maximum damping). Applied per frame. */
  dampingFactor = 0.85;

  /** Minimum orbit distance. */
  minDistance = 0.1;

  /** Maximum orbit distance. */
  maxDistance = 100_000;

  // ─── Spherical state ─────────────────────────────────────────────────────

  /** Azimuth angle in radians (rotation around Y axis). */
  private _theta = 0;

  /** Polar angle in radians from Y axis (0 = top, PI = bottom). */
  private _phi = Math.PI / 3;

  /** Distance from camera to target. */
  private _radius = 10;

  // ─── Velocity for damping ────────────────────────────────────────────────

  private _thetaVelocity = 0;
  private _phiVelocity = 0;
  private _zoomVelocity = 0;
  private _panVelocityX = 0;
  private _panVelocityY = 0;

  // ─── Input tracking ──────────────────────────────────────────────────────

  private _canvas: HTMLCanvasElement | null = null;
  private _isDragging = false;
  private _isPanning = false;
  private _lastPointerX = 0;
  private _lastPointerY = 0;
  private _pointerButton = 0;

  // Bound handlers for removeEventListener
  private readonly _onPointerDown: (e: PointerEvent) => void;
  private readonly _onPointerMove: (e: PointerEvent) => void;
  private readonly _onPointerUp: (e: PointerEvent) => void;
  private readonly _onWheel: (e: WheelEvent) => void;
  private readonly _onContextMenu: (e: Event) => void;

  constructor(private readonly _camera: Camera) {
    // Derive initial spherical coords from camera state
    this._syncFromCamera();

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onWheel = this._handleWheel.bind(this);
    this._onContextMenu = (e: Event) => e.preventDefault();
  }

  /**
   * Register pointer and wheel event listeners on the canvas.
   */
  attach(canvas: HTMLCanvasElement): void {
    this.detach();
    this._canvas = canvas;
    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('pointermove', this._onPointerMove);
    canvas.addEventListener('pointerup', this._onPointerUp);
    canvas.addEventListener('pointerleave', this._onPointerUp);
    canvas.addEventListener('wheel', this._onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this._onContextMenu);
  }

  /**
   * Remove all event listeners.
   */
  detach(): void {
    if (this._canvas) {
      this._canvas.removeEventListener('pointerdown', this._onPointerDown);
      this._canvas.removeEventListener('pointermove', this._onPointerMove);
      this._canvas.removeEventListener('pointerup', this._onPointerUp);
      this._canvas.removeEventListener('pointerleave', this._onPointerUp);
      this._canvas.removeEventListener('wheel', this._onWheel);
      this._canvas.removeEventListener('contextmenu', this._onContextMenu);
      this._canvas = null;
    }
    this._isDragging = false;
    this._isPanning = false;
  }

  /**
   * Apply damping / inertia and update the camera position.
   * Called once per frame.
   */
  update(_deltaTime: number): void {
    // Apply damping to velocities
    this._theta += this._thetaVelocity;
    this._phi += this._phiVelocity;
    this._radius += this._zoomVelocity;

    // Apply pan velocity
    if (Math.abs(this._panVelocityX) > EPSILON || Math.abs(this._panVelocityY) > EPSILON) {
      const right = this._camera.getRight();
      // Recompute a true camera "up" from right x forward
      const forward = this._camera.getForward();
      const camUp = vec3.create();
      vec3.cross(camUp, right, forward);
      vec3.normalize(camUp, camUp);

      const panX = this._panVelocityX * this._radius * this.panSpeed * 0.002;
      const panY = this._panVelocityY * this._radius * this.panSpeed * 0.002;

      this._camera.target[0] -= right[0] * panX - camUp[0] * panY;
      this._camera.target[1] -= right[1] * panX - camUp[1] * panY;
      this._camera.target[2] -= right[2] * panX - camUp[2] * panY;
    }

    // Dampen velocities when not dragging
    if (!this._isDragging && !this._isPanning) {
      this._thetaVelocity *= this.dampingFactor;
      this._phiVelocity *= this.dampingFactor;
      this._zoomVelocity *= this.dampingFactor;
      this._panVelocityX *= this.dampingFactor;
      this._panVelocityY *= this.dampingFactor;

      // Zero out tiny velocities
      if (Math.abs(this._thetaVelocity) < EPSILON) this._thetaVelocity = 0;
      if (Math.abs(this._phiVelocity) < EPSILON) this._phiVelocity = 0;
      if (Math.abs(this._zoomVelocity) < EPSILON) this._zoomVelocity = 0;
      if (Math.abs(this._panVelocityX) < EPSILON) this._panVelocityX = 0;
      if (Math.abs(this._panVelocityY) < EPSILON) this._panVelocityY = 0;
    }

    // Clamp phi to avoid gimbal lock (small margin from poles)
    const phiMin = 0.01;
    const phiMax = Math.PI - 0.01;
    this._phi = Math.max(phiMin, Math.min(phiMax, this._phi));

    // Clamp radius
    this._radius = Math.max(this.minDistance, Math.min(this.maxDistance, this._radius));

    // Convert spherical to Cartesian offset
    const sinPhi = Math.sin(this._phi);
    const cosPhi = Math.cos(this._phi);
    const sinTheta = Math.sin(this._theta);
    const cosTheta = Math.cos(this._theta);

    this._camera.position[0] = this._camera.target[0] + this._radius * sinPhi * sinTheta;
    this._camera.position[1] = this._camera.target[1] + this._radius * cosPhi;
    this._camera.position[2] = this._camera.target[2] + this._radius * sinPhi * cosTheta;
  }

  /**
   * Sync internal spherical coordinates from the camera's current state.
   */
  syncFromCamera(): void {
    this._syncFromCamera();
  }

  /**
   * Set orbit distance (radius) programmatically.
   */
  setDistance(distance: number): void {
    this._radius = Math.max(this.minDistance, Math.min(this.maxDistance, distance));
  }

  /**
   * Get current orbit radius.
   */
  getDistance(): number {
    return this._radius;
  }

  dispose(): void {
    this.detach();
  }

  // ─── Internal ────────────────────────────────────────────────────────────

  private _syncFromCamera(): void {
    const dx = this._camera.position[0] - this._camera.target[0];
    const dy = this._camera.position[1] - this._camera.target[1];
    const dz = this._camera.position[2] - this._camera.target[2];

    this._radius = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (this._radius < EPSILON) {
      this._radius = 1;
    }

    this._phi = Math.acos(Math.max(-1, Math.min(1, dy / this._radius)));
    this._theta = Math.atan2(dx, dz);
  }

  private _handlePointerDown(e: PointerEvent): void {
    if (!this._canvas) return;
    this._canvas.setPointerCapture(e.pointerId);
    this._lastPointerX = e.clientX;
    this._lastPointerY = e.clientY;
    this._pointerButton = e.button;

    if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
      this._isPanning = true;
      this._isDragging = false;
      this._panVelocityX = 0;
      this._panVelocityY = 0;
    } else if (e.button === 0) {
      this._isDragging = true;
      this._isPanning = false;
      this._thetaVelocity = 0;
      this._phiVelocity = 0;
    }
  }

  private _handlePointerMove(e: PointerEvent): void {
    const dx = e.clientX - this._lastPointerX;
    const dy = e.clientY - this._lastPointerY;
    this._lastPointerX = e.clientX;
    this._lastPointerY = e.clientY;

    if (this._isDragging) {
      this._thetaVelocity = -dx * 0.003 * this.rotateSpeed;
      this._phiVelocity = -dy * 0.003 * this.rotateSpeed;
    }

    if (this._isPanning) {
      this._panVelocityX = dx;
      this._panVelocityY = dy;
    }
  }

  private _handlePointerUp(e: PointerEvent): void {
    if (this._canvas) {
      this._canvas.releasePointerCapture(e.pointerId);
    }
    this._isDragging = false;
    this._isPanning = false;
  }

  private _handleWheel(e: WheelEvent): void {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 1 : -1;
    // Zoom factor proportional to current distance for smooth zooming
    this._zoomVelocity = delta * this._radius * 0.08 * this.zoomSpeed;
  }
}
