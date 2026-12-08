import { lazy } from 'react';

const RegistroPage = lazy(() => import('./pages/RegistroPage.jsx'));

export default {
  routes: [{ path: '/registro', element: <RegistroPage />, public: true, layout: false }],
  nav: [],
};
