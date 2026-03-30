# Point Cloud Renderer

Technical reference for the WebGL2 rendering pipeline used by the Point Cloud Viewer.

## 1. Rendering Pipeline

### WebGL2 Context

The renderer acquires a `WebGL2RenderingContext` from the `<canvas>` element with the following attributes:

```typescript
{ alpha: false, antialias: false, depth: true, stencil: false, preserveDrawingBuffer: false }
```

`antialias` is off because point primitives do not benefit from MSAA and it wastes bandwidth. `preserveDrawingBuffer` is off for performance; screenshots use a separate `readPixels` pass.

### Shader Programs

Two shader programs are compiled at init:

| Program | Vertex | Fragment | Purpose |
|---------|--------|----------|---------|
| `pointProgram` | `point.vert` | `point.frag` | Main point cloud rendering |
| `pickProgram` | `point.vert` | `pick.frag` | GPU picking (color-encoded IDs) |

Shaders are stored as TypeScript template literal strings in `core/shaders/`. This avoids async loading and enables compile-time checking of GLSL via tooling.

### Draw Call Batching

Each visible octree node becomes one `gl.drawArrays(gl.POINTS, 0, pointCount)` call. Nodes sharing the same VAO layout (which they all do) are drawn sequentially without rebinding the program -- only per-node uniforms (model matrix, node ID for picking) change between calls.

## 2. Shader Architecture

### Uber-Shader Approach

A single vertex/fragment shader pair handles all color modes via a `uniform int u_colorMode` that selects the color computation in the fragment shader. This is chosen over separate shader variants because:

- **Fewer state switches**: switching uniform values is cheaper than switching programs.
- **Simpler maintenance**: one shader to edit, not 5+ variants.
- **Small branch cost**: modern GPUs handle uniform-driven branches efficiently because all fragments take the same path (the branch is coherent).

### Uniform Layout

Key uniforms:

```glsl
// Vertex shader
uniform mat4 u_viewProjection;
uniform mat4 u_model;
uniform float u_pointSize;
uniform float u_screenHeight;
uniform bool u_sizeAttenuation;

// Fragment shader
uniform int u_colorMode;         // 0=RGB, 1=Elevation, 2=Intensity, 3=Classification, 4=SingleColor
uniform vec3 u_fixedColor;       // used when colorMode == 4
uniform vec2 u_elevationRange;   // [min, max] for elevation mapping
uniform int u_pointShape;        // 0=Square, 1=Circle
uniform vec4 u_clipPlanes[6];    // up to 6 clip planes
uniform int u_activeClipPlanes;  // how many are active
uniform vec3 u_clipBoxMin;       // AABB clip box min
uniform vec3 u_clipBoxMax;       // AABB clip box max
uniform bool u_clipBoxEnabled;
```

## 3. Vertex Attribute Layout

Each octree node uses **separate VBOs per attribute** rather than an interleaved buffer. This simplifies partial updates and allows attributes to be optional (e.g., a dataset without intensity).

| Attribute | Location | VBO | Type | Components | Bytes/point |
|-----------|----------|-----|------|------------|-------------|
| `a_position` | 0 | positions | `Float32Array` | 3 (x, y, z) | 12 |
| `a_color` | 1 | colors | `Uint8Array` (normalized) | 3 (r, g, b) | 3 |
| `a_intensity` | 2 | intensity | `Uint16Array` (normalized) | 1 | 2 |
| `a_classification` | 3 | classification | `Uint8Array` | 1 | 1 |

Total per point: **18 bytes** (when all attributes present).

A VAO is created per node, binding the relevant VBOs and attribute pointers. If an attribute is absent, a default constant is used via `gl.vertexAttrib*`.

## 4. Point Rendering

### Point Size Attenuation

When `u_sizeAttenuation` is true, the vertex shader computes:

```glsl
float dist = length((u_view * u_model * vec4(a_position, 1.0)).xyz);
gl_PointSize = u_pointSize * (u_screenHeight / dist);
```

This makes distant points smaller, mimicking perspective foreshortening. The result is clamped to `[1.0, u_maxPointSize]` to avoid sub-pixel points and oversized near points.

### Point Shape

In the fragment shader:

```glsl
if (u_pointShape == 1) { // Circle
    vec2 coord = gl_PointCoord - vec2(0.5);
    if (dot(coord, coord) > 0.25) discard;
}
```

Square points skip this test entirely (no discard overhead).

### Size Clamping

`gl_PointSize` is clamped to the implementation's `gl.ALIASED_POINT_SIZE_RANGE` (queried at init). Typical desktop GPUs support up to 64-256px; mobile may be lower.

## 5. Color Modes

### RGB (mode 0)

Pass through `a_color` directly:
```glsl
fragColor = vec4(v_color, 1.0);
```

### Elevation (mode 1)

Map the point's world-space Y coordinate to a Viridis-like gradient:
```glsl
float t = clamp((v_worldPos.y - u_elevationRange.x) / (u_elevationRange.y - u_elevationRange.x), 0.0, 1.0);
fragColor = vec4(viridis(t), 1.0);
```

The `viridis()` function is implemented as a polynomial approximation (5 coefficients per channel) baked into the shader, avoiding a texture lookup.

### Intensity (mode 2)

Grayscale mapping from the `a_intensity` attribute:
```glsl
float i = v_intensity;
fragColor = vec4(i, i, i, 1.0);
```

### Classification (mode 3)

ASPRS standard classification codes mapped to a lookup table:

| Code | Class | Color |
|------|-------|-------|
| 2 | Ground | `#AA5500` (brown) |
| 3 | Low Vegetation | `#55FF55` (light green) |
| 4 | Medium Vegetation | `#00AA00` (green) |
| 5 | High Vegetation | `#005500` (dark green) |
| 6 | Building | `#FF5555` (red) |
| 9 | Water | `#5555FF` (blue) |
| 0/1 | Unclassified | `#CCCCCC` (gray) |

The LUT is a `uniform vec3 u_classColors[32]` array uploaded once at init.

### Single Color (mode 4)

All points use `u_fixedColor`:
```glsl
fragColor = vec4(u_fixedColor, 1.0);
```

## 6. Clipping

### Clip Planes

Up to 6 planes, each defined as `vec4(nx, ny, nz, d)` where the plane equation is `dot(normal, point) + d = 0`. In the fragment shader:

```glsl
for (int i = 0; i < u_activeClipPlanes; i++) {
    if (dot(u_clipPlanes[i].xyz, v_worldPos) + u_clipPlanes[i].w < 0.0) {
        discard;
    }
}
```

### Clip Box

An axis-aligned bounding box defined by `u_clipBoxMin` and `u_clipBoxMax`. When enabled:

```glsl
if (u_clipBoxEnabled) {
    if (any(lessThan(v_worldPos, u_clipBoxMin)) || any(greaterThan(v_worldPos, u_clipBoxMax))) {
        discard;
    }
}
```

The clip box can be toggled to **keep inside** or **keep outside** via an inversion uniform.

## 7. Picking

### GPU Pick Pass

1. Bind the offscreen **pick FBO** (same resolution as viewport, `RGBA8` color attachment, depth attachment).
2. Clear to `(0, 0, 0, 0)`.
3. Render all visible nodes using `pickProgram`. The vertex shader passes the point index; the fragment shader encodes node ID + point index into RGBA:
   ```glsl
   // 16-bit node ID in RG, 16-bit point index in BA
   fragColor = vec4(
       float(nodeId & 0xFF) / 255.0,
       float((nodeId >> 8) & 0xFF) / 255.0,
       float(pointIdx & 0xFF) / 255.0,
       float((pointIdx >> 8) & 0xFF) / 255.0
   );
   ```
4. Issue a **fence sync** (`gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)`).
5. On the next frame (or when the fence signals), `readPixels` a 1x1 or 3x3 region around the click point.
6. Decode the RGBA value back to node ID + point index. Look up the node's CPU-side data to get world-space coordinates and attributes.

### Async Readback

Using `gl.fenceSync` + `gl.clientWaitSync` (with a timeout of 0 per frame, polled) avoids blocking the render loop on `readPixels`. This is critical because `readPixels` on a recently-rendered FBO can stall the pipeline for milliseconds.

### CPU Fallback

If WebGL2 fences are unavailable or the pick FBO fails:

1. Cast a ray from the camera through the click point.
2. Intersect the ray with every visible node's AABB.
3. For each intersected node (sorted by distance), iterate over the node's CPU-side position data.
4. Find the point closest to the ray (within a tolerance).
5. Return the first match.

This is slower but always works and does not require any GPU readback.

## 8. Point Budget Logic

The point budget (default: 2,000,000 points) is enforced during LOD traversal:

1. **Priority queue**: all candidate nodes are inserted with `priority = SSE`.
2. **Greedy allocation**: dequeue the highest-SSE node. If `accumulatedPoints + node.pointCount <= pointBudget`, add it to the visible set and enqueue its children.
3. **Budget exceeded**: once the budget is full, remaining nodes are skipped. Their parent (already in the visible set at a coarser LOD) provides coverage.
4. **Adaptive quality**: if the camera is close to a region, those nodes have high SSE and consume most of the budget, giving fine detail where it matters. Distant regions get coarser LOD automatically.

## 9. GPU Memory Management

### Budget Tracking

The `GpuResourceManager` maintains a running total of allocated GPU bytes. Each `gl.bufferData` call increments the counter; each buffer deletion decrements it. The budget defaults to 512 MB (`DEFAULT_GPU_MEMORY_BUDGET_MB`).

### LRU Eviction

When a new upload would exceed the budget:

1. Iterate the node list sorted by `lastRenderedFrame` ascending (least recently used first).
2. Delete the LRU node's GPU buffers, mark it as `Evicted`.
3. Repeat until enough space is freed.
4. Evicted nodes retain their CPU data in the chunk cache for fast re-upload if they become visible again.

### Buffer Pooling

Deleted buffers are not immediately destroyed. Instead, they are placed in a size-bucketed pool. When a new buffer of a matching size is needed, it is pulled from the pool and reused via `gl.bufferSubData`, avoiding the overhead of `gl.createBuffer` + `gl.bufferData`.

Buckets are powers of 2, so a 50 KB request uses a 64 KB pooled buffer. Waste is bounded to 2x.

### Upload Throttling

Each frame, the upload queue is drained until `maxUploadBytesPerFrame` (default: 4 MB) is consumed. Remaining uploads are deferred to the next frame. This prevents multi-frame hitches when many nodes become visible at once (e.g., after a large camera movement).

## 10. Performance Considerations

### Batch Draw Calls

Each visible node is one draw call. With a typical LOD, this means 50-200 draw calls per frame -- well within WebGL2 driver efficiency. The renderer avoids per-point draw calls.

### Avoid Blocking Readbacks

`readPixels` is only used for picking, never for rendering. The fence-based async readback ensures the render loop is not stalled.

### Upload Throttling

Large datasets can have gigabytes of point data. Uploading all visible nodes in one frame would freeze the UI. The per-frame byte cap keeps uploads incremental and frame times stable.

### Separate Render from UI

The engine's render loop runs in `requestAnimationFrame`, independent of Angular's change detection cycle. Angular components observe engine state via signals; they never synchronously call into the render path. This prevents change detection from adding latency to the render loop.

### Minimize State Changes

The single uber-shader means zero program switches during the main render pass. VAO binding is the only per-node state change. Uniforms that are constant across all nodes (view-projection matrix, color mode, clip planes) are set once per frame.

### Device Pixel Ratio

The renderer respects `window.devicePixelRatio` (or an override from `EngineConfig`). The canvas backing store is sized to physical pixels, and `gl.viewport` is set accordingly. CSS sizes the canvas to logical pixels. This gives sharp rendering on HiDPI displays without over-rendering on low-DPI ones.

## 11. Future: WebGPU Upgrade Path

### Abstraction Strategy

The engine is designed so that a `RenderPipeline` interface can abstract over the graphics API:

```typescript
interface RenderPipeline {
  init(canvas: HTMLCanvasElement): Promise<void>;
  createBuffer(data: ArrayBuffer, usage: BufferUsage): GPUBufferHandle;
  deleteBuffer(handle: GPUBufferHandle): void;
  uploadSubData(handle: GPUBufferHandle, offset: number, data: ArrayBuffer): void;
  beginFrame(): void;
  setUniforms(uniforms: UniformBlock): void;
  draw(vao: VAOHandle, count: number): void;
  endFrame(): void;
  readPixels(x: number, y: number, w: number, h: number): Promise<Uint8Array>;
  destroy(): void;
}
```

### What Changes

| Concern | WebGL2 | WebGPU |
|---------|--------|--------|
| Context | `WebGL2RenderingContext` | `GPUDevice` + `GPUCanvasContext` |
| Shaders | GLSL 300 es | WGSL |
| Buffers | `WebGLBuffer` + `bufferData` | `GPUBuffer` + `writeBuffer` / staging |
| Draw calls | `drawArrays` | Render pass encoder `draw()` |
| Uniforms | Individual `uniform*` calls | Bind groups + uniform buffers |
| Compute | Not available | Compute shaders for LOD, culling |
| Readback | `readPixels` + fence | `mapAsync` on staging buffer |

### What Stays the Same

- `PointCloudEngine` orchestration logic
- LOD evaluator algorithm (SSE, octree traversal)
- Chunk loader and priority queue
- Camera controller and math library
- All Angular integration code
- `DatasetAdapter` interface and all adapters

### WebGPU Opportunities

- **Compute-based LOD**: run octree traversal on the GPU, eliminating the CPU bottleneck for very large scenes.
- **Indirect draw**: use `drawIndirect` with a compute-generated draw list, reducing CPU-side per-node overhead to near zero.
- **Timestamp queries**: precise GPU timing without stalling, improving the performance tracker's accuracy.
- **Parallel buffer uploads**: WebGPU's explicit staging model allows overlapping upload and render, potentially doubling upload throughput.
