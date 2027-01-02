// Feature Partidos (P4). Rutas y entradas de menú que la parte común descubre sola.
import { lazy } from 'react';
import { Swords } from 'lucide-react';
import './partidos.css';

const PartidosPage = lazy(() => import('./pages/PartidosPage.jsx'));
const AbrirPartidoPage = lazy(() => import('./pages/AbrirPartidoPage.jsx'));
const PartidoPage = lazy(() => import('./pages/PartidoPage.jsx'));
const ResultadoPage = lazy(() => import('./pages/ResultadoPage.jsx'));

const JUGADOR = ['jugador'];
// El admin_club gestiona los partidos de su club: ve el detalle, cancela y registra resultados.
const JUGADOR_Y_CLUB = ['jugador', 'admin_club'];

export default {
  routes: [
    { path: '/partidos', element: <PartidosPage />, roles: JUGADOR },
    { path: '/partidos/nuevo', element: <AbrirPartidoPage />, roles: JUGADOR },
    { path: '/partidos/:id', element: <PartidoPage />, roles: JUGADOR_Y_CLUB },
    { path: '/partidos/:id/resultado', element: <ResultadoPage />, roles: JUGADOR_Y_CLUB },
  ],
  nav: [
    { to: '/partidos', label: 'Partidos', icon: Swords, roles: JUGADOR, order: 30, tab: true, description: 'Únete a un partido de tu nivel o abre el tuyo' },
  ],
};
