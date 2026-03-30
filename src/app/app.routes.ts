import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: 'viewer',
    loadChildren: () =>
      import('./features/point-cloud-viewer/viewer.routes').then(m => m.viewerRoutes),
  },
  { path: '', redirectTo: 'viewer', pathMatch: 'full' },
  { path: '**', redirectTo: 'viewer' },
];
