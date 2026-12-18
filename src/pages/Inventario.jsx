import EditorRecortes from '../components/EditorRecortes.jsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, anotarAuditoria, cambiarArchivoProducto, registrarMovimiento, registrarCompra, registrarTrasladoInventario, registrarConteoInventario,
  corregirMovimientoInventario, corregirCantidadMovimiento, resolverReclamoMerma, clasificarDeterioro, TIPOS_PRODUCTO, UNIDADES } from '../db.js'
import { Campo, Modal, Selector, SelectorPago, useConfig } from '../components/ui.jsx'
import { n } from '../lib/calc.js'
import { calcularCompra, centavosFactura, requiereMonedaPago } from '../lib/compras.js'
import { sugerirPrecioDetal } from '../lib/precio-detal.js'
import { equivalenteBs, monedaMetodoPago } from '../lib/pagos.js'
import { TIPOS_TASA } from '../lib/tasas-multiples.js'
import TasaOperacion from '../components/TasaOperacion.jsx'
import { usd, bs, num, fecha, hoy } from '../lib/format.js'
import { reservasProducto, existenciasUbicadas, diagnosticarInventario, UBICACION_BASE, CALIDAD_REVISAR, CALIDAD_REBAJA, stockVentaNormal } from '../lib/control-inventario.js'
import { codigo39 } from '../lib/codigo-barras.js'
import { disponibilidadMaterial } from '../lib/reservas-materiales.js'
import { sugerenciasReposicion } from '../lib/reposicion-inventario.js'
import { opcionesPresentacion, cantidadUso, validarPresentaciones } from '../lib/presentaciones.js'
import { alertasVencimiento } from '../lib/lotes-inventario.js'

const opcionesTipo = Object.entries(TIPOS_PRODUCTO).map(([value, label]) => ({ value, label }))
const opcionesUnidad = UNIDADES.map((u) => ({ value: u, label: u }))
const NOMBRE_MOV = { entrada: 'Entrada (compra)', salida: 'Salida (uso/venta)', merma: 'Merma / daño', ajuste: 'Ajuste por conteo', traslado:'Traslado' }
const monedas = [{ value: 'USD', label: 'USD' }, { value: 'Bs', label: 'Bs' }]
const importe = (valor, moneda) => moneda === 'Bs' ? bs(valor) : usd(valor)

export const bajoStock = (p) => p.stockMinimo != null && n(p.stock) <= n(p.stockMinimo)

export default function Inventario() {
  const productos = useLiveQuery(() => db.productos.orderBy('nombre').toArray(), [], [])
  const config = useConfig()
  const [recortes, setRecortes] = useState(false)
  const [clasificando, setClasificando] = useState(null)
  const [buscar, setBuscar] = useState('')
  const [scan, setScan] = useState('')
  const [tipo, setTipo] = useState('')
  const [soloBajo, setSoloBajo] = useState(false)
  const [mostrarArchivados, setMostrarArchivados] = useState(false)
  const [editando, setEditando] = useState(null)
  const [moviendo, setMoviendo] = useState(null)
  const [kardex, setKardex] = useState(null)
  const [comprando, setComprando] = useState(false)
  const [contando, setContando] = useState(false)
  const [trasladando, setTrasladando] = useState(null)
  const [etiquetas, setEtiquetas] = useState(false)
  const [costos, setCostos] = useState(false)
  const [diagnosticos, setDiagnosticos] = useState(false)
  const [camara, setCamara] = useState(false)
  const movimientos = useLiveQuery(() => db.movimientos.toArray(), [], [])
  const pedidos = useLiveQuery(() => db.pedidos.toArray(), [], [])
  const proveedores = useLiveQuery(() => db.proveedores.toArray(), [], [])
  const sugeridas = useMemo(() => sugerenciasReposicion(productos, movimientos, pedidos, config, proveedores, hoy()),
    [productos, movimientos, pedidos, config, proveedores])
  const idsBajos = new Set(sugeridas.map(s => s.producto.id))
  const lotesPorVencer = useMemo(() => alertasVencimiento(movimientos, productos, hoy()), [movimientos, productos])

  const lineas = config.lineas || []
  const filtrados = productos.filter(
    (p) =>
      (!!p.archivado === mostrarArchivados) &&
      (!buscar || [p.nombre,p.codigo,p.familia,p.variante].filter(Boolean).join(' ').toLowerCase().includes(buscar.toLowerCase())) &&
      (!tipo || p.tipo === tipo) &&
      (!soloBajo || idsBajos.has(p.id)),
  )
  const valorTotal = productos.reduce((s, p) => s + Math.max(0, n(p.stock)) * n(p.costoPromedio), 0)
  const avisos = diagnosticarInventario(productos, movimientos, config.apartadosReventa)

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>Inventario</h1>
          <p>Costo calculado por promedio ponderado. Valor total: <strong>{usd(valorTotal)}</strong></p>
        </div>
        <div className="acciones">
          <button className="sec" onClick={() => setRecortes(true)}>Transformación y recuperación</button>
          <button className="sec" onClick={() => setComprando(true)} disabled={!productos.some(p => !p.archivado)}>Registrar compra</button>
          <button className="sec" onClick={() => setContando(true)} disabled={!productos.some(p => !p.archivado)}>Conteo físico</button>
          <button onClick={() => setEditando({ tipo: 'materia_prima', unidadCompra: 'unidad', unidadUso: 'unidad', factor: 1 })}>+ Nuevo producto</button>
        </div>
      </div>

      <div className="tarjeta">
        <details><summary>Lotes vencidos o por vencer en 30 días ({lotesPorVencer.length})</summary>
          <p className="ayuda">Las salidas se asignan primero al lote con vencimiento más cercano. Verifica físicamente el lote antes de usarlo o venderlo.</p>
          {lotesPorVencer.map(l => <p key={l.id} className={l.vencido ? 'pendiente' : 'desglose'}><strong>{l.producto.nombre}</strong> · lote {l.codigo} · {num(l.restante)} {l.producto.unidadUso} · {l.vencido ? 'Venció' : 'Vence'} {fecha(l.venceEn)}</p>)}
          {!lotesPorVencer.length && <p>No hay lotes con vencimiento próximo registrado.</p>}
        </details>
      </div>

      <div className="tarjeta">
        <div className="encabezado"><div><h2>Compras sugeridas</h2><p className="ayuda">Agrupadas por último proveedor registrado. Se consideran unidades aptas, apartados y materiales comprometidos. La cobertura usa salidas de los últimos 30 días.</p></div>
          <button className="sec" disabled={!productos.some(p => !p.archivado)} onClick={() => setComprando(true)}>Registrar compra</button></div>
        <div className="tabla-scroll"><table><thead><tr><th>Proveedor / artículo</th><th className="num">Libre</th><th className="num">Cobertura</th><th className="num">Sugerido</th><th className="num">Último costo / estimado</th></tr></thead><tbody>
          {sugeridas.map(s => <tr key={s.producto.id}><td><strong>{s.proveedor}</strong><div>{s.producto.nombre}</div><small>{s.umbral == null ? 'Alerta por cobertura de 7 días' : `Punto de reorden: ${num(s.umbral)} ${s.producto.unidadUso}`}</small></td>
            <td className="num">{num(s.libre)} {s.producto.unidadUso}</td><td className="num">{s.cobertura == null ? 'Sin consumo reciente' : `${num(s.cobertura,1)} días`}</td>
            <td className="num"><strong>{num(s.cantidad)} {s.producto.unidadUso}</strong></td><td className="num">{s.costo == null ? 'Sin compra con costo' : <>{usd(s.costo)} / {s.producto.unidadUso}<div className="desglose">≈ {usd(s.costo * s.cantidad)} · {fecha(s.fechaCosto)}</div></>}</td></tr>)}
          {!sugeridas.length && <tr><td colSpan={5} className="vacio vacio-inventario">Sin compras urgentes según los mínimos y el consumo registrados.</td></tr>}
        </tbody></table></div>
      </div>

      <div className="tarjeta">
        <div className="fila">
          <Campo label="Buscar" valor={buscar} onCambio={setBuscar} placeholder="Nombre o código" />
          <Campo label="Escanear código" valor={scan} onCambio={setScan} onKeyDown={e => { if (e.key !== 'Enter') return
            const encontrado = productos.find(p => String(p.codigo || '').toLowerCase() === scan.trim().toLowerCase())
            if (encontrado) { setKardex(encontrado); setScan('') }
            else setBuscar(scan)
          }} placeholder="Lector o código · Enter" />
          <div className="campo auto"><label>&nbsp;</label><button className="sec mini" onClick={() => setCamara(true)}>Usar cámara</button></div>
          <Selector label="Tipo" valor={tipo} onCambio={setTipo} opciones={opcionesTipo} vacio="Todos" />
          <div className="campo auto">
            <label>&nbsp;</label>
            <button className={soloBajo ? '' : 'sec'} onClick={() => setSoloBajo(!soloBajo)}>Solo stock bajo</button>
          </div>
          <div className="campo auto"><label>&nbsp;</label><button className={mostrarArchivados ? '' : 'sec'} onClick={() => setMostrarArchivados(!mostrarArchivados)}>{mostrarArchivados ? 'Ver activos' : `Archivados (${productos.filter(p => p.archivado).length})`}</button></div>
        </div>
        <div className="acciones">
          <button className="sec mini" onClick={() => setCostos(!costos)}>Historial de costos</button>
          <button className="sec mini" onClick={() => setEtiquetas(true)}>Etiquetas</button>
          <button className="sec mini" onClick={() => setDiagnosticos(!diagnosticos)}>Revisar datos ({avisos.length})</button>
        </div>
        <div className="tabla-scroll">
          <table>
            <thead>
              <tr><th>Producto</th><th>Tipo</th><th className="num">Stock / libre</th><th className="num">Costo / unidad de uso</th><th className="num">Valor</th><th></th></tr>
            </thead>
            <tbody>
              {filtrados.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.nombre}</strong>
                    {p.codigo && <span className="muted"> · {p.codigo}</span>}
                    {(p.familia || p.variante) && <div className="desglose">{[p.familia,p.variante].filter(Boolean).join(' · ')}</div>}
                    <div className="desglose">{lineas.find((l) => l.id === Number(p.lineaId))?.nombre}</div>
                  </td>
                  <td><span className="etiqueta-tipo">{TIPOS_PRODUCTO[p.tipo]}</span></td>
                  <td className="num">
                    {num(p.stock)} {p.unidadUso}{' '}
                    {idsBajos.has(p.id) && <span className="etiqueta-tipo bajo">reponer</span>}
                    {stockVentaNormal(p) < Number(p.stock) && <div className="pendiente">{num(stockVentaNormal(p))} aptas para venta normal · {num(Number(p.stock)-stockVentaNormal(p))} separadas por deterioro</div>}
                    {(() => { const reservado = reservasProducto(config.apartadosReventa, p.id, null, n(p.factor) || 1)
                      return reservado > 0 && <div className="desglose">{num(reservado)} apartadas · {num(n(p.stock) - reservado)} libres</div> })()}
                    <div className="desglose">{Object.entries(existenciasUbicadas(p)).filter(([,q]) => q > 0).map(([l,q]) => `${l}: ${num(q)}`).join(' · ')}</div>
                    {!p.archivado && (() => { const d = disponibilidadMaterial(p, pedidos, config); return <div className={d.libre < 1 && d.comprometido > 0 ? 'pendiente' : 'desglose'}>Libre: {num(d.libre)} · pedidos: {num(d.comprometido)} · apartados: {num(d.apartado)}</div> })()}
                  </td>
                  <td className="num">{n(p.costoPromedio) ? usd(p.costoPromedio) : <span className="pendiente">sin costo</span>}</td>
                  <td className="num">{usd(Math.max(0, n(p.stock)) * n(p.costoPromedio))}</td>
                  <td className="num">
                    <div className="acciones" style={{ justifyContent: 'flex-end' }}>
                      {!p.archivado && <button className="mini" onClick={() => setMoviendo({ producto: p, tipo: 'entrada' })}>Movimiento</button>}
                      <button className="mini sec" onClick={() => setKardex(p)}>Kardex</button>
                      {!p.archivado && <button className="mini sec" onClick={() => setTrasladando(p)}>Trasladar</button>}
                      {!p.archivado && <button className="mini sec" onClick={() => setClasificando(p)}>Clasificar daño</button>}
                      <button className="mini sec" onClick={() => setEditando(p)}>Editar</button>
                    </div>
                  </td>
                </tr>
              ))}
              {!filtrados.length && (
                <tr><td colSpan={6} className="vacio vacio-inventario">{productos.length ? mostrarArchivados ? 'No hay artículos archivados que coincidan.' : 'Ningún producto coincide con el filtro.' : 'Aún no hay productos. Crea el primero con «+ Nuevo producto» para registrar una compra.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {diagnosticos && <div className="tarjeta"><h2>Revisión de datos</h2>
        {avisos.length ? <ul>{avisos.map((a,i) => <li key={i}>{productos.find(p => p.id === a.productoId)?.nombre}: {a.texto}</li>)}</ul>
          : <p>No se encontraron inconsistencias en códigos, stock, costo, ubicaciones o saldo final del Kardex.</p>}</div>}
      {(config.conteosInventario || []).length > 0 && <details className="tarjeta"><summary>Conteos anteriores ({config.conteosInventario.length})</summary>
        {[...config.conteosInventario].reverse().map(c => <p key={c.id}>{fecha(c.fecha)} · {c.motivo} · {c.lineas.length} artículos · {c.lineas.filter(l => l.contado !== l.esperado).length} diferencias</p>)}</details>}
      {costos && <HistorialCostos productos={productos} movimientos={movimientos} />}

      {recortes && <EditorRecortes productos={productos} onCerrar={() => setRecortes(false)} />}
      {clasificando && <CalidadForm producto={clasificando} onCerrar={() => setClasificando(null)} />}
      {editando && <ProductoForm inicial={editando} lineas={lineas} onCerrar={() => setEditando(null)} />}
      {moviendo && <MovimientoForm {...moviendo} onCerrar={() => setMoviendo(null)} />}
      {comprando && <CompraForm productos={productos.filter(p => !p.archivado)} config={config} onCerrar={() => setComprando(false)} />}
      {kardex && <Kardex producto={kardex} onCerrar={() => setKardex(null)} />}
      {contando && <ConteoForm productos={productos.filter(p => !p.archivado)} onCerrar={() => setContando(false)} />}
      {trasladando && <TrasladoForm producto={trasladando} onCerrar={() => setTrasladando(null)} />}
      {etiquetas && <Etiquetas productos={filtrados} onCerrar={() => setEtiquetas(false)} />}
      {camara && <EscanerCamara onCodigo={codigo => { setCamara(false); const p = productos.find(x => String(x.codigo || '').toLowerCase() === codigo.toLowerCase())
        if (p) setKardex(p); else setBuscar(codigo) }} onCerrar={() => setCamara(false)} />}
    </>
  )
}

function ProductoForm({ inicial, lineas, onCerrar }) {
  const [p, setP] = useState(inicial)
  const [stockInicial, setStockInicial] = useState(null)
  const [costoInicial, setCostoInicial] = useState(null)
  const set = (k, v) => setP((x) => ({ ...x, [k]: v }))
  const nuevo = !inicial.id

  async function guardar() {
    if (!p.nombre?.trim()) return alert('Escribe el nombre del producto.')
    if (!(n(p.factor) > 0)) return alert('El factor de conversión debe ser mayor que 0.')
    try { validarPresentaciones(p.presentacionesCompra) } catch (error) { return alert(error.message) }
    if (p.puntoReorden !== '' && p.puntoReorden != null && (!Number.isFinite(Number(p.puntoReorden)) || Number(p.puntoReorden) < 0)) return alert('El punto de reorden debe ser cero o positivo.')
    if (p.diasObjetivo !== '' && p.diasObjetivo != null && (!Number.isFinite(Number(p.diasObjetivo)) || Number(p.diasObjetivo) <= 0)) return alert('Los días de stock objetivo deben ser mayores que cero.')
    if (p.codigo?.trim()) {
      const otros = await db.productos.toArray()
      if (otros.some(x => x.id !== p.id && String(x.codigo || '').trim().toLowerCase() === p.codigo.trim().toLowerCase()))
        return alert('Este código ya pertenece a otro producto.')
    }
    const datos = { ...p, nombre: p.nombre.trim(), factor: n(p.factor), lineaId: p.lineaId ? Number(p.lineaId) : null }
    if (nuevo) {
      const id = await db.productos.add({ ...datos, stock: 0, costoPromedio: 0 })
      if (n(stockInicial) > 0) {
        await registrarMovimiento({
          productoId: id, tipo: 'entrada', cantidad: n(stockInicial),
          costoUnitario: n(costoInicial) / n(stockInicial), referencia: 'Inventario inicial',
        })
      }
    } else {
      const resto = { ...datos }
      delete resto.stock
      delete resto.costoPromedio
      delete resto.existenciasPorUbicacion
      await db.transaction('rw', db.productos, db.auditoria, async () => {
        const anterior = await db.productos.get(p.id)
        await db.productos.update(p.id, resto)
        if (Number(anterior.precioVenta) !== Number(resto.precioVenta))
          await anotarAuditoria({tipo:'precio_venta',referencia:p.id,anterior:anterior.precioVenta,nuevo:resto.precioVenta})
      })
    }
    onCerrar()
  }

  async function archivar() {
    const accion = p.archivado ? 'reactivar' : 'archivar'
    if (!confirm(`¿${accion === 'archivar' ? 'Archivar' : 'Reactivar'} «${p.nombre}»? El historial y el stock se conservarán.`)) return
    try { await cambiarArchivoProducto(p.id, !p.archivado); onCerrar() }
    catch (error) { alert(error.message) }
  }

  return (
    <Modal titulo={nuevo ? 'Nuevo producto' : 'Editar producto'} onCerrar={onCerrar}>
      <div className="fila">
        <Campo label="Nombre" valor={p.nombre} onCambio={(v) => set('nombre', v)} autoFocus placeholder="Ej.: Taza blanca 11 oz para sublimar" />
        <Campo className="angosto" label="Código" valor={p.codigo} onCambio={(v) => set('codigo', v)} />
      </div>
      <div className="fila">
        <Campo label="Familia (opcional)" valor={p.familia || ''} onCambio={v => set('familia', v)} placeholder="Ej.: Cartulina opalina" />
        <Campo label="Variante (opcional)" valor={p.variante || ''} onCambio={v => set('variante', v)} placeholder="Ej.: Azul · carta · 200 g" />
      </div>
      <div className="fila">
        <Selector label="Tipo" valor={p.tipo} onCambio={(v) => set('tipo', v)} opciones={opcionesTipo} />
        <Selector label="Línea de servicio" valor={p.lineaId} onCambio={(v) => set('lineaId', v)} vacio="General"
          opciones={lineas.map((l) => ({ value: l.id, label: l.nombre }))} />
      </div>
      <div className="fila">
        <Selector label="Clasificación de IVA para venta al detal" valor={p.ivaTipo || 'pendiente'} onCambio={v => set('ivaTipo', v)}
          opciones={[{value:'pendiente',label:'Pendiente de clasificar'}, {value:'gravado',label:'Gravado (indicar %)'},
            {value:'exento',label:'Exento'}, {value:'exonerado',label:'Exonerado'}, {value:'no_sujeto',label:'No sujeto'}]} />
        {p.ivaTipo === 'gravado' && <Campo label="Alícuota (%)" tipo="number" valor={p.ivaPct} onCambio={v => set('ivaPct', v)} />}
      </div>
      <div className="fila">
        <Selector label="Unidad en que compras" valor={p.unidadCompra} onCambio={(v) => set('unidadCompra', v)} opciones={opcionesUnidad} />
        <Selector label="Unidad en que usas/vendes" valor={p.unidadUso} onCambio={(v) => set('unidadUso', v)} opciones={opcionesUnidad} />
        <Campo label={`${p.unidadUso || 'unidades'} por cada ${p.unidadCompra || 'unidad'}`} tipo="number" valor={p.factor} onCambio={(v) => set('factor', v)} />
      </div>
      <div className="ayuda" style={{ marginTop: -6, marginBottom: 12 }}>
        Ej.: compras vinil por <em>rollo</em> y usas por <em>cm²</em> → escribe cuántos cm² trae el rollo. El stock y el costo se llevan en la unidad de uso.
      </div>
      <div className="subtabla"><h4>Otras presentaciones de compra</h4><p className="ayuda">Ej.: caja de 10 resmas = 5.000 hojas. Indica el total de unidades de uso por presentación.</p>
        {(p.presentacionesCompra || []).map((x, i) => <div className="fila" key={i}>
          <Campo label="Presentación" valor={x.nombre} onCambio={v => set('presentacionesCompra', (p.presentacionesCompra || []).map((o, j) => j === i ? {...o,nombre:v} : o))} />
          <Campo label={`Cantidad de ${p.unidadUso || 'unidades'}`} tipo="number" valor={x.factor} onCambio={v => set('presentacionesCompra', (p.presentacionesCompra || []).map((o, j) => j === i ? {...o,factor:v} : o))} />
          <button className="sec mini" onClick={() => set('presentacionesCompra', p.presentacionesCompra.filter((_, j) => j !== i))}>Quitar</button>
        </div>)}
        <button className="sec mini" onClick={() => set('presentacionesCompra', [...(p.presentacionesCompra || []), {nombre:'',factor:null}])}>+ Presentación</button>
      </div>
      <div className="fila">
        <Campo label={`Stock mínimo (${p.unidadUso})`} tipo="number" valor={p.stockMinimo} onCambio={(v) => set('stockMinimo', v)} />
        <Campo label={`Punto de reorden (${p.unidadUso})`} tipo="number" valor={p.puntoReorden} onCambio={v => set('puntoReorden', v)} ayuda="Al llegar a esta cantidad libre, aparecerá en compras sugeridas." />
        <Campo label="Días de stock objetivo" tipo="number" valor={p.diasObjetivo ?? 14} onCambio={v => set('diasObjetivo', v)} ayuda="Para calcular cuánto conviene comprar; por defecto 14 días." />
        {p.tipo === 'reventa' && <Campo label="Precio de venta ($)" tipo="number" valor={p.precioVenta} onCambio={(v) => set('precioVenta', v)} />}
      </div>
      {nuevo && (
        <div className="subtabla">
          <h4>Inventario inicial (opcional)</h4>
          <div className="fila">
            <Campo label={`Cantidad que tienes hoy (${p.unidadUso})`} tipo="number" valor={stockInicial} onCambio={setStockInicial} />
            <Campo label="Lo que te costó en total ($)" tipo="number" valor={costoInicial} onCambio={setCostoInicial} />
          </div>
        </div>
      )}
      <Campo label="Notas" tipo="textarea" valor={p.notas} onCambio={(v) => set('notas', v)} placeholder="Proveedor habitual, medidas, color…" />
      <div className="modal-pie">
        {!nuevo && <button className={p.archivado ? 'sec' : 'peligro'} onClick={archivar} style={{ marginRight: 'auto' }}>{p.archivado ? 'Reactivar' : 'Archivar'}</button>}
        <button className="sec" onClick={onCerrar}>Cancelar</button>
        <button onClick={guardar}>Guardar</button>
      </div>
    </Modal>
  )
}

function MovimientoForm({ producto: p, tipo: tipoInicial, onCerrar }) {
  const compras = useLiveQuery(() => db.movimientos.where('productoId').equals(p.id).toArray(), [p.id], [])
  const [tipo, setTipo] = useState(tipoInicial)
  const [unidad, setUnidad] = useState('compra')
  const [loteCodigo, setLoteCodigo] = useState('')
  const [venceEn, setVenceEn] = useState('')
  const [cantidad, setCantidad] = useState(null)
  const [costoTotal, setCostoTotal] = useState(null)
  const [f, setF] = useState(hoy())
  const [referencia, setReferencia] = useState('')
  const [nota, setNota] = useState('')
  const [loteCompraId, setLoteCompraId] = useState('')
  const [causaMerma, setCausaMerma] = useState('')
  const [reclamoEstado, setReclamoEstado] = useState('sin_reclamo')
  const [ubicacion, setUbicacion] = useState('')
  const [proveedorId, setProveedorId] = useState('')
  const [pagadoCon, setPagadoCon] = useState('')
  const [tasaMov, setTasaMov] = useState({ tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
  const config = useConfig()
  const proveedores = useLiveQuery(() => db.proveedores.orderBy('nombre').toArray(), [], [])
  const cantUso = tipo === 'entrada' ? (() => { try { return cantidadUso(p, cantidad, unidad) } catch { return 0 } })() : n(cantidad)

  async function guardar() {
    if (tipo !== 'ajuste' && !(cantUso > 0)) return alert('Escribe una cantidad mayor que 0.')
    if (tipo === 'ajuste' && (cantidad == null || cantidad < 0)) return alert('Escribe el stock contado.')
    if (tipo === 'entrada' && costoTotal == null) return alert('Escribe cuánto pagaste en total.')
    try {
      await registrarMovimiento({
        productoId: p.id, tipo, cantidad: cantUso,
        costoUnitario: tipo === 'entrada' ? n(costoTotal) / cantUso : undefined,
        fecha: f, referencia, nota,
        loteCompraId: tipo === 'merma' ? loteCompraId : null,
        causaMerma: tipo === 'merma' ? causaMerma : '', reclamoEstado: tipo === 'merma' ? reclamoEstado : null,
        ubicacionOrigen: tipo === 'salida' || tipo === 'merma' ? ubicacion || null : null,
        ubicacionDestino: tipo === 'entrada' ? ubicacion || null : null,
        proveedorId: tipo === 'entrada' && proveedorId ? Number(proveedorId) : null,
        pagadoCon: tipo === 'entrada' ? pagadoCon || null : null,
        tasa: tipo === 'entrada' ? tasaMov.tasa : null,
        tasaDetalle: tipo === 'entrada' ? tasaMov.tasaDetalle : null,
        loteCodigo:tipo === 'entrada' ? loteCodigo.trim() : '', venceEn:tipo === 'entrada' ? venceEn || null : null,
        presentacion:tipo === 'entrada' ? opcionesPresentacion(p).find(x => x.value === unidad)?.label : null,
      })
      onCerrar()
    } catch (error) {
      alert(error.message)
    }
  }

  return (
    <Modal titulo={`Movimiento · ${p.nombre}`} onCerrar={onCerrar}>
      <p className="muted">Stock actual: {num(p.stock)} {p.unidadUso} · Apartadas: {num(reservasProducto(config.apartadosReventa,p.id,null,n(p.factor)||1))} · Costo promedio: {usd(p.costoPromedio)} por {p.unidadUso}</p>
      <div className="fila">
        <Selector label="Tipo" valor={tipo} onCambio={setTipo} opciones={Object.entries(NOMBRE_MOV).map(([value, label]) => ({ value, label }))} />
        <Campo label="Fecha" tipo="date" valor={f} onCambio={setF} />
      </div>
      <div className="fila">
        <Campo label={tipo === 'ajuste' ? `Stock contado (${p.unidadUso})` : 'Cantidad'} tipo="number" valor={cantidad} onCambio={setCantidad} autoFocus />
        {tipo === 'entrada' && <Selector label="Presentación" valor={unidad} onCambio={setUnidad} opciones={opcionesPresentacion(p)} />}
        {tipo === 'entrada' && <Campo label="Costo total pagado ($)" tipo="number" valor={costoTotal} onCambio={setCostoTotal} />}
      </div>
      {tipo === 'entrada' && cantUso > 0 && costoTotal != null && (
        <p className="ayuda">= {num(cantUso)} {p.unidadUso} a {usd(n(costoTotal) / cantUso)} c/u</p>
      )}
      {tipo === 'entrada' && <div className="fila"><Campo label="Código de lote (opcional)" valor={loteCodigo} onCambio={setLoteCodigo} />
        <Campo label="Vence el (opcional)" tipo="date" valor={venceEn} onCambio={setVenceEn} /></div>}
      {tipo === 'merma' && <>
        <Selector label="Compra de origen (si se conoce)" valor={loteCompraId} vacio="No identificada" onCambio={setLoteCompraId}
          opciones={compras.filter(m => m.tipo === 'entrada' && !m.pedidoId).map(m => ({ value:m.id, label:`${m.fecha} · ${m.referencia || 'sin referencia'} · ${num(m.cantidad)} ${p.unidadUso}` }))} />
        <Campo label="Causa de la merma" valor={causaMerma} onCambio={setCausaMerma} placeholder="Dañado en entrega, impresión fallida…" />
        <Selector label="Reclamo al proveedor" valor={reclamoEstado} onCambio={setReclamoEstado} opciones={[
          { value:'sin_reclamo', label:'Sin reclamo' }, { value:'pendiente', label:'Pendiente' },
          { value:'aceptado', label:'Aceptado' }, { value:'rechazado', label:'Rechazado' }]} />
      </>}
      {tipo !== 'ajuste' && <Selector label={tipo === 'entrada' ? 'Ubicación de entrada' : 'Ubicación de salida'} valor={ubicacion}
        vacio={tipo === 'entrada' ? 'Sin asignar' : 'Automática entre ubicaciones'} onCambio={setUbicacion}
        opciones={Object.keys(existenciasUbicadas(p)).map(l => ({ value:l, label:l }))} />}
      {tipo === 'entrada' && (
        <Selector label="Proveedor" valor={proveedorId} onCambio={setProveedorId} vacio={proveedores.length ? 'Sin proveedor' : 'Aún no hay proveedores registrados'}
          opciones={proveedores.map((x) => ({ value: x.id, label: x.nombre }))} />
      )}
      {tipo === 'entrada' && <SelectorPago valor={pagadoCon} onCambio={setPagadoCon} metodos={config.metodosPago || []} />}
      {tipo === 'entrada' && <TasaOperacion valor={tasaMov} fecha={f} montoUsd={costoTotal}
        opcional={monedaMetodoPago(pagadoCon) !== 'Bs'}
        onCambio={cambios => setTasaMov(actual => ({ ...actual, ...cambios }))} />}
      <Campo label="Referencia" valor={referencia} onCambio={setReferencia} placeholder="N.º de factura, nota de entrega…" />
      <Campo label="Nota" valor={nota} onCambio={setNota} />
      <div className="modal-pie">
        <button className="sec" onClick={onCerrar}>Cancelar</button>
        <button onClick={guardar}>Registrar</button>
      </div>
    </Modal>
  )
}

function CalidadForm({ producto:p, onCerrar }) {
  const [origen, setOrigen] = useState(UBICACION_BASE)
  const [destino, setDestino] = useState(CALIDAD_REVISAR)
  const [cantidad, setCantidad] = useState('')
  const [valorRecuperable, setValorRecuperable] = useState('')
  const [motivo, setMotivo] = useState('')
  const [fechaCalidad, setFechaCalidad] = useState(hoy())
  const [guardando, setGuardando] = useState(false)
  const ubicaciones = existenciasUbicadas(p)
  const totalCosto = Number(cantidad || 0) * Number(p.costoPromedio || 0)
  return <Modal titulo={`Clasificar deterioro · ${p.nombre}`} onCerrar={onCerrar}>
    <p>Stock total: {num(p.stock)} {p.unidadUso}. Apto para venta normal: {num(stockVentaNormal(p))}. Clasificar solo mueve unidades entre ubicaciones; no crea ni elimina stock.</p>
    <p className="ayuda">«Por revisar» y «Recuperable con descuento» quedan fuera de ventas automáticas. Cuando confirmes el estado y el precio, trasládalas a la ubicación normal; si no sirven, registra merma.</p>
    <div className="fila"><Selector label="Desde" valor={origen} onCambio={setOrigen} opciones={Object.entries(ubicaciones).filter(([,q]) => Number(q)>0).map(([l]) => ({value:l,label:l}))} />
      <Selector label="Clasificación" valor={destino} onCambio={setDestino} opciones={[{value:CALIDAD_REVISAR,label:CALIDAD_REVISAR},{value:CALIDAD_REBAJA,label:CALIDAD_REBAJA}]} /></div>
    <div className="fila"><Campo label={`Cantidad (${p.unidadUso})`} tipo="number" valor={cantidad} onCambio={setCantidad} />
      <Campo label="Valor recuperable estimado por unidad ($, opcional)" tipo="number" valor={valorRecuperable} onCambio={setValorRecuperable} />
      <Campo label="Fecha" tipo="date" valor={fechaCalidad} onCambio={setFechaCalidad} /></div>
    {Number(cantidad)>0 && valorRecuperable!=='' && <p>Costo registrado: {usd(totalCosto)} · Valor recuperable estimado: {usd(Number(cantidad)*Number(valorRecuperable))}. Diferencia potencial: {usd(Math.max(0,totalCosto-Number(cantidad)*Number(valorRecuperable)))}. Esta estimación no crea un asiento.</p>}
    <Campo label="Motivo y defecto" valor={motivo} onCambio={setMotivo} placeholder="Borde manchado, tinta fallida…" />
    <div className="modal-pie"><button className="sec" onClick={onCerrar}>Cancelar</button>
      <button disabled={guardando} onClick={async () => { setGuardando(true); try {
        await clasificarDeterioro({productoId:p.id, origen, destino, cantidad, valorRecuperable, fecha:fechaCalidad, motivo}); onCerrar()
      } catch(e) { alert(e.message); setGuardando(false) } }}>Guardar clasificación</button></div>
  </Modal>
}

function Kardex({ producto: p, onCerrar }) {
  const movs = useLiveQuery(() => db.movimientos.where('productoId').equals(p.id).reverse().sortBy('fecha'), [p.id], [])
  const config = useConfig()
  const [reclamo, setReclamo] = useState(null)
  const [corrigiendo, setCorrigiendo] = useState(null)
  const [motivo, setMotivo] = useState('')
  const [cantidadCorrecta, setCantidadCorrecta] = useState(null)
  const [referenciaNueva, setReferenciaNueva] = useState('')
  const [notaNueva, setNotaNueva] = useState('')
  async function corregir(soloDatos) {
    try {
      if (soloDatos) await corregirMovimientoInventario({ movimientoId:corrigiendo.id, referencia:referenciaNueva, nota:notaNueva, motivo })
      else await corregirCantidadMovimiento({ movimientoId:corrigiendo.id, cantidadCorrecta, motivo, fecha:hoy() })
      setCorrigiendo(null); setMotivo('')
    } catch (error) { alert(error.message) }
  }
  return (
    <Modal titulo={`Kardex · ${p.nombre}`} onCerrar={onCerrar} ancho>
      <div className="tabla-scroll">
        <table>
          <thead>
            <tr><th>Fecha</th><th>Tipo</th><th className="num">Cantidad</th><th className="num">Costo unit.</th><th className="num">Stock</th><th className="num">Costo prom.</th><th>Referencia</th></tr>
          </thead>
          <tbody>
            {movs.map((m) => (
              <tr key={m.id}>
                <td>{fecha(m.fecha)}</td>
                <td>{NOMBRE_MOV[m.tipo]}</td>
                <td className="num">{m.tipo === 'entrada' ? '+' : m.tipo === 'ajuste' ? '=' : m.tipo === 'traslado' ? '↔ ' : '−'}{num(m.cantidad)}</td>
                <td className="num">{usd(m.costoUnitario)}</td>
                <td className="num">{num(m.stockResultante)}</td>
                <td className="num">{usd(m.costoPromedioResultante)}</td>
                <td>{m.referencia}{m.nota && <div className="desglose">{m.nota}</div>}
                  {m.compra && <div className="desglose">
                    Factura: {importe(m.compra.totalFactura, m.compra.monedaFactura)}
                    {m.compra.delivery > 0 && ' · Incluye ' + importe(m.compra.delivery, m.compra.monedaFactura) + ' de delivery'}
                    {m.compra.monedaPago && <div>Pago: {importe(m.compra.importePago, m.compra.monedaPago)} · {m.pagadoCon}</div>}
                  </div>}
                  {(m.loteCodigo || m.venceEn) && <div className="desglose">Lote: {m.loteCodigo || `entrada #${m.id}`}{m.venceEn && ` · vence ${fecha(m.venceEn)}`}{m.presentacion && ` · presentación ${m.presentacion}`}</div>}
                  {!!m.lotesConsumidos?.length && <div className="desglose">Lotes asignados: {m.lotesConsumidos.map(x => `#${x.id} (${num(x.cantidad)})`).join(', ')}</div>}
                  {m.tipo === 'entrada' && m.tasa > 0 && <div className="desglose">
                    {bs(m.montoBs ?? equivalenteBs(m.cantidad * m.costoUnitario, m.tasa))} · {num(m.tasa, 4)} Bs/USD
                    {m.compra && m.tasaDetalle && (
                      <> · {m.tasaDetalle.fuenteExterna || m.tasaDetalle.fuente || TIPOS_TASA[m.tasaDetalle.tipo]?.nombre || 'Captura manual'}
                        {m.tasaDetalle.fecha && ' · ref. ' + fecha(m.tasaDetalle.fecha)}</>
                    )}
                  </div>}
                  {m.tipo === 'traslado' && <div className="desglose">{m.ubicacionOrigen} → {m.ubicacionDestino}</div>}
                  {m.tipo === 'merma' && <div className="desglose">{m.loteCompraId ? `Compra #${m.loteCompraId} · costo original ${usd(m.costoLoteUnitario)}/unidad · ` : 'Compra no identificada · '}
                    {m.causaMerma || 'Causa no indicada'} · reclamo: {m.reclamoEstado || 'sin reclamo'} · pérdida contable {usd(Number(m.cantidad) * Number(m.costoUnitario))}</div>}
                  {m.reclamoResolucion && <div className="desglose">Resuelto {m.reclamoResolucion.fecha}: {m.reclamoResolucion.resultado} · {m.reclamoResolucion.cantidad ? `${num(m.reclamoResolucion.cantidad)} ${p.unidadUso}` : usd(m.reclamoResolucion.monto)}</div>}
                  {m.tipo === 'merma' && ['pendiente','aceptado'].includes(m.reclamoEstado) && !m.reclamoResolucion &&
                    <button className="sec mini" onClick={() => setReclamo({ movimientoId:m.id, resultado:'reposicion', cantidad:m.cantidad, monto:'', metodo:'', montoBs:'', fecha:hoy(), referencia:'' })}>Resolver reclamo</button>}
                  {m.correccionDe && <div className="desglose">Corrige movimiento #{m.correccionDe}</div>}
                  {m.correccionCantidad && <div className="desglose">Cantidad rectificada a {num(m.correccionCantidad.nueva)} el {m.correccionCantidad.fecha}: {m.correccionCantidad.motivo}</div>}
                  {(m.correcciones || []).map((c,i) => <div className="desglose" key={i}>Corrección {fecha(c.registradoEn)}: {c.motivo} · antes: {c.anterior.referencia} / {c.anterior.nota}</div>)}
                  <button className="sec mini" onClick={() => { setCorrigiendo(m); setCantidadCorrecta(m.cantidad); setReferenciaNueva(m.referencia); setNotaNueva(m.nota) }}>Corregir</button>
                </td>
              </tr>
            ))}
            {!movs.length && <tr><td colSpan={7} className="vacio">Sin movimientos.</td></tr>}
          </tbody>
        </table>
      </div>
      {reclamo && <div className="subtabla"><h3>Resolver reclamo #{reclamo.movimientoId}</h3>
        <Selector label="Resultado recibido" valor={reclamo.resultado} onCambio={resultado => setReclamo(x => ({ ...x, resultado }))}
          opciones={[{value:'reposicion',label:'Proveedor entregó unidades'},{value:'reintegro',label:'Proveedor devolvió dinero'},{value:'descuento',label:'Nota de crédito sobre la factura'}]} />
        {reclamo.resultado === 'reposicion' ? <Campo label={`Unidades recibidas (${p.unidadUso})`} tipo="number" valor={reclamo.cantidad} onCambio={cantidad => setReclamo(x => ({ ...x, cantidad }))} /> :
          <Campo label="Monto reconocido (USD)" tipo="number" valor={reclamo.monto} onCambio={monto => setReclamo(x => ({ ...x, monto }))} />}
        {reclamo.resultado === 'reintegro' && <><Selector label="Método donde recibiste el dinero" valor={reclamo.metodo} vacio="Elegir" onCambio={metodo => setReclamo(x => ({ ...x, metodo }))}
          opciones={(config.metodosPago || []).map(m => ({value:m.nombre,label:m.nombre}))} />
          {monedaMetodoPago(reclamo.metodo) === 'Bs' && <Campo label="Bolívares realmente recibidos" tipo="number" valor={reclamo.montoBs} onCambio={montoBs => setReclamo(x => ({ ...x, montoBs }))} />}</>}
        <div className="fila"><Campo label="Fecha" tipo="date" valor={reclamo.fecha} onCambio={fecha => setReclamo(x => ({ ...x, fecha }))} />
          <Campo label="Referencia del proveedor" valor={reclamo.referencia} onCambio={referencia => setReclamo(x => ({ ...x, referencia }))} /></div>
        <button onClick={async () => { try { await resolverReclamoMerma(reclamo); setReclamo(null) } catch(e) { alert(e.message) } }}>Registrar resultado</button>
        <button className="sec" onClick={() => setReclamo(null)}>Cancelar</button>
      </div>}
      {corrigiendo && <div className="subtabla"><h3>Corregir movimiento #{corrigiendo.id}</h3>
        <p className="ayuda">Referencia y nota conservan el valor anterior en el historial. La cantidad genera un ajuste compensatorio hoy; no modifica el monto de la factura ni el cobro de un pedido.</p>
        <div className="fila"><Campo label="Referencia correcta" valor={referenciaNueva} onCambio={setReferenciaNueva} />
          <Campo label="Nota correcta" valor={notaNueva} onCambio={setNotaNueva} />
          <Campo label="Motivo obligatorio" valor={motivo} onCambio={setMotivo} /></div>
        <div className="fila"><button className="sec" onClick={() => corregir(true)}>Guardar referencia y nota</button>
          {['entrada','salida','merma'].includes(corrigiendo.tipo) && !corrigiendo.pedidoId && !corrigiendo.correccionCantidad && <>
            <Campo label="Cantidad que debió registrarse" tipo="number" valor={cantidadCorrecta} onCambio={setCantidadCorrecta} />
            <button className="sec" onClick={() => corregir(false)}>Ajustar diferencia de stock</button></>}
          <button className="sec" onClick={() => setCorrigiendo(null)}>Cerrar</button></div>
      </div>}
      <div className="modal-pie"><button onClick={onCerrar}>Cerrar</button></div>
    </Modal>
  )
}

// Compra de varios materiales con delivery repartido entre ellos.
function CompraForm({ productos, config, onCerrar }) {
  const proveedores = useLiveQuery(() => db.proveedores.orderBy('nombre').toArray(), [], [])
  const [c, setC] = useState({ fecha: hoy(), proveedorId: '', pagadoCon: '', referencia: '', delivery: null,
    reparto: 'costo', monedaFactura: 'USD', monedaPago: '', tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null,
    documentoExterno:{tipo:'',fecha:'',numeroControl:'',base:'',iva:''} })
  const [lineas, setLineas] = useState([{ productoId: '', cantidad: null, unidad: 'compra', costo: null }])
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const set = (k, v) => {
    setError('')
    setC(x => k === 'pagadoCon' ? { ...x, pagadoCon: v, monedaPago: '' } : { ...x, [k]: v })
  }
  const setLinea = (i, k, v) => {
    setError('')
    setLineas(ls => ls.map((l, j) => j === i ? { ...l, [k]: v } : l))
  }
  const prod = (l) => productos.find((p) => p.id === Number(l.productoId))
  const cantUso = (l) => { try { return cantidadUso(prod(l), l.cantidad, l.unidad) } catch { return 0 } }
  const margenProducto = (p) => config.margenReventaPct ?? config.lineas?.find(x => x.id === Number(p?.lineaId))?.margenPct
  const monedaPagoFija = monedaMetodoPago(c.pagadoCon)
  const requiereTasa = c.monedaFactura === 'Bs' || (monedaPagoFija || c.monedaPago) === 'Bs'
  let calculo, errorCalculo
  try {
    calculo = calcularCompra({ ...c, importes: lineas.map(l => l.costo) })
  } catch (e) {
    errorCalculo = e.message
  }

  async function guardar() {
    if (lineas.some(l => !prod(l))) return setError('Elige el producto de cada renglón.')
    if (lineas.some(l => !(cantUso(l) > 0))) return setError('Escribe una cantidad mayor que cero por renglón.')
    if (new Set(lineas.map(l => Number(l.productoId))).size !== lineas.length)
      return setError('Hay un producto repetido. Agrúpalo en un solo renglón.')
    if (!calculo) return setError(errorCalculo)
    setGuardando(true)
    try {
      await registrarCompra({
        ...c,
        proveedorId: c.proveedorId ? Number(c.proveedorId) : null,
        pagadoCon: c.pagadoCon || null,
        lineas: lineas.map(l => ({ productoId: Number(l.productoId), cantidadUso: cantUso(l), importeFactura: l.costo,
          presentacion:opcionesPresentacion(prod(l)).find(x => x.value === l.unidad)?.label,
          loteCodigo:l.loteCodigo?.trim() || '', venceEn:l.venceEn || null })),
        margenesDetal: Object.fromEntries(lineas.filter(l => prod(l)?.tipo === 'reventa' &&
          margenProducto(prod(l)) != null && margenProducto(prod(l)) !== '')
          .map(l => [Number(l.productoId), margenProducto(prod(l))])),
      })
      onCerrar()
    } catch (error) {
      setError(error.message)
      setGuardando(false)
    }
  }

  return (
    <Modal titulo="Registrar compra" onCerrar={() => { if (!guardando) onCerrar() }} ancho>
      <div className="fila">
        <Campo className="auto" label="Fecha" tipo="date" valor={c.fecha} onCambio={(v) => set('fecha', v)} />
        <Selector label="Proveedor" valor={c.proveedorId} onCambio={(v) => set('proveedorId', v)} vacio="Sin proveedor"
          opciones={proveedores.map((x) => ({ value: x.id, label: x.nombre }))} />
        <Campo label="Referencia" valor={c.referencia} onCambio={(v) => set('referencia', v)} placeholder="N.º de factura…" />
        <Selector label="Moneda de la factura" valor={c.monedaFactura} onCambio={v => set('monedaFactura', v)} opciones={monedas} />
      </div>
      <div className="subtabla"><h4>Documento recibido del proveedor</h4>
        <p className="ayuda">Copia solo los datos que constan en el documento. Base e IVA no se infieren del costo de inventario.</p>
        <div className="fila">
          <Selector label="Tipo de documento" valor={c.documentoExterno.tipo} vacio="Sin clasificar" onCambio={tipo => set('documentoExterno',{...c.documentoExterno,tipo})}
            opciones={[{value:'factura',label:'Factura externa'},{value:'nota_entrega',label:'Nota de entrega'},{value:'recibo',label:'Recibo'}]} />
          {c.documentoExterno.tipo && <Campo label="Fecha del documento" tipo="date" valor={c.documentoExterno.fecha} onCambio={fecha => set('documentoExterno',{...c.documentoExterno,fecha})} />}
          {c.documentoExterno.tipo === 'factura' && <Campo label="Número de control" valor={c.documentoExterno.numeroControl} onCambio={numeroControl => set('documentoExterno',{...c.documentoExterno,numeroControl})} />}
          {c.documentoExterno.tipo === 'factura' && <Campo label={`Base según factura (${c.monedaFactura})`} tipo="number" valor={c.documentoExterno.base} onCambio={base => set('documentoExterno',{...c.documentoExterno,base})} />}
          {c.documentoExterno.tipo === 'factura' && <Campo label={`IVA según factura (${c.monedaFactura})`} tipo="number" valor={c.documentoExterno.iva} onCambio={iva => set('documentoExterno',{...c.documentoExterno,iva})} />}
        </div>
      </div>
      <div className="subtabla">
        <h4>Artículos comprados</h4>
        {lineas.map((l, i) => {
          const p = prod(l)
          const costoLote = calculo?.lineas[i]?.costoTotalUsd
          const cantidadLote = cantUso(l)
          const stockPrevio = Math.max(0, n(p?.stock))
          const costoPromedioNuevo = p && cantidadLote > 0 && costoLote != null
            ? (stockPrevio * n(p.costoPromedio) + costoLote) / (stockPrevio + cantidadLote) : null
          const propuesta = p?.tipo === 'reventa' && costoPromedioNuevo != null
            ? sugerirPrecioDetal(costoPromedioNuevo, 1, margenProducto(p)) : null
          return (
            <div className="subtabla" key={i}><div className="fila">
              <Selector label="Producto" valor={l.productoId} onCambio={(v) => setLinea(i, 'productoId', v)} vacio="Elegir…"
                opciones={productos.filter(x => !x.archivado || x.id === Number(l.productoId)).map((x) => ({ value: x.id, label: [x.nombre,x.variante].filter(Boolean).join(' · ') + (x.archivado ? ' (archivado)' : '') }))} />
              <Campo className="angosto" label="Cantidad" tipo="number" valor={l.cantidad} onCambio={(v) => setLinea(i, 'cantidad', v)} />
              <Selector className="angosto" label="Presentación" valor={l.unidad} onCambio={(v) => setLinea(i, 'unidad', v)}
                opciones={opcionesPresentacion(p)} />
              <Campo className="angosto" label={`Importe (${c.monedaFactura})`} inputMode="decimal"
                valor={l.costo} onCambio={(v) => setLinea(i, 'costo', v)} />
              <div className="campo auto desglose" style={{ width: 150, textAlign: 'right' }}>
                {calculo && p && cantUso(l) > 0 && (
                  <><strong>{usd(calculo.lineas[i].costoTotalUsd)}</strong> costo en USD<br />
                    ${num(calculo.lineas[i].costoTotalUsd / cantUso(l), 4)} por {p.unidadUso}
                    {calculo.lineas[i].delivery > 0 && <><br />Incluye {importe(calculo.lineas[i].delivery, c.monedaFactura)} de delivery</>}
                    {p.tipo === 'reventa' && (propuesta
                      ? <><br />Costo promedio tras comprar: {usd(costoPromedioNuevo)} / {p.unidadUso}
                        <br /><strong>Detal sugerido: {usd(propuesta.precioUnitario)} / {p.unidadUso}</strong>
                        <br />Venta del lote: {usd(propuesta.precioUnitario * cantidadLote)}
                        <br />Ganancia estimada del lote: {usd((propuesta.precioUnitario - costoPromedioNuevo) * cantidadLote)}
                        <br />Margen real: {num(propuesta.margenRealPct, 2)} %</>
                      : <><br /><span className="pendiente">Configura el margen de su línea para calcular la venta al detal.</span></>)}
                  </>
                )}
              </div>
              <div className="campo auto"><button className="peligro mini" aria-label={`Quitar material ${i + 1}`}
                disabled={lineas.length === 1} onClick={() => { setError(''); setLineas(lineas.filter((_, j) => j !== i)) }}>×</button></div>
            </div>
            <div className="fila"><Campo label="Código de lote (opcional)" valor={l.loteCodigo || ''} onCambio={v => setLinea(i, 'loteCodigo', v)} placeholder="Según empaque o proveedor" />
              <Campo label="Vence el (opcional)" tipo="date" valor={l.venceEn || ''} onCambio={v => setLinea(i, 'venceEn', v)} />
              {p && <p className="ayuda">Se incorporan {num(cantidadLote)} {p.unidadUso} al costo promedio.</p>}
            </div></div>
          )
        })}
        <button className="sec mini" onClick={() => setLineas([...lineas, { productoId: '', cantidad: null, unidad: 'compra', costo: null }])}>+ Material</button>
      </div>
      <div className="fila">
        <Campo label={`Delivery (${c.monedaFactura})`} inputMode="decimal" valor={c.delivery} onCambio={(v) => set('delivery', v)} />
        {centavosFactura(c.delivery) > 0 && lineas.length > 1 && <Selector label="Repartir el delivery" valor={c.reparto} onCambio={v => set('reparto', v)}
          opciones={[{ value: 'costo', label: 'Según el importe de cada material' }, { value: 'igual', label: 'En partes iguales' }]} />}
        <SelectorPago valor={c.pagadoCon} onCambio={(v) => set('pagadoCon', v)} metodos={config.metodosPago || []} />
        {c.pagadoCon === 'credito' && <Campo label="Vencimiento de la factura" tipo="date" valor={c.vencimiento || ''} onCambio={v => set('vencimiento', v)} />}
        {requiereMonedaPago(c.pagadoCon) && <Selector label="Moneda del pago" valor={c.monedaPago} vacio="Elige USD o Bs"
          onCambio={v => set('monedaPago', v)} opciones={monedas} />}
        {monedaPagoFija && <p className="ayuda">Moneda del pago: <strong>{monedaPagoFija}</strong></p>}
      </div>
      <TasaOperacion valor={c} fecha={c.fecha} opcional={!requiereTasa}
        onCambio={cambios => { setError(''); setC(actual => ({ ...actual, ...cambios })) }} />
      {calculo && <div aria-live="polite">
        <p>Total de la factura: <strong>{importe(calculo.totalFactura, c.monedaFactura)}</strong></p>
        {c.monedaFactura === 'Bs' && <p>Equivalente en USD: <strong>{usd(calculo.totalUsd)}</strong></p>}
        {calculo.monedaPago && calculo.monedaPago !== c.monedaFactura && (
          <p>Importe del pago: <strong>{calculo.monedaPago === 'Bs' ? bs(calculo.totalBs) : usd(calculo.totalUsd)}</strong></p>
        )}
      </div>}
      {error && <p className="pendiente" role="alert">{error}</p>}
      <div className="modal-pie">
        <button className="sec" onClick={onCerrar} disabled={guardando}>Cancelar</button>
        <button onClick={guardar} disabled={guardando}>Registrar compra</button>
      </div>
    </Modal>
  )
}

function ConteoForm({ productos, onCerrar }) {
  const [lineas, setLineas] = useState([])
  const [motivo, setMotivo] = useState('Conteo físico')
  const [guardando, setGuardando] = useState(false)
  const agregar = id => {
    const p = productos.find(x => x.id === Number(id))
    if (p && !lineas.some(l => l.productoId === p.id)) setLineas(ls => [...ls, { productoId:p.id, esperado:p.stock, contado:'' }])
  }
  async function aprobar() {
    if (!lineas.length || lineas.some(l => l.contado === '' || l.contado == null) || !motivo.trim()) return alert('Cuenta todos los artículos seleccionados y escribe el motivo.')
    if (!confirm(`¿Aplicar las diferencias de ${lineas.length} artículos?`)) return
    setGuardando(true)
    try { await registrarConteoInventario({ lineas, motivo, fecha:hoy() }); onCerrar() }
    catch (e) { alert(e.message); setGuardando(false) }
  }
  return <Modal titulo="Conteo físico" onCerrar={onCerrar} ancho>
    <p className="ayuda">Registra un conteo de varios productos. El stock se ajusta solo después de revisar y aprobar las diferencias. Si cambió durante el conteo, se detiene para que vuelvas a comprobarlo.</p>
    <Selector label="Añadir artículo" valor="" vacio="Elegir" onCambio={agregar}
      opciones={productos.filter(p => !lineas.some(l => l.productoId === p.id)).map(p => ({ value:p.id, label:p.nombre }))} />
    <div className="tabla-scroll"><table><thead><tr><th>Producto</th><th className="num">Sistema</th><th>Contado</th><th className="num">Diferencia</th><th></th></tr></thead><tbody>
      {lineas.map((l,i) => <tr key={l.productoId}><td>{productos.find(p => p.id === l.productoId)?.nombre}</td><td className="num">{num(l.esperado)}</td>
        <td><input type="number" min="0" step="any" value={l.contado} onChange={e => setLineas(ls => ls.map((x,j) => i === j ? { ...x, contado:e.target.value } : x))} /></td>
        <td className="num">{l.contado === '' ? '—' : num(Number(l.contado) - l.esperado)}</td>
        <td><button className="sec mini" onClick={() => setLineas(ls => ls.filter((_,j) => i !== j))}>Quitar</button></td></tr>)}
    </tbody></table></div>
    <Campo label="Motivo del conteo" valor={motivo} onCambio={setMotivo} />
    <div className="modal-pie"><button className="sec" onClick={onCerrar}>Cancelar</button><button disabled={guardando || !lineas.length} onClick={aprobar}>Aprobar ajustes</button></div>
  </Modal>
}

function TrasladoForm({ producto, onCerrar }) {
  const p = useLiveQuery(() => db.productos.get(producto.id), [producto.id], producto)
  const [origen, setOrigen] = useState(UBICACION_BASE)
  const [destino, setDestino] = useState('')
  const [cantidad, setCantidad] = useState(null)
  const [motivo, setMotivo] = useState('')
  const lugares = existenciasUbicadas(p)
  async function guardar() {
    try { await registrarTrasladoInventario({ productoId:p.id, origen, destino, cantidad, motivo, fecha:hoy() }); onCerrar() }
    catch (e) { alert(e.message) }
  }
  return <Modal titulo={`Trasladar · ${p.nombre}`} onCerrar={onCerrar}>
    <p>{Object.entries(lugares).map(([l,q]) => `${l}: ${num(q)}`).join(' · ')}</p>
    <div className="fila"><Selector label="Desde" valor={origen} onCambio={setOrigen} opciones={Object.keys(lugares).map(l => ({ value:l, label:l }))} />
      <Campo label="Hasta (ubicación nueva o existente)" valor={destino} onCambio={setDestino} placeholder="Casa, caja A…" />
      <Campo label={`Cantidad (${p.unidadUso})`} tipo="number" valor={cantidad} onCambio={setCantidad} /></div>
    <Campo label="Motivo" valor={motivo} onCambio={setMotivo} />
    <div className="modal-pie"><button className="sec" onClick={onCerrar}>Cancelar</button><button onClick={guardar}>Registrar traslado</button></div>
  </Modal>
}

function HistorialCostos({ productos, movimientos }) {
  const proveedores = useLiveQuery(() => db.proveedores.toArray(), [], [])
  const compras = movimientos.filter(m => m.tipo === 'entrada' && m.compra).sort((a,b) => b.id - a.id)
  return <div className="tarjeta"><h2>Costos por compra</h2><div className="tabla-scroll"><table><thead><tr><th>Fecha</th><th>Artículo</th><th>Proveedor</th><th>Factura</th><th>Delivery asignado</th><th className="num">Cantidad</th><th className="num">Costo final por unidad</th></tr></thead><tbody>
    {compras.map(m => <tr key={m.id}><td>{fecha(m.fecha)}</td><td>{productos.find(p => p.id === m.productoId)?.nombre || 'Eliminado'}</td>
      <td>{proveedores.find(p => p.id === m.proveedorId)?.nombre || 'Sin proveedor'}</td><td>{m.referencia || '—'}</td>
      <td>{importe(m.compra.delivery, m.compra.monedaFactura)}</td><td className="num">{num(m.cantidad)}</td><td className="num">{usd(m.costoUnitario)}</td></tr>)}
    {!compras.length && <tr><td colSpan={7}>No hay compras con factura registradas.</td></tr>}
  </tbody></table></div></div>
}

function Etiquetas({ productos, onCerrar }) {
  return <Modal titulo="Etiquetas de inventario" onCerrar={onCerrar} ancho>
    <p className="ayuda">Imprime etiquetas de los artículos filtrados que tengan código. Puedes leerlos con un lector o escribirlos en Inventario.</p>
    <div className="etiquetas-imprimir">{productos.filter(p => p.codigo).map(p => { const codigo = codigo39(p.codigo)
      return <div className="etiqueta-inventario" key={p.id}>
        <strong>{p.nombre}</strong>{codigo && <svg viewBox={`0 0 ${codigo.ancho} 55`} role="img" aria-label={`Código de barras ${p.codigo}`} style={{ width:'100%',height:55 }}>
          <rect width={codigo.ancho} height="55" fill="white" />
          {codigo.barras.map((b,i) => <rect key={i} x={b.x} y="2" width={b.ancho} height="50" fill="black" />)}</svg>}
        <span>{p.codigo}</span>{!codigo && <small>Este código tiene caracteres que no admite Code 39; se imprime solo el texto.</small>}
        <small>{p.unidadUso}</small></div> })}
      {!productos.some(p => p.codigo) && <p>Asigna códigos a los productos antes de imprimir.</p>}</div>
    <div className="modal-pie"><button className="sec" onClick={onCerrar}>Cerrar</button><button disabled={!productos.some(p => p.codigo)} onClick={() => window.print()}>Imprimir etiquetas</button></div>
  </Modal>
}

function EscanerCamara({ onCodigo, onCerrar }) {
  const video = useRef(null)
  const recibir = useRef(onCodigo)
  useEffect(() => { recibir.current = onCodigo }, [onCodigo])
  const [error, setError] = useState('')
  useEffect(() => {
    let activo = true, stream, timer
    async function iniciar() {
      if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
        setError('Este navegador no permite leer códigos con la cámara. Usa el lector o escribe el código.')
        return
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video:{ facingMode:'environment' } })
        if (!activo) { stream.getTracks().forEach(t => t.stop()); return }
        video.current.srcObject = stream
        await video.current.play()
        const detector = new window.BarcodeDetector()
        timer = setInterval(async () => {
          if (!activo || !video.current || video.current.readyState < 2) return
          try { const encontrados = await detector.detect(video.current)
            if (encontrados[0]?.rawValue) { activo = false; recibir.current(encontrados[0].rawValue) }
          } catch { /* Un cuadro ilegible no termina el escaneo. */ }
        }, 500)
      } catch { setError('No se pudo activar la cámara. Comprueba el permiso del navegador.') }
    }
    iniciar()
    return () => { activo = false; clearInterval(timer); stream?.getTracks().forEach(t => t.stop()) }
  }, [])
  return <Modal titulo="Escanear código" onCerrar={onCerrar}><video ref={video} playsInline muted style={{ width:'100%' }} />
    {error && <p className="pendiente">{error}</p>}<div className="modal-pie"><button onClick={onCerrar}>Cerrar</button></div></Modal>
}
