import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Plus, Swords } from 'lucide-react';
import Button from '../../../components/Button.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import PageHeader from '../../../components/PageHeader.jsx';
import Segmented from '../../../components/Segmented.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { datosDe, miNivel, partidosApi } from '../api.js';
import ErrorPartido from '../components/ErrorPartido.jsx';
import PartidoCard from '../components/PartidoCard.jsx';
import ReglaNivel from '../components/ReglaNivel.jsx';
import { esCaida } from '../errores.js';
import { agruparMios } from '../partido.js';

const LIMITE = 12;
const VISTAS = [
  { value: 'nivel', label: 'A mi nivel' },
  { value: 'todos', label: 'Todos' },
  { value: 'mios', label: 'Mis partidos' },
];
const GRUPOS = [
  ['sinResultado', 'Falta el resultado'],
  ['proximos', 'Próximos'],
  ['aplazados', 'Aplazados'],
  ['anteriores', 'Anteriores y cancelados'],
];

const enlace = (to, texto, clase = 'btn-court') => <Link className={`btn ${clase}`} to={to}><span className="lbl">{texto}</span></Link>;

/** Lo que enseña cada vista. En «A mi nivel» hace falta saber mi nivel; en las demás solo adorna las tarjetas. */
async function cargar({ ver, offset, userId }) {
  if (ver === 'mios') {
    const { items } = await partidosApi.mios(userId);
    return { ver, offset, items, total: items.length, ...(await datosDe(items)) };
  }
  const porNivel = ver === 'nivel';
  const nivel = await miNivel(userId).catch((err) => {
    if (porNivel) throw err;
    return undefined;
  });
  if (porNivel && nivel == null) return { ver, offset, sinNivel: true, items: [], total: 0 };
  const { items, total } = await partidosApi.abiertos({ nivel: porNivel ? nivel : undefined, limit: LIMITE, offset });
  return { ver, offset, nivel, items, total, ...(await datosDe(items)) };
}

function Tarjetas({ partidos, data, user, mio }) {
  return (
    <div className="matches stagger">
      {partidos.map((p, i) => (
        <PartidoCard key={p.id} partido={p} club={data.clubes[p.clubId]} jugadores={data.jugadores} user={user} nivel={data.nivel} mio={mio} index={i} />
      ))}
    </div>
  );
}

function Paginas({ offset, total, onChange }) {
  if (total <= LIMITE) return null;
  const hasta = Math.min(offset + LIMITE, total);
  return (
    <div className="match-pager">
      <span className="small muted num">{offset + 1}–{hasta} de {total}</span>
      <Button size="sm" variant="ghost" disabled={offset === 0} onClick={() => onChange(offset - LIMITE)}>Anteriores</Button>
      <Button size="sm" variant="ghost" disabled={hasta >= total} onClick={() => onChange(offset + LIMITE)}>Siguientes</Button>
    </div>
  );
}

function SinPartidos({ ver, sinNivel }) {
  const vacios = {
    nivel: sinNivel
      ? ['No sabemos tu nivel', 'Ponlo en tu perfil para ver los partidos que encajan contigo.', enlace('/perfil', 'Ir a mi perfil')]
      : ['No hay partidos de tu nivel', 'Puede haber otros que no piden nivel: míralos en «Todos».', enlace('/partidos?ver=todos', 'Ver todos')],
    todos: ['No hay partidos abiertos', 'Abre tú uno desde una de tus reservas.', enlace('/partidos/nuevo', 'Abrir partido')],
    mios: ['Todavía no juegas ningún partido', 'Únete a uno abierto o abre el tuyo desde una reserva.', enlace('/partidos?ver=todos', 'Ver partidos abiertos')],
  };
  const [titulo, texto, accion] = vacios[ver];
  return <div className="card"><EmptyState icon={Swords} title={titulo} actions={accion}>{texto}</EmptyState></div>;
}

function MisPartidos({ data, user }) {
  const grupos = agruparMios(data.items);
  return GRUPOS.filter(([clave]) => grupos[clave].length > 0).map(([clave, titulo]) => (
    <section className="match-group" key={clave}>
      <h2 className="h2">{titulo}</h2>
      <Tarjetas partidos={grupos[clave]} data={data} user={user} mio />
    </section>
  ));
}

function Contenido({ data, user, onPagina }) {
  const { ver, offset, items, total } = data;
  if (items.length === 0 && offset === 0) return <SinPartidos ver={ver} sinNivel={data.sinNivel} />;
  if (ver === 'mios') return <MisPartidos data={data} user={user} />;
  return (
    <>
      <Tarjetas partidos={items} data={data} user={user} />
      <Paginas offset={offset} total={total} onChange={onPagina} />
    </>
  );
}

/** Partidos abiertos (a mi nivel o todos) y los míos. La vista va en la URL: /partidos?ver=todos */
export default function PartidosPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const ver = VISTAS.some((v) => v.value === params.get('ver')) ? params.get('ver') : 'nivel';
  const [pagina, setPagina] = useState({ ver, offset: 0 });
  // Al cambiar de vista, también con un enlace, se vuelve a la primera página.
  const offset = pagina.ver === ver ? pagina.offset : 0;
  const { data, error, loading, reload } = useAsync(() => cargar({ ver, offset, userId: user.sub }), [ver, offset, user.sub]);
  // Mientras llega otra vista no se enseñan los partidos de la anterior.
  const actual = data?.ver === ver ? data : null;

  return (
    <>
      <PageHeader
        title="Partidos"
        actions={<Link className="btn btn-court" to="/partidos/nuevo"><span className="lbl"><Plus className="ic" aria-hidden="true" />Abrir partido</span></Link>}
      >
        Únete a un partido al que le falta gente o abre uno con tu reserva.
      </PageHeader>
      <div className="mb">
        <Segmented label="Qué partidos ver" options={VISTAS} value={ver} onChange={(v) => setParams({ ver: v })} />
      </div>
      {ver === 'nivel' && actual?.nivel != null && <ReglaNivel nivel={actual.nivel} />}
      {error ? (
        <>
          <ErrorPartido error={error} onRetry={reload} />
          {ver === 'nivel' && esCaida(error) && (
            <p className="small muted match-hint">Mientras tanto puedes <Link className="enlace" to="/partidos?ver=todos">ver todos los partidos abiertos</Link>.</p>
          )}
        </>
      ) : actual ? (
        <div aria-busy={loading}><Contenido data={actual} user={user} onPagina={(o) => setPagina({ ver, offset: o })} /></div>
      ) : (
        <Skeleton height={280} />
      )}
    </>
  );
}
