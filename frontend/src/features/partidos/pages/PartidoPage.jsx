import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ChevronLeft, CloudRain, Clock, LogOut, X } from 'lucide-react';
import Button from '../../../components/Button.jsx';
import HoldButton from '../../../components/HoldButton.jsx';
import Notice from '../../../components/Notice.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useToast } from '../../../components/Toaster.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import NotFoundPage from '../../../pages/NotFoundPage.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { datosDe, miNivel, partidosApi, pistaDelPartido } from '../api.js';
import Cabecera from '../components/Cabecera.jsx';
import { EstadoChip, NivelChip } from '../components/Chips.jsx';
import ErrorPartido from '../components/ErrorPartido.jsx';
import Pista from '../components/Pista.jsx';
import { errorAlDejarlo, errorAlUnirse } from '../errores.js';
import { formatNivel, rangoTexto } from '../nivel.js';
import { esOrganizador, juega, motivoNoUnirse, nombresPareja, puedeCancelar, puedeGestionar, puedeRegistrarResultado, puedeSalir } from '../partido.js';
import { ganadora, resultadoTexto } from '../resultado.js';

/** El partido con sus nombres. La pista y la hora de fin solo las puede leer quien juega o el club. */
async function completar(partido, user) {
  const veReserva = juega(partido, user.sub) || puedeGestionar(partido, user);
  const [datos, lugar] = await Promise.all([datosDe([partido]), veReserva ? pistaDelPartido(partido) : null]);
  return { partido, lugar, ...datos };
}

async function cargar(id, user) {
  const [partido, nivel] = await Promise.all([
    partidosApi.get(id),
    user.rol === 'jugador' ? miNivel(user.sub).catch(() => undefined) : undefined,
  ]);
  return { nivel, ...(await completar(partido, user)) };
}

function lugarTexto({ partido, clubes, lugar }) {
  const club = clubes[partido.clubId]?.nombre ?? 'Club';
  return lugar?.pista ? `${club} · ${lugar.pista.nombre}` : club;
}

function Resultado({ partido, jugadores }) {
  if (partido.estado !== 'jugado') return null;
  const nombreDe = (id) => jugadores[id]?.nombre ?? 'Jugador';
  const pareja = ganadora(partido.resultado) === 0 ? partido.jugadores.slice(0, 2) : partido.jugadores.slice(2);
  return (
    <div className="match-result">
      <div className="display h1 num">{resultadoTexto(partido.resultado)}</div>
      <p className="small muted">Ganan {nombresPareja(pareja, nombreDe)}</p>
      {partido.eloPendiente && (
        <Notice icon={Clock}>El resultado está guardado. El ELO de los jugadores se actualizará en unos minutos.</Notice>
      )}
    </div>
  );
}

const noSeUne = (partido, nivel) => ({
  torneo: 'Es un partido de torneo: a los jugadores los pone el club.',
  completo: 'Este partido ya está completo.',
  empezado: 'Este partido ya ha empezado.',
  nivel: `Este partido pide nivel ${formatNivel(partido.nivelObjetivo)} y el tuyo es ${formatNivel(nivel)}. Puedes unirte a los de nivel ${rangoTexto(nivel)}.`,
});

/** Lo que puede hacer quien mira el partido. Un solo botón principal. */
function Acciones({ partido, nivel, user, ocupado, onUnirse, onSalir, onCancelar }) {
  const motivo = motivoNoUnirse(partido, user, nivel);
  const aviso = noSeUne(partido, nivel)[motivo];
  return (
    <div className="match-actions">
      {motivo === null && <Button variant="court" loading={ocupado} onClick={onUnirse}>Unirme al partido</Button>}
      {aviso && (
        <>
          {motivo === 'nivel' && <Button variant="court" disabled>Unirme al partido</Button>}
          <p className="small muted">{aviso}</p>
        </>
      )}
      {puedeRegistrarResultado(partido, user) && (
        <Link className="btn btn-court" to={`/partidos/${partido.id}/resultado`}><span className="lbl">Registrar resultado</span></Link>
      )}
      {puedeSalir(partido, user) && (
        <HoldButton icon={LogOut} onConfirm={onSalir} disabled={ocupado} holdingLabel="Saliendo…">Mantén para salirte</HoldButton>
      )}
      {puedeCancelar(partido, user) && (
        <div>
          <HoldButton icon={X} onConfirm={onCancelar} disabled={ocupado} holdingLabel="Cancelando…">Mantén para cancelar el partido</HoldButton>
          <p className="tiny muted match-hint">
            {partido.estado !== 'aplazado' && 'También se cancela la reserva de la pista. '}
            {esOrganizador(partido, user.sub) && 'Como lo organizas tú, no puedes salirte sin cancelarlo.'}
          </p>
        </div>
      )}
    </div>
  );
}

/** Detalle de un partido: quién juega, unirse, salir, cancelar y el resultado */
export default function PartidoPage() {
  const { id } = useParams();
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const { data, error, reload, setData } = useAsync(() => cargar(id, user), [id, user.sub]);
  const [accion, setAccion] = useState({ ocupado: false, error: null });

  if (error) {
    // 404 no existe; 400 es una URL con un id mal escrito.
    if (error.status === 404 || error.status === 400) return <NotFoundPage />;
    return <ErrorPartido error={error} onRetry={reload} />;
  }
  if (!data) return <Skeleton height={320} />;
  const { partido, nivel, jugadores } = data;

  async function mostrar(nuevo) {
    const completo = await completar(nuevo, user);
    setData((d) => ({ ...d, ...completo }));
  }

  /** Hace la acción y enseña el partido que queda. Si falla, lo vuelve a leer para explicar qué ha pasado. */
  async function hacer(peticion, { titulo, sub, explicar }) {
    setAccion({ ocupado: true, error: null });
    try {
      await mostrar((await peticion()) ?? (await partidosApi.get(id)));
      setAccion({ ocupado: false, error: null });
      toast(titulo, sub, 'ok');
    } catch (err) {
      const ahora = await partidosApi.get(id).catch(() => null);
      if (ahora) await mostrar(ahora);
      setAccion({ ocupado: false, error: explicar(err, ahora ?? partido) });
    }
  }

  const unirse = () => hacer(() => partidosApi.unirse(id), {
    titulo: 'Te has unido al partido',
    sub: 'Lo tienes en Mis partidos',
    explicar: (err, ahora) => errorAlUnirse(err, { partido: ahora, nivel, userId: user.sub }),
  });
  const salir = () => hacer(() => partidosApi.salir(id, user.sub), { titulo: 'Te has salido del partido', sub: 'Tu plaza vuelve a estar libre', explicar: errorAlDejarlo });
  const cancelar = () => hacer(() => partidosApi.cancelar(partido), { titulo: 'Partido cancelado', sub: '', explicar: errorAlDejarlo });

  return (
    <>
      <Link className="back" to={isAdmin ? '/club' : '/partidos'}>
        <ChevronLeft className="ic ic-sm" aria-hidden="true" />{isAdmin ? 'Panel del club' : 'Partidos'}
      </Link>
      <article className="card match match-detail">
        <Cabecera inicio={partido.inicio} fin={data.lugar?.fin} lugar={lugarTexto(data)}>
          <div className="match-chips"><EstadoChip partido={partido} /><NivelChip nivel={partido.nivelObjetivo} /></div>
        </Cabecera>
        <Pista partido={partido} jugadores={jugadores} userId={user.sub} />
        <div className="match-body">
          <Resultado partido={partido} jugadores={jugadores} />
          {partido.estado === 'aplazado' && (
            <Notice kind="rain" icon={CloudRain}>La reserva de la pista se ha cancelado, por ejemplo por lluvia. El partido queda aplazado.</Notice>
          )}
          <ErrorPartido error={accion.error} />
          <Acciones partido={partido} nivel={nivel} user={user} ocupado={accion.ocupado} onUnirse={unirse} onSalir={salir} onCancelar={cancelar} />
        </div>
      </article>
    </>
  );
}
