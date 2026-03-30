# Point Cloud Viewer Architecture

## 1. Overview

The Point Cloud Viewer is a high-performance, browser-based 3D point cloud visualization tool built on **Angular 21** with a **custom WebGL2 rendering engine**. It is designed to handle datasets of tens of millions of points through octree-based level-of-detail (LOD) streaming, GPU memory management, and frame-budget-aware rendering.

### Tech Stack

| Layer | Technology |
|-------|-----------|
| UI framework | Angular 21 (standalone components, signals) |
| Rendering | Custom WebGL2 engine (no Three.js dependency) |
| Math | Custom column-major mat4/vec3/quat library (zero-allocation design) |
| Styling | SCSS with CSS custom properties (dark theme) |
| SSR | Angular SSR with client-only rendering for the viewer route |
| Build | Angular CLI with Vite |

### Design Goals

- **Zero external 3D dependencies** -- the engine is self-contained pure TypeScript, testable without a DOM.
- **Strict separation** between the engine layer (pure TS, no Angular imports) and the Angular UI layer.
- **Frame-budget rendering** -- never exceed the point budget, never block the main thread with GPU uploads.
- **Pluggable data sources** -- the `DatasetAdapter` interface decouples the engine from any specific file format or backend.
- **SSR-safe** -- the viewer route is marked `RenderMode.Client`; no WebGL calls happen during server prerender.

## 2. Architecture Layers

```
┌──────────────────────────────────────────────────┐
│  Angular UI Layer                                │
│  (components, services, signals, templates)      │
│  ┌────────────────────────────────────────────┐  │
│  │  ViewerShellComponent                      │  │
│  │  ├── ToolbarComponent                      │  │
│  │  ├── SidePanelComponent                    │  │
│  │  ├── CanvasHostComponent                   │  │
│  │  ├── PerformanceHudComponent               │  │
│  │  └── StatusBarComponent                    │  │
│  └────────────────────────────────────────────┘  │
├──────────────────────────────────────────────────┤
│  Bridge (Angular Service)                        │
│  ViewerService: wraps engine, exposes signals    │
├──────────────────────────────────────────────────┤
│  Engine Layer (pure TypeScript, no Angular)       │
│  ┌────────────────────────────────────────────┐  │
│  │  PointCloudEngine                          │  │
│  │  ├── Renderer (WebGL2)                     │  │
│  │  ├── GpuResourceManager                    │  │
│  │  ├── SceneGraph                            │  │
│  │  ├── Camera (orbit controller)             │  │
│  │  ├── LODEvaluator                          │  │
│  │  ├── ChunkLoader                           │  │
│  │  ├── PickEngine                            │  │
│  │  ├── ClipManager                           │  │
│  │  └── PerformanceTracker                    │  │
│  └────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────┘
```

**Why separated?** The engine has no dependency on Angular, `@angular/core`, or RxJS. This means:

- Unit tests can run in a headless GL context without bootstrapping Angular.
- The engine can be reused in a vanilla JS/React/Vue project.
- Angular change detection never triggers inside the render loop.
- The bridge service converts engine callbacks into Angular signals, keeping the two worlds in sync without tight coupling.

## 3. Engine Modules

### Renderer

Owns the `WebGL2RenderingContext`. Manages shader compilation, uniform uploads, draw call dispatch, and framebuffer operations. Exposes a `renderFrame(scene, camera)` entry point.

### GPU Resource Manager

Tracks allocated `WebGLBuffer` and `WebGLTexture` objects against a configurable memory budget (default 512 MB). Provides buffer pooling (reuse freed buffers of the same size), upload throttling (max N bytes per frame), and LRU eviction when the budget is exceeded.

### Scene Graph

A flat list of `ChunkNode` objects, each representing an octree node that has been uploaded to the GPU. Each node stores its bounding box, point count, LOD level, VBO handles, and visibility flag.

### Camera

Orbit camera controller with:
- Left-drag: rotate (azimuth/elevation)
- Right-drag: pan
- Scroll: dolly zoom
- Exposes `viewMatrix`, `projectionMatrix`, `frustumPlanes` as read-only typed arrays.
- `fitToBounds(aabb)` for initial framing.

### LOD Evaluator

Performs top-down octree traversal each frame. For each node, computes screen-space error (SSE) based on the node's bounding sphere projected size. If SSE exceeds the threshold, the node's children are requested. Enforces the global point budget by stopping traversal when the budget is reached.

### Chunk Loader

Manages asynchronous loading of octree node data. Maintains a priority queue ordered by SSE (highest priority = largest screen contribution). Limits concurrent requests (`maxConcurrentLoads`). Decoded chunks are queued for GPU upload, which is throttled by the GPU Resource Manager.

### Pick Engine

Supports two modes:
1. **GPU pick pass** -- renders visible chunks to an offscreen FBO with color-encoded point IDs. Uses `readPixels` with a WebGL2 fence for async readback to avoid pipeline stalls.
2. **CPU fallback** -- ray-AABB intersection against the scene graph, then brute-force nearest-point search within the intersected chunk's CPU-side data.

### Clip Manager

Manages up to `MAX_CLIP_PLANES` (6) user-defined clip planes and an axis-aligned clip box. Planes are uploaded as vec4 uniforms; the fragment shader discards fragments on the negative side.

### Performance Tracker

Collects per-frame metrics: frame time, draw calls, points rendered, GPU memory used, chunks loaded, upload bytes. Exposes a rolling-window average and feeds the performance HUD component.

## 4. Data Flow

```
DatasetAdapter          ChunkLoader           GPU Resource Mgr        Renderer
     │                       │                       │                    │
     │  fetchNodeData(key)   │                       │                    │
     │◄──────────────────────│                       │                    │
     │  ArrayBuffer          │                       │                    │
     │──────────────────────►│                       │                    │
     │                       │  decode (parse        │                    │
     │                       │  positions, colors,   │                    │
     │                       │  intensity, class)    │                    │
     │                       │                       │                    │
     │                       │  scheduleUpload(data) │                    │
     │                       │──────────────────────►│                    │
     │                       │                       │  bufferSubData()   │
     │                       │                       │──────────────────► │
     │                       │                       │                    │
     │                       │                       │   drawArrays()     │
     │                       │                       │   per visible node │
     │                       │                       │──────────────────► │
     │                       │                       │                    │  ──► Screen
```

1. The **LOD Evaluator** determines which octree nodes should be visible.
2. Missing nodes are enqueued in the **Chunk Loader's** priority queue.
3. The Chunk Loader calls the **DatasetAdapter** to fetch raw data (network, file, or generated).
4. Decoded point data is handed to the **GPU Resource Manager** for throttled upload.
5. The **Renderer** iterates visible nodes and issues `drawArrays` calls.

## 5. Render Loop

Each frame (driven by `requestAnimationFrame`) executes the following sequence:

| Step | Action |
|------|--------|
| 1 | `PerformanceTracker.beginFrame()` |
| 2 | Process input events (camera controller updates view/projection matrices) |
| 3 | Extract frustum planes from the updated VP matrix |
| 4 | **LOD traversal**: walk the octree top-down, compute SSE per node, collect visible set |
| 5 | Enqueue newly-needed nodes into the Chunk Loader priority queue |
| 6 | **GPU upload**: upload up to `maxUploadBytesPerFrame` of pending chunk data |
| 7 | Mark uploaded nodes as `Visible` in the scene graph |
| 8 | **Render pass**: clear, set global uniforms, draw all visible nodes |
| 9 | (Optional) **Pick pass**: if a pick request is pending, render to offscreen FBO |
| 10 | `PerformanceTracker.endFrame()`, notify UI of updated stats |

## 6. LOD System

### Octree Structure

The dataset is spatially subdivided into an octree. Each node has a key string (e.g., `"r"` for root, `"r0"` through `"r7"` for the 8 children, `"r03"` for a grandchild). The key encodes the path from root.

### Screen-Space Error (SSE)

For each node, the SSE is computed as:

```
projectedSize = (nodeRadius / distanceToCamera) * screenHeight / (2 * tan(fovY/2))
SSE = projectedSize / nodePointSpacing
```

If `SSE > sseThreshold`, the node should be refined (its children loaded). If `SSE <= sseThreshold`, this LOD level is sufficient.

### Point Budget Enforcement

During traversal, the evaluator accumulates the point count of each node added to the visible set. When the cumulative count reaches `pointBudget`, traversal stops -- even if deeper nodes have high SSE. Nodes are prioritized by SSE descending, so the most visually impactful nodes are always included first.

## 7. Chunk Loading

### Priority Queue

Nodes requested by the LOD evaluator are inserted into a max-heap keyed by SSE. Each frame, the loader dequeues up to `maxConcurrentLoads` items and begins fetching.

### Concurrent Loading

A semaphore limits in-flight requests (default: 4). Completed loads are placed in an upload queue, not immediately sent to the GPU.

### Upload Scheduling

The GPU Resource Manager drains the upload queue each frame, stopping when `maxUploadBytesPerFrame` (default: 4 MB) is reached. This prevents frame hitches from large uploads.

### LRU Eviction

When GPU memory exceeds `gpuMemoryBudget`, the least-recently-rendered nodes are evicted. Their GPU buffers are returned to the buffer pool. The CPU-side data may be retained in an LRU cache (`chunkCacheSize` entries) to avoid re-fetching.

### Node Lifecycle

Each node progresses through states defined in `NodeLifecycle`:

```
Empty → Queued → Loading → Loaded → Uploaded → Visible → Evicted
                                                    ↑          │
                                                    └──────────┘
                                                  (re-upload from cache)
```

## 8. Angular Integration

### Signals as the Bridge

The `ViewerService` (Angular injectable) wraps the `PointCloudEngine`. It exposes Angular `signal()` values for:

- `renderSettings` (point size, color mode, shape, etc.)
- `cameraState` (position, target)
- `performanceStats` (FPS, point count, memory)
- `selectedPoint` (pick result)

The service subscribes to engine callbacks and writes to signals inside `NgZone.run()` so change detection picks up updates.

### UI-to-Engine Flow

When the user changes a slider or dropdown, the component writes to a signal or calls a service method. The service calls the corresponding engine API (e.g., `engine.setColorMode(ColorMode.Elevation)`). The change takes effect on the next `requestAnimationFrame`.

### Engine-to-UI Flow

The engine emits events (frame stats, pick results) via callbacks registered during initialization. The service converts these into signal writes. Angular components that read these signals re-render automatically.

### SSR Safety

- `app.routes.server.ts` marks the `viewer` path as `RenderMode.Client`, so the server never attempts to render it.
- Engine code guards all `window`, `document`, and WebGL access behind platform checks or is simply never instantiated on the server.
- The `CanvasHostComponent` uses `afterNextRender()` to defer engine initialization to the browser.

## 9. Dataset Adapter Pattern

### Interface Contract

```typescript
interface DatasetAdapter {
  /** Metadata about the full dataset (bounds, point count, octree depth). */
  getMetadata(): Promise<DatasetMetadata>;

  /** Fetch the raw data for a single octree node. */
  fetchNodeData(key: NodeKey): Promise<ChunkData>;

  /** Return the hierarchy (which children exist for a given node). */
  getHierarchy(key: NodeKey): Promise<NodeKey[]>;

  /** Optional: abort an in-flight request. */
  abort?(key: NodeKey): void;
}
```

### Implementing a New Adapter

To connect to a real point cloud backend:

1. **Create a class** implementing `DatasetAdapter` in `src/app/features/point-cloud-viewer/adapters/`.
2. **`getMetadata()`** -- return bounding box, total point count, root node key, coordinate system info.
3. **`fetchNodeData(key)`** -- fetch the binary blob for the given node, decode it into typed arrays (`Float32Array` for positions, `Uint8Array` for colors, etc.), return as `ChunkData`.
4. **`getHierarchy(key)`** -- return the list of existing child keys. For Potree, this comes from the `hierarchy.bin` file. For LAS/LAZ, you may need a server that pre-builds the octree.
5. **Register** the adapter in the viewer module's providers or pass it to the engine at init time.

### Candidate Formats

| Format | Notes |
|--------|-------|
| LAS/LAZ | Industry standard. Use `laz-perf` or `copc.js` for browser-side decompression. Server must provide octree indexing. |
| E57 | XML + binary. Requires server-side conversion to a streamable octree format. |
| Potree | Already octree-structured. Adapter maps directly to Potree's `hierarchy.bin` and `octree.bin` files. |
| COPC | Cloud-Optimized Point Cloud (LAZ 1.4 with spatial index). Ideal -- supports HTTP range requests, no server needed. |
| 3D Tiles | OGC standard. `pnts` tile format can be decoded directly. |

## 10. Extension Points

### New Color Modes

1. Add a new entry to the `ColorMode` enum in `core/types.ts`.
2. Add the corresponding branch in the fragment shader's color mode switch.
3. If the mode needs per-point data (e.g., return number), add a new VBO attribute and update the vertex shader.
4. Update the UI dropdown in the toolbar component.

### New Data Sources

Implement a new `DatasetAdapter` (see section 9). No engine changes required.

### WebGPU Upgrade Path

The engine's rendering interface is designed to be abstractable:

1. Define a `RenderPipeline` interface with methods like `createBuffer()`, `uploadData()`, `draw()`, `readPixels()`.
2. The current WebGL2 code becomes the `WebGL2Pipeline` implementation.
3. A `WebGPUPipeline` implementation uses `GPUDevice`, `GPURenderPipeline`, compute shaders for LOD, etc.
4. The `PointCloudEngine` is parameterized by `RenderPipeline`, making the switch transparent to Angular.

### Additional Extension Points

- **Custom shaders**: add new shader programs to the renderer for effects like EDL (Eye-Dome Lighting).
- **Measurement tools**: use the pick engine's 3D coordinates for distance/area measurements.
- **Annotations**: overlay HTML elements positioned via `project(worldPos)` from the camera.
- **Cross-sections**: extend the clip manager to support arbitrary oriented planes with thickness.

## 11. Folder Structure

```
src/app/
├── app.ts                          # Root component (just <router-outlet>)
├── app.html                        # Root template
├── app.scss                        # Root styles (fullscreen host)
├── app.routes.ts                   # Lazy-loads viewer feature
├── app.routes.server.ts            # SSR: viewer = Client, rest = Prerender
├── app.config.ts                   # Angular providers (router, hydration)
├── app.config.server.ts            # Server-specific providers
│
└── features/
    └── point-cloud-viewer/
        ├── viewer.routes.ts        # Feature routes (viewer shell)
        │
        ├── core/                   # Pure TypeScript engine (no Angular)
        │   ├── types.ts            # Enums (ColorMode, PointShape, NodeLifecycle), type aliases
        │   ├── engine-config.ts    # EngineConfig interface + defaults
        │   ├── engine.ts           # PointCloudEngine orchestrator
        │   ├── renderer.ts         # WebGL2 renderer, shader management
        │   ├── gpu-resource-mgr.ts # Buffer pool, memory budget, upload throttling
        │   ├── scene-graph.ts      # Flat node list, visibility flags
        │   ├── camera.ts           # Orbit camera, frustum extraction
        │   ├── lod-evaluator.ts    # SSE-based octree traversal
        │   ├── chunk-loader.ts     # Priority queue, concurrent fetch, decode
        │   ├── pick-engine.ts      # GPU pick + CPU fallback
        │   ├── clip-manager.ts     # Clip planes and clip box
        │   ├── perf-tracker.ts     # Frame timing, rolling averages
        │   ├── shaders/            # GLSL source strings
        │   │   ├── point.vert.ts
        │   │   ├── point.frag.ts
        │   │   └── pick.frag.ts
        │   └── utils/
        │       └── math.ts         # vec3, vec4, mat4, quat (zero-alloc)
        │
        ├── adapters/               # DatasetAdapter implementations
        │   └── mock-adapter.ts     # Synthetic octree generator for testing
        │
        ├── services/               # Angular services
        │   └── viewer.service.ts   # Bridge: engine ↔ Angular signals
        │
        ├── components/             # Angular standalone components
        │   ├── viewer-shell/       # Top-level layout (hosts all child components)
        │   ├── canvas-host/        # Owns the <canvas>, inits engine
        │   ├── toolbar/            # Color mode, point size, point shape controls
        │   ├── side-panel/         # Dataset info, clipping, render settings
        │   ├── performance-hud/    # FPS, points, memory overlay
        │   └── status-bar/         # Bottom bar (coordinates, selection info)
        │
        ├── models/                 # UI-layer state interfaces
        │   └── viewer-state.model.ts
        │
        └── styles/                 # Shared SCSS
            └── _variables.scss     # CSS custom properties (colors, fonts, spacing)
```
