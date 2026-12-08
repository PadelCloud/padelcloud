import { lazy } from 'react';
import { UserRound, Users } from 'lucide-react';
import './jugadores.css';

const RegistroPage = lazy(() => import('./pages/RegistroPage.jsx'));
const PerfilPage = lazy(() => import('./pages/PerfilPage.jsx'));
const JugadoresPage = lazy(() => import('./pages/JugadoresPage.jsx'));
const JugadorPage = lazy(() => import('./pages/JugadorPage.jsx'));

const JUGADOR = ['jugador'];

export default {
  routes: [
    { path: '/registro', element: <RegistroPage />, public: true, layout: false },
    { path: '/perfil', element: <PerfilPage /> },
    { path: '/jugadores', element: <JugadoresPage />, roles: JUGADOR },
    { path: '/jugadores/:id', element: <JugadorPage />, roles: JUGADOR },
  ],
  nav: [
    { to: '/jugadores', label: 'Jugadores', icon: Users, roles: JUGADOR, order: 20, tab: true, description: 'Gente de tu nivel en tu ciudad' },
    { to: '/perfil', label: 'Mi perfil', tabLabel: 'Perfil', icon: UserRound, order: 90, tab: true },
  ],
};
