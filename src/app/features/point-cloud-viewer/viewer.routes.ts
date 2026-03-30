import { Routes } from '@angular/router';

export const viewerRoutes: Routes = [
  {
    path: '',
    loadComponent: () =>
      import('./viewer-page/viewer-page').then(m => m.ViewerPageComponent),
  },
];
