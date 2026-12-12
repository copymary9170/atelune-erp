import { useEffect, useRef, useState } from 'react'
import { nubeConfigurada, useSesion, iniciarNube, detenerNube, supabase, reiniciarMetaCuenta } from './nube.js'
import { prepararBaseCuenta } from './db.js'
import { Acceso, IndicadorNube, ConflictoNube } from './components/Nube.jsx'
import { SegundoPaso, useSegundoPaso } from './components/Seguridad.jsx'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Logo, Marca } from './components/ui.jsx'
import Inicio from './pages/Inicio.jsx'
import Agenda from './pages/Agenda.jsx'
import Inventario from './pages/Inventario.jsx'
import Reventa from './pages/Reventa.jsx'
import VentaRapida from './pages/VentaRapida.jsx'
import Mostrador from './pages/Mostrador.jsx'
import Activos from './pages/Activos.jsx'
import Cotizaciones from './pages/Cotizaciones.jsx'
import CotizacionEditor from './pages/CotizacionEditor.jsx'
import CotizacionImprimir from './pages/CotizacionImprimir.jsx'
import Plantillas from './pages/Plantillas.jsx'
import Tasas from './pages/Tasas.jsx'
import Configuracion from './pages/Configuracion.jsx'
import Pedidos, { PedidoDetalle } from './pages/Pedidos.jsx'
import Contactos from './pages/Contactos.jsx'
import Gastos from './pages/Gastos.jsx'
import Caja from './pages/Caja.jsx'
import RegistroDocumental from './pages/RegistroDocumental.jsx'
import Tesoreria from './pages/Tesoreria.jsx'
import ReportesRentabilidad from './pages/ReportesRentabilidad.jsx'
import CuentasPorCobrar from './pages/CuentasPorCobrar.jsx'
import Contabilidad from './pages/Contabilidad.jsx'
import Reparto from './pages/Reparto.jsx'

const MENU = [
  { to: '/', icono: 'M3 11l9-8 9 8M5 10v10h14V10', label: 'Inicio', end: true },
  { seccion: 'Ventas' },
  { to: '/reventa', icono: 'M3 7h18M5 7v14h14V7M8 3h8M9 12h6M9 16h6', label: 'Venta al detal' },
  { to: '/venta-rapida', icono: 'M4 5h16v14H4zM8 10h8M8 14h5', label: 'Venta rápida servicios' },
  { to: '/mostrador', icono: 'M3 5h18v14H3zM7 10h4M14 10h3M7 15h10', label: 'Mostrador mixto' },
  { to: '/cotizaciones', icono: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h6M9 17h6', label: 'Cotizaciones' },
  { to: '/agenda', icono: 'M8 2v4M16 2v4M3 10h18M4 5h16v16H4zM8 15l3 3 5-5', label: 'Agenda del taller' },
  { to: '/pedidos', icono: 'M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10', label: 'Pedidos y producción' },
  { to: '/clientes', icono: 'M16 20v-2a4 4 0 0 0-8 0v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8', label: 'Clientes' },
  { to: '/plantillas', icono: 'M4 4h16v5H4zM4 13h7v7H4zM15 13h5v7h-5z', label: 'Plantillas de trabajo' },
  { seccion: 'Operación' },
  { to: '/inventario', icono: 'M4 7h16v13H4zM4 7l2-4h12l2 4M9 12h6', label: 'Inventario' },
  { to: '/activos', icono: 'M6 9V3h12v6M6 17H4v-6h16v6h-2M7 14h10v7H7z', label: 'Activos y máquinas' },
  { to: '/proveedores', icono: 'M2 6h11v10H2zM13 9h5l4 4v3h-9zM6.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4', label: 'Proveedores' },
  { seccion: 'Finanzas' },
  { to: '/gastos', icono: 'M12 3v18M7 7h10M7 17h10M4 12h16', label: 'Gastos y pagos' },
  { to: '/caja', icono: 'M3 7h18v13H3zM3 7l3-3h15M7 12h10M7 16h6', label: 'Caja y arqueo' },
  { to: '/tesoreria', icono: 'M3 19h18M5 15l5-5 4 3 5-7M16 6h3v3', label: 'Tesorería y reposición' },
  { to: '/cuentas-por-cobrar', icono: 'M4 4h16v16H4zM8 8h8M8 12h5M8 16h7', label: 'Cuentas por cobrar' },
  { to: '/reparto', icono: 'M12 3v9h9A9 9 0 1 1 12 3M15 3.5A9 9 0 0 1 20.5 9H15z', label: 'Reparto de utilidades' },
  { to: '/contabilidad', icono: 'M5 3h14v18H5zM9 7h6M9 11h6M9 15h3', label: 'Contabilidad' },
  { to: '/registro-documental', icono: 'M4 3h16v18H4zM8 8h8M8 12h8M8 16h5', label: 'Documentos de ventas y compras' },
  { to: '/reportes-rentabilidad', icono: 'M3 20V10h4v10M10 20V4h4v16M17 20v-7h4v7', label: 'Reportes de rentabilidad' },
  { seccion: 'Ajustes' },
  { to: '/tasas', icono: 'M4 8h14l-3-3M20 16H6l3 3', label: 'Tasa de cambio' },
  { to: '/configuracion', icono: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2', label: 'Configuración y respaldo' },
]

const TABBAR = ['/mostrador', '/pedidos', '/caja', '/clientes']

export default function App() {
  const sesion = useSesion()
  const segundoPaso = useSegundoPaso(sesion)
  const accesoVerificado = segundoPaso.fase === 'permitida'
  const uid = sesion?.user?.id
  const uidActual = useRef(uid)
  uidActual.current = accesoVerificado ? uid : null
  const [cuentaLocal, setCuentaLocal] = useState({ uid: null, fase: 'comprobando', detalle: '' })

  useEffect(() => {
    detenerNube()
    let vigente = true
    setCuentaLocal({ uid, fase: 'comprobando', detalle: '' })
    if (!nubeConfigurada || !uid || !accesoVerificado) return () => { vigente = false; detenerNube() }

    async function comprobar() {
      try {
        const resultado = await prepararBaseCuenta(uid)
        if (!vigente) return
        if (resultado.estado === 'confirmar') {
          setCuentaLocal({ uid, fase: 'confirmar', detalle: '' })
          return
        }
        if (resultado.nueva && !resultado.migrada) reiniciarMetaCuenta(uid)
        setCuentaLocal({ uid, fase: 'permitida', detalle: '' })
        iniciarNube(uid)
      } catch (error) {
        if (vigente) setCuentaLocal({ uid, fase: 'bloqueada', detalle: error.message })
      }
    }
    comprobar()
    return () => { vigente = false; detenerNube() }
  }, [uid, accesoVerificado])

  async function confirmarPropiedad() {
    const uidConfirmada = uid
    setCuentaLocal({ uid, fase: 'comprobando', detalle: '' })
    try {
      // El consentimiento sólo se aplica a la base antigua, que no se borra.
      const resultado = await prepararBaseCuenta(uidConfirmada, { confirmarLegado: true })
      // La cuenta pudo cambiar mientras se copiaban los datos: no arrancar la
      // sincronización de la sesión anterior ni mostrar su base en otra sesión.
      if (uidActual.current !== uidConfirmada) return
      if (resultado.estado !== 'lista') throw new Error('No se pudo completar la migración de datos.')
      if (resultado.nueva && !resultado.migrada) reiniciarMetaCuenta(uidConfirmada)
      setCuentaLocal({ uid: uidConfirmada, fase: 'permitida', detalle: '' })
      iniciarNube(uidConfirmada)
    } catch (error) {
      if (uidActual.current === uidConfirmada) setCuentaLocal({ uid: uidConfirmada, fase: 'bloqueada', detalle: error.message })
    }
  }

  if (nubeConfigurada && sesion === undefined) return <p className="muted" style={{ padding: 30 }}>Cargando…</p>
  if (nubeConfigurada && !sesion) return <Acceso />
  if (nubeConfigurada && !accesoVerificado) return <SegundoPaso estado={segundoPaso} />
  if (nubeConfigurada && (cuentaLocal.uid !== uid || cuentaLocal.fase === 'comprobando'))
    return <p className="muted" style={{ padding: 30 }}>Preparando la base independiente de esta cuenta…</p>
  if (nubeConfigurada && cuentaLocal.fase !== 'permitida') return (
    <div className="acceso">
      <div className="tarjeta" style={{ maxWidth: 520 }}>
        <Marca size={38} />
        <h2>{cuentaLocal.fase === 'confirmar' ? '¿Te pertenecen los datos antiguos de este navegador?' : 'No se pudo acceder a tus datos locales'}</h2>
        <p>{cuentaLocal.fase === 'confirmar'
          ? 'Se encontraron datos de la versión anterior, todavía sin una cuenta propietaria identificada. Confirma solo si son tuyos: se COPIARÁN a una base exclusiva de tu cuenta. Los originales se conservarán.'
          : 'Para evitar una pérdida o mezcla de información no se abrió el ERP. No borres los datos del navegador ni restauraciones existentes.'}</p>
        {cuentaLocal.detalle && <p className="pendiente">{cuentaLocal.detalle}</p>}
        <div className="acciones">
          {cuentaLocal.fase === 'confirmar' && <button onClick={confirmarPropiedad}>Sí, copiar a mi cuenta</button>}
          <button className="sec" onClick={() => supabase.auth.signOut()}>Cerrar sesión</button>
        </div>
      </div>
    </div>
  )
  return <Interfaz key={uid || 'local'} />
}

function Interfaz() {
  const [abierto, setAbierto] = useState(false)
  const { pathname } = useLocation()
  if (pathname.endsWith('/imprimir'))
    return (
      <Routes>
        <Route path="/cotizaciones/:id/imprimir" element={<CotizacionImprimir />} />
      </Routes>
    )
  return (
    <div className="app">
      <div className="barra-movil">
        <button onClick={() => setAbierto(true)} aria-label="Abrir menú" aria-expanded={abierto}>
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
        </button>
        <Logo size={24} /> <strong>Atelune</strong>
      </div>
      <nav className={'menu' + (abierto ? ' abierto' : '')} onClick={e => { if (!e.target.closest('summary')) setAbierto(false) }}>
        <Marca />
        {MENU.map((m, i) => m.seccion && ['Finanzas', 'Ajustes'].includes(m.seccion) ? (
          <details className="menu-grupo" key={m.seccion} defaultOpen={MENU.slice(i + 1, MENU.findIndex((x, j) => j > i && x.seccion) < 0 ? undefined : MENU.findIndex((x, j) => j > i && x.seccion)).some(x => x.to === pathname)}>
            <summary>{m.seccion}</summary>
            {MENU.slice(i + 1, MENU.findIndex((x, j) => j > i && x.seccion) < 0 ? undefined : MENU.findIndex((x, j) => j > i && x.seccion)).filter(x => x.to).map(x => (
              <NavLink key={x.to} to={x.to} end={x.end}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={x.icono} /></svg>{x.label}</NavLink>
            ))}
          </details>
        ) : m.seccion ? <div className="seccion" key={m.seccion}>{m.seccion}</div> : MENU.slice(0, i).some(x => ['Finanzas', 'Ajustes'].includes(x.seccion)) ? null : (
          <NavLink key={m.to} to={m.to} end={m.end}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={m.icono} /></svg>{m.label}</NavLink>
        ))}

        <div className="espaciador" />
        {nubeConfigurada && <IndicadorNube />}
      </nav>
      <nav className="tabbar" aria-label="Acceso rápido">
        {TABBAR.map((ruta) => MENU.find(m => m.to === ruta)).map((m) => (
          <NavLink key={m.to} to={m.to} end={m.end}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={m.icono} /></svg>
            {m.to === '/mostrador' ? 'Vender' : m.to === '/caja' ? 'Caja' : m.label.split(' ')[0]}
          </NavLink>
        ))}
        <button onClick={() => setAbierto(true)} aria-label="Abrir menú completo">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          Más
        </button>
      </nav>
      <ConflictoNube />
      <main className="contenido">
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/inventario" element={<Inventario />} />
          <Route path="/reventa" element={<Reventa />} />
          <Route path="/venta-rapida" element={<VentaRapida />} />
          <Route path="/mostrador" element={<Mostrador />} />
          <Route path="/activos" element={<Activos />} />
          <Route path="/cotizaciones" element={<Cotizaciones />} />
          <Route path="/cotizaciones/:id" element={<CotizacionEditor />} />
          <Route path="/plantillas" element={<Plantillas />} />
          <Route path="/pedidos" element={<Pedidos />} />
          <Route path="/agenda" element={<Agenda />} />
          <Route path="/pedidos/:id" element={<PedidoDetalle />} />
          <Route path="/clientes" element={<Contactos tipo="clientes" key="clientes" />} />
          <Route path="/proveedores" element={<Contactos tipo="proveedores" key="proveedores" />} />
          <Route path="/gastos" element={<Gastos />} />
          <Route path="/caja" element={<Caja />} />
          <Route path="/tesoreria" element={<Tesoreria />} />
          <Route path="/cuentas-por-cobrar" element={<CuentasPorCobrar />} />
          <Route path="/reparto" element={<Reparto />} />
          <Route path="/contabilidad" element={<Contabilidad />} />
          <Route path="/registro-documental" element={<RegistroDocumental />} />
          <Route path="/reportes-rentabilidad" element={<ReportesRentabilidad />} />
          <Route path="/tasas" element={<Tasas />} />
          <Route path="/configuracion" element={<Configuracion />} />
        </Routes>
      </main>
    </div>
  )
}
