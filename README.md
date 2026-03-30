# Point Cloud Viewer

High-performance WebGL2 point cloud viewer built with Angular 21. Renders millions of points in real-time using octree-based level-of-detail streaming, GPU memory management, and frame-budget-aware rendering.

## Features

- **LOD streaming** -- octree-based level-of-detail with screen-space error metric
- **WebGL2 rendering** -- custom engine with uber-shader, no Three.js dependency
- **Frustum culling** -- skip nodes outside the camera view
- **Point budget** -- configurable limit (default 2M points) with adaptive quality
- **GPU picking** -- click to select points via offscreen FBO with async readback
- **Clipping** -- up to 6 clip planes and an axis-aligned clip box
- **5 color modes** -- RGB, elevation (viridis), intensity (grayscale), classification (ASPRS), single color
- **Performance HUD** -- real-time FPS, point count, memory, and draw call stats
- **Dark professional UI** -- Angular standalone components with CSS custom properties
- **SSR-safe** -- viewer route renders client-side only; all other routes support prerendering

## Quick Start

```bash
npm install
ng serve
```

Navigate to [http://localhost:4200/viewer](http://localhost:4200/viewer).

## Project Structure

```
src/app/
├── app.ts / app.html / app.scss     Root component (<router-outlet>)
├── app.routes.ts                     Lazy-loads the viewer feature
├── app.routes.server.ts              SSR render mode config
│
└── features/point-cloud-viewer/
    ├── core/                         Pure TS engine (no Angular imports)
    │   ├── types.ts                  Enums, type aliases, constants
    │   ├── engine-config.ts          EngineConfig interface + defaults
    │   ├── engine.ts                 Engine orchestrator
    │   ├── renderer.ts               WebGL2 renderer + shaders
    │   ├── gpu-resource-mgr.ts       Buffer pool, memory budget
    │   ├── camera.ts                 Orbit camera controller
    │   ├── lod-evaluator.ts          SSE-based octree traversal
    │   ├── chunk-loader.ts           Priority queue, concurrent fetch
    │   ├── pick-engine.ts            GPU + CPU picking
    │   ├── clip-manager.ts           Clip planes and box
    │   └── utils/math.ts             vec3, vec4, mat4, quat
    ├── adapters/                     DatasetAdapter implementations
    ├── services/                     Angular services (ViewerService)
    ├── components/                   UI components (shell, toolbar, HUD)
    ├── models/                       UI state interfaces
    └── styles/                       SCSS variables and themes
```

## Architecture

The codebase is split into two layers:

1. **Engine layer** (`core/`) -- pure TypeScript with zero Angular dependencies. Handles WebGL2 rendering, octree traversal, GPU memory, picking, and clipping. Testable without a DOM.
2. **Angular UI layer** (`components/`, `services/`) -- standalone components that observe engine state via Angular signals and dispatch user actions back to the engine.

For the full architecture reference, see [POINT_CLOUD_VIEWER_ARCHITECTURE.md](./POINT_CLOUD_VIEWER_ARCHITECTURE.md).

For renderer internals (shaders, pipeline, GPU memory), see [POINT_CLOUD_RENDERER.md](./POINT_CLOUD_RENDERER.md).

## Mock Dataset

The included `MockAdapter` generates a synthetic octree for testing without real point cloud files. It procedurally creates an octree with configurable depth, point density, and attribute noise. This lets you develop and test the full rendering pipeline, LOD traversal, and UI without needing LAS/LAZ/E57 data.

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `F3` | Toggle performance HUD |
| `[` | Toggle left panel |
| `]` | Toggle right panel |
| `1` | Color mode: RGB |
| `2` | Color mode: Elevation |
| `3` | Color mode: Intensity |
| `4` | Color mode: Classification |
| `5` | Color mode: Single Color |
| `Home` | Reset camera to default view |

## Future Integration

To connect real point cloud data, implement the `DatasetAdapter` interface:

```typescript
interface DatasetAdapter {
  getMetadata(): Promise<DatasetMetadata>;
  fetchNodeData(key: NodeKey): Promise<ChunkData>;
  getHierarchy(key: NodeKey): Promise<NodeKey[]>;
  abort?(key: NodeKey): void;
}
```

Supported future formats:

- **LAS/LAZ** -- via `laz-perf` or `copc.js` for browser decompression
- **COPC** -- Cloud-Optimized Point Cloud with HTTP range requests
- **E57** -- with server-side octree conversion
- **Potree** -- direct adapter to Potree's `hierarchy.bin` / `octree.bin`
- **3D Tiles** -- OGC `pnts` tile format

Place new adapters in `src/app/features/point-cloud-viewer/adapters/` and register them via the viewer service.

## Development

### Serve

```bash
ng serve
```

### Build

```bash
ng build
```

Production artifacts are written to `dist/`.

### Test

```bash
ng test
```

### Lint

```bash
ng lint
```
