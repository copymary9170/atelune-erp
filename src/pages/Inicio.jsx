import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db, ESTADOS_PEDIDO, codigoPedido, datosContables } from '../db.js'
import { generarAsientos, estadoResultados } from '../lib/contabilidad.js'
import { useConfig, useTasa, Avisos } from '../components/ui.jsx'
import { sugerenciasReposicion } from '../lib/reposicion-inventario.js'
import { codigo, ESTADOS } from './Cotizaciones.jsx'
import { n, saldoPedido, personas } from '../lib/calc.js'
import { usd, num, fecha, hoy } from '../lib/format.js'
import { facturasPorPagar } from '../lib/proveedores-facturas.js'
import { alertasMargenReposicion, agendaDinero } from '../lib/gestion-comercial.js'

function Icono({ d, tono = '' }) {
  return (
    <span className={'kpi-icono ' + tono} aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </span>
  )
}

export default function Inicio() {
  const config = useConfig()
  const tasa = useTasa()
  const productos = useLiveQuery(() => db.productos.toArray(), [], [])
  const activos = useLiveQuery(() => db.activos.count(), [], 0)
  const pedidos = useLiveQuery(() => db.pedidos.toArray(), [], [])
  const datosC = useLiveQuery(() => datosContables(), [], null)
  const resMes = useMemo(() => (datosC ? estadoResultados(generarAsientos(datosC), datosC.config, hoy().slice(0, 8) + '01', hoy()) : null), [datosC])
  const cots = useLiveQuery(() => db.cotizaciones.orderBy('numero').reverse().toArray(), [], [])
  const movimientos = useLiveQuery(() => db.movimientos.toArray(), [], [])
  const proveedores = useLiveQuery(() => db.proveedores.toArray(), [], [])
  const gastos = useLiveQuery(() => db.gastos.toArray(), [], [])

  const mes = hoy().slice(0, 7)
  const delMes = cots.filter((c) => c.fecha?.startsWith(mes))
  const aprobadasMes = delMes.filter((c) => c.estado === 'aprobada')
  const valorInv = productos.reduce((s, p) => s + Math.max(0, n(p.stock)) * n(p.costoPromedio), 0)
  const bajos = sugerenciasReposicion(productos, movimientos, pedidos, config, proveedores, hoy()).map(s => s.producto)
  const facturasVencidas = facturasPorPagar(movimientos, gastos)
    .filter(f => f.saldo > .004 && f.vencimiento && f.vencimiento < hoy())
  const margenesBajos = alertasMargenReposicion(productos, movimientos, config.cotizacionesReposicion, config.margenReventaPct)
  const agenda = agendaDinero(pedidos, movimientos, gastos)

  const activosPed = pedidos.filter((p) => !['entregado', 'cancelado'].includes(p.estado))
    .sort((a, b) => (a.fechaEntrega || '9999') < (b.fechaEntrega || '9999') ? -1 : 1)
  const porCobrar = pedidos.filter((p) => p.estado !== 'cancelado').reduce((s, p) => s + Math.max(0, saldoPedido(p)), 0)
  const pendientes = []
  if (personas(config).some((p) => !n(p.tarifaHora))) pendientes.push('La tarifa por hora de cada persona')
  if (!config.reparto?.destinos?.every((d) => d.pct != null && d.pct !== '')) pendientes.push('Tu regla de reparto de utilidades')
  if (config.mermaPorDefecto == null) pendientes.push('El % de merma por defecto')
  if ((config.lineas || []).some((l) => l.margenPct == null)) pendientes.push('El margen de cada línea de servicio')
  if (!config.costosFijos?.length) pendientes.push('Tus costos fijos mensuales')
  if (!n(config.costoKwh)) pendientes.push('El costo de la electricidad (kWh)')
  if (!tasa || tasa.fecha !== hoy()) pendientes.push('La tasa de cambio de hoy')
  if (!productos.length) pendientes.push('Tus productos y materiales en Inventario')
  if (!activos) pendientes.push('Tus máquinas en Activos')
  const diasRespaldo = config.ultimoRespaldo ? (Date.now() - new Date(config.ultimoRespaldo)) / 864e5 : null
  const tasaVigente = tasa?.fecha === hoy()
  const acciones = [
    porCobrar > .005 && { titulo: 'Cobros pendientes', detalle: `${usd(porCobrar)} por cobrar · aún no es efectivo disponible`, ruta: '/cuentas-por-cobrar', boton: 'Ver cobros' },
    facturasVencidas.length > 0 && { titulo: 'Facturas vencidas', detalle: `${facturasVencidas.length} · ${usd(facturasVencidas.reduce((s, f) => s + f.saldo, 0))}`, ruta: '/proveedores', boton: 'Revisar facturas' },
    bajos.length > 0 && { titulo: 'Stock bajo', detalle: `${bajos.length} ${bajos.length === 1 ? 'artículo' : 'artículos'} bajo mínimo`, ruta: '/inventario', boton: 'Ver inventario' },
    margenesBajos.length > 0 && { titulo: 'Precios por revisar', detalle: `${margenesBajos.length} ${margenesBajos.length === 1 ? 'precio' : 'precios'} bajo el margen objetivo al costo de reposición`, ruta: '/tesoreria', boton: 'Revisar precios' },
  ].filter(Boolean)

  return (
    <>
      <div className="bienvenida">
        <div>
          <h1>Hola, estás en Atelune</h1>
          <p>Resumen de hoy, {fecha(hoy())}</p>
          <Link className={'tasa-cabecera' + (tasaVigente ? '' : ' falta')} to="/tasas">
            {tasaVigente ? `Tasa de hoy: ${num(tasa.tasa, 2)} Bs/$` : tasa ? `Tasa sin actualizar · última: ${fecha(tasa.fecha)}` : 'Falta cargar la tasa de hoy'} →
          </Link>
        </div>
        <Link className="boton" to="/cotizaciones">Nueva cotización →</Link>
      </div>

      <div className="tarjeta"><h2>Acciones de hoy</h2>
        {acciones.length ? <div className="grid g2 acciones-hoy">{acciones.map(a => <div className="accion-hoy" key={a.titulo}>
          <strong>{a.titulo}</strong><p>{a.detalle}</p><Link className="boton sec mini" to={a.ruta}>{a.boton} →</Link>
        </div>)}</div> : <p className="muted">No hay alertas pendientes. <Link to="/tesoreria">Ver tesorería →</Link></p>}
      </div>
      <div className="tarjeta"><div className="encabezado"><h2>Próximos cobros y pagos</h2><Link to="/tesoreria">Ver tesorería →</Link></div>
        <p className="ayuda">Los cobros aparecen con la fecha acordada en el pedido. Los saldos sin fecha se muestran aparte; los importes pendientes no son efectivo.</p>
        <table><tbody>{agenda.filter(e => e.fecha).slice(0,8).map(e => <tr key={`${e.tipo}-${e.id}`}>
          <td className={e.fecha < hoy() ? 'pendiente' : ''}>{fecha(e.fecha)}</td><td>{e.tipo === 'cobro' ? 'Cobrar' : 'Pagar'}</td>
          <td>{e.descripcion}</td><td className="num">{usd(e.importe)}</td></tr>)}
          {!agenda.some(e => e.fecha) && <tr><td colSpan={4}>Sin vencimientos fechados.</td></tr>}
        </tbody></table>
        {agenda.some(e => !e.fecha) && <p className="pendiente">{agenda.filter(e => !e.fecha).length} saldo(s) sin fecha prevista; revisa los pedidos o facturas.</p>}
      </div>

      <div className="grid g4">
        <div className="tarjeta kpi"><Icono d="M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10" tono="cian" /><div className="etiqueta">Pedidos pendientes</div><div className="valor">{activosPed.length}</div><div className="desglose">{delMes.length} cotizaciones este mes · {aprobadasMes.length} aprobadas</div></div>
        <div className="tarjeta kpi"><Icono d="M3 6h18v12H3zM3 10h18M7 15h4" tono="magenta" /><div className="etiqueta">Por cobrar</div><div className="valor">{usd(porCobrar)}</div><div className="desglose">saldos de pedidos</div></div>
        <div className="tarjeta kpi"><Icono d="M4 7h16v13H4zM4 7l2-4h12l2 4M9 12h6" /><div className="etiqueta">Valor del inventario</div><div className="valor">{usd(valorInv)}</div><div className="desglose">{productos.length} productos</div></div>
      </div>

      {resMes && (
        <div className="tarjeta">
          <div className="encabezado" style={{ marginBottom: 6 }}>
            <h2 style={{ margin: 0 }}>Resultado de este mes</h2>
            <Link to="/contabilidad" className="desglose">ver contabilidad →</Link>
          </div>
          <div className="grid g4">
            <div className="kpi"><div className="etiqueta">Ingresos (entregado)</div><div className="valor">{usd(resMes.totalIngresos)}</div></div>
            <div className="kpi"><div className="etiqueta">Costos</div><div className="valor">{usd(resMes.totalCostos)}</div></div>
            <div className="kpi"><div className="etiqueta">Gastos</div><div className="valor">{usd(resMes.totalGastos)}</div></div>
            <div className="kpi"><div className="etiqueta">{resMes.utilidadNeta >= 0 ? 'Utilidad' : 'Pérdida'}</div><div className="valor" style={{ color: resMes.utilidadNeta >= 0 ? 'var(--ok)' : 'var(--alerta)' }}>{usd(resMes.utilidadNeta)}</div></div>
          </div>
        </div>
      )}

      {pendientes.length > 0 && (
        <div className="avisos">
          <strong>Para que el cotizador calcule bien, falta cargar:</strong>
          <ul>{pendientes.map((p) => <li key={p}>{p}</li>)}</ul>
          <div style={{ marginTop: 8 }} className="acciones">
            <Link className="boton sec" to="/configuracion">Configuración</Link>
            <Link className="boton sec" to="/tasas">Tasa</Link>
            <Link className="boton sec" to="/inventario">Inventario</Link>
            <Link className="boton sec" to="/activos">Activos</Link>
          </div>
        </div>
      )}
      {(diasRespaldo == null || diasRespaldo > 7) && (productos.length > 0 || cots.length > 0) && (
        <Avisos tono="suave" titulo="Respaldo" lista={[diasRespaldo == null ? 'Aún no has descargado ningún respaldo.' : `Tu último respaldo fue hace ${Math.floor(diasRespaldo)} días.`]} />
      )}

      <div className="tarjeta">
        <div className="encabezado"><h2>Próximas entregas</h2><Link to="/agenda" className="desglose">abrir agenda del taller →</Link></div>
        {activosPed.length ? (
          <table><tbody>{activosPed.slice(0, 8).map((p) => (
            <tr key={p.id}>
              <td><Link to={'/pedidos/' + p.id}>{codigoPedido(p.numero)}</Link></td>
              <td>{p.cliente}</td>
              <td><span className={'etiqueta-tipo' + (['en_diseno', 'en_produccion'].includes(p.estado) ? ' proceso' : p.estado === 'listo' ? ' ok' : ' neutro')}>{ESTADOS_PEDIDO[p.estado]}</span></td>
              <td className={p.fechaEntrega && p.fechaEntrega < hoy() ? 'pendiente' : ''}>{p.fechaEntrega ? fecha(p.fechaEntrega) : 'sin fecha'}</td>
              <td className="num">{saldoPedido(p) > 0.005 ? <span className="pendiente">debe {usd(saldoPedido(p))}</span> : ''}</td>
            </tr>
          ))}</tbody></table>
        ) : <p className="muted">No hay pedidos pendientes.</p>}
      </div>

      <div className="grid g2">
        <div className="tarjeta">
          <h2>Stock bajo</h2>
          {bajos.length ? (
            <table><tbody>{bajos.map((p) => (
              <tr key={p.id}><td>{p.nombre}</td><td className="num">{num(p.stock)} {p.unidadUso}</td><td className="num desglose">mín. {num(p.stockMinimo)}</td></tr>
            ))}</tbody></table>
          ) : <p className="muted">Nada por reponer.</p>}
        </div>
        <div className="tarjeta">
          <h2>Últimas cotizaciones</h2>
          {cots.length ? (
            <table><tbody>{cots.slice(0, 6).map((c) => (
              <tr key={c.id}>
                <td><Link to={'/cotizaciones/' + c.id}>{codigo(c.numero)}</Link></td>
                <td>{c.cliente || <span className="muted">sin cliente</span>}</td>
                <td><span className={'etiqueta-tipo' + (c.estado === 'aprobada' ? ' ok' : c.estado === 'rechazada' ? ' bajo' : c.estado === 'enviada' ? ' proceso' : ' neutro')}>{ESTADOS[c.estado]}</span></td>
                <td className="num">{usd(c.calculo?.total)}</td>
              </tr>
            ))}</tbody></table>
          ) : <p className="muted">Aún no hay cotizaciones.</p>}
        </div>
      </div>
    </>
  )
}
