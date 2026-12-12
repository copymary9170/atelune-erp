import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { db } from '../db.js'
import { Campo } from '../components/ui.jsx'
import { hoy, usd, bs } from '../lib/format.js'
import { registroDocumental, csvDocumental } from '../lib/registro-documental.js'

const importe = (n, moneda) => moneda === 'Bs' ? bs(n) : moneda === 'USD' ? usd(n) : n == null ? '—' : `${Number(n).toFixed(2)} ${moneda}`

function descargar(nombre, contenido) {
  const url = URL.createObjectURL(new Blob([contenido], { type:'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = nombre; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function RegistroDocumental() {
  const [mes, setMes] = useState(hoy().slice(0,7))
  const pedidos = useLiveQuery(() => db.pedidos.toArray(), [], [])
  const movimientos = useLiveQuery(() => db.movimientos.toArray(), [], [])
  const proveedores = useLiveQuery(() => db.proveedores.toArray(), [], [])
  const listo = !!(pedidos && movimientos && proveedores)
  const registro = listo ? registroDocumental({ pedidos, movimientos, proveedores }, mes) : { ventas:[], compras:[], pendientes:[] }

  return <>
    <div className="encabezado"><div><h1>Registro de documentos</h1>
      <p>Relación interna para cotejar facturas externas de ventas y compras con tus operaciones.</p></div></div>
    <div className="tarjeta">
      <Campo label="Mes del documento" tipo="month" valor={mes} onCambio={setMes} />
      <p className="ayuda">Solo entran documentos identificados como factura externa. Los importes de ventas y compras pueden estar en monedas diferentes; revisa cada documento antes de usar esta exportación. No es un libro fiscal ni una declaración.</p>
    </div>
    {[["Ventas",registro.ventas],["Compras",registro.compras]].map(([titulo,filas]) => <div className="tarjeta tabla-scroll" key={titulo}>
      <div className="encabezado"><h2>{titulo} · {filas.length}</h2><button className="sec" disabled={!filas.length}
        onClick={() => descargar(`atelune-${titulo.toLowerCase()}-${mes}.csv`,csvDocumental(filas,titulo))}>Descargar CSV</button></div>
      <table><thead><tr><th>Fecha</th><th>Documento</th><th>Tercero</th><th>Moneda</th><th className="num">Importe</th><th className="num">Base</th><th className="num">IVA</th><th>Revisión</th></tr></thead><tbody>
        {filas.map(f => <tr key={f.id}><td>{f.fecha}</td><td>{f.numero}{f.control && ` · Control ${f.control}`}</td>
          <td>{f.tercero}{f.identificacion && <div className="desglose">{f.identificacion}</div>}</td><td>{f.moneda}</td>
          <td className="num">{importe(f.importe,f.moneda)}</td><td className="num">{importe(f.base,f.moneda)}</td><td className="num">{importe(f.iva,f.moneda)}</td>
          <td>{f.alertas.length ? <span className="pendiente">{f.alertas.join(' · ')}</span> : 'Datos completos'}
            {titulo === 'Ventas' && <> · <Link to={'/pedidos/' + f.id}>Ver pedido</Link></>}</td></tr>)}
        {!filas.length && <tr><td colSpan={8} className="vacio">No hay facturas externas registradas para este mes.</td></tr>}
      </tbody></table>
    </div>)}
    <div className="tarjeta"><h2>Documentos por clasificar · {registro.pendientes.length}</h2>
      {registro.pendientes.map((p,i) => <p key={i}>{p.origen === 'venta' ? 'Venta' : 'Compra'} {p.referencia}: {p.motivo}</p>)}
      {!registro.pendientes.length && <p className="ayuda">Sin documentos pendientes en este mes.</p>}
    </div>
  </>
}
