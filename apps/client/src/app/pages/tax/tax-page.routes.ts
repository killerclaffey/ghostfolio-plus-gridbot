import { AuthGuard } from '@ghostfolio/client/core/auth.guard';
import { internalRoutes } from '@ghostfolio/common/routes/routes';

import { Routes } from '@angular/router';

import { GfTaxPageComponent } from './tax-page.component';

export const routes: Routes = [
  {
    canActivate: [AuthGuard],
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./tax-page.component').then((m) => m.GfTaxPageComponent)
      }
    ],
    component: GfTaxPageComponent,
    path: '',
    title: internalRoutes.tax.title
  }
];
