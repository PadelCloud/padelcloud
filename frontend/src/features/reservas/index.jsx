// Feature Reservas (P3). Rutas y entradas de menú que la parte común descubre sola.
// La ficha del club (P2) enlaza a /reservas/nueva?clubId=&pistaId= en cuanto existe la ruta.
import { lazy } from 'react';
import { CalendarDays } from 'lucide-react';
import './reservas.css';

const MisReservasPage = lazy(() => import('./pages/MisReservasPage.jsx'));
const NuevaReservaPage = lazy(() => import('./pages/NuevaReservaPage.jsx'));

const JUGADOR = ['jugador'];

export default {
  routes: [
    { path: '/reservas', element: <MisReservasPage />, roles: JUGADOR },
    { path: '/reservas/nueva', element: <NuevaReservaPage />, roles: JUGADOR },
  ],
  nav: [
    { to: '/reservas', label: 'Mis reservas', tabLabel: 'Reservas', icon: CalendarDays, roles: JUGADOR, order: 20, tab: true, description: 'Tus próximas reservas y las que ya jugaste' },
  ],
};
