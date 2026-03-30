/**
 * Frame timing with EMA (exponential moving average) smoothing.
 */

export class FrameTimer {
  /** Raw frame time in milliseconds for the last frame. */
  deltaMs = 0;

  /** EMA-smoothed frame time in milliseconds. */
  smoothDeltaMs = 16.67;

  /** Frames per second computed from the smoothed frame time. */
  get fps(): number {
    return this.smoothDeltaMs > 0 ? 1000 / this.smoothDeltaMs : 0;
  }

  /** Total number of frames recorded. */
  frameCount = 0;

  private _startTime = 0;
  private readonly _emaSmoothingFactor = 0.1;

  /**
   * Call at the beginning of a frame.
   */
  begin(): void {
    this._startTime = performance.now();
  }

  /**
   * Call at the end of a frame. Computes delta and updates EMA.
   */
  end(): void {
    const now = performance.now();
    this.deltaMs = now - this._startTime;
    this.frameCount++;

    // EMA: smoothed = alpha * current + (1 - alpha) * previous
    if (this.frameCount === 1) {
      this.smoothDeltaMs = this.deltaMs;
    } else {
      this.smoothDeltaMs =
        this._emaSmoothingFactor * this.deltaMs +
        (1 - this._emaSmoothingFactor) * this.smoothDeltaMs;
    }
  }
}
