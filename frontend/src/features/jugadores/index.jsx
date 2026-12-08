import { lazy } from 'react';
import { UserRound } from 'lucide-react';
import './jugadores.css';

const RegistroPage = lazy(() => import('./pages/RegistroPage.jsx'));
const PerfilPage = lazy(() => import('./pages/PerfilPage.jsx'));

export default {
  routes: [
    { path: '/registro', element: <RegistroPage />, public: true, layout: false },
    { path: '/perfil', element: <PerfilPage /> },
  ],
  nav: [{ to: '/perfil', label: 'Mi perfil', tabLabel: 'Perfil', icon: UserRound, order: 90, tab: true }],
};
