import { useState } from 'react'
import { Modal } from './ui.jsx'
export default function EditorRecortes({ productos, onCerrar }) {
 const [id,setId]=useState('')
 const [ancho,W]=useState(64.5), [alto,H]=useState(46)
 const [bordes,B]=useState([0,0,0,0])
 const [cols,C]=useState(2), [filas,F]=useState(2)
 const [cantidad,Q]=useState(1), [precio,P]=useState(.20)
 const [descartes,D]=useState([])
 const p=productos.find(x=>String(x.id)===id)
 const [t,r,b,l]=bordes.map(Number)
 const w=Number(ancho)-l-r,h=Number(alto)-t-b
 const valido=[ancho,alto,...bordes,cols,filas,cantidad,precio].every(v=>v!==''&&Number.isFinite(Number(v))&&Number(v)>=0)&&w>0&&h>0&&[cols,filas,cantidad].every(v=>Number.isInteger(Number(v))&&Number(v)>0)&&cols<=12&&filas<=12
 const piezas=valido?Array.from({length:cols*filas},(_,i)=>({i,x:l+i%cols*w/cols,y:t+Math.floor(i/cols)*h/filas})): []
 const buenas=piezas.filter(x=>!descartes.includes(x.i)).length
 const area=valido?100*buenas*w*h/(cols*filas*ancho*alto):0
 const campo=(label,value,set,step=.1)=><label className="campo">{label}<input type="number" min="0" step={step} value={value} onChange={e=>set(e.target.value)}/></label>
 return <Modal titulo="Transformación y recuperación de materiales" onCerrar={onCerrar}>
 <p>Simulación de cortes. No modifica existencias ni registra ventas.</p>
 <label className="campo">Producto existente<select value={id} onChange={e=>setId(e.target.value)}><option value="">Seleccionar</option>{productos.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
 {p&&<p>Stock: {p.stock} {p.unidadUso} · Costo promedio: ${Number(p.costoPromedio||0).toFixed(4)}</p>}
 <div className="fila">{campo('Ancho (cm)',ancho,W)}{campo('Alto (cm)',alto,H)}</div>
 <div className="fila">{['Superior','Derecho','Inferior','Izquierdo'].map((nombre,i)=><label className="campo" key={nombre}>{nombre} (cm)<input type="number" min="0" step=".1" value={bordes[i]} onChange={e=>B(prev=>prev.map((v,j)=>j===i?e.target.value:v))}/></label>)}</div>
 <div className="acciones">{[[1,1,'Una pieza'],[2,1,'Mitad vertical'],[1,2,'Mitad horizontal'],[2,2,'Cuartos']].map(([c,f,n])=><button key={n} className="sec mini" onClick={()=>{C(c);F(f);D([])}}>{n}</button>)}</div>
 <div className="fila">{campo('Columnas',cols,v=>{C(v);D([])},1)}{campo('Filas',filas,v=>{F(v);D([])},1)}</div>
 {valido?<><svg role="img" aria-label="Vista previa de cortes" viewBox={`0 0 ${ancho} ${alto}`} style={{width:'100%',maxHeight:320}}><rect width={ancho} height={alto} fill="#d97770"/>{piezas.map(a=><g key={a.i}><rect x={a.x} y={a.y} width={w/cols} height={h/filas} fill={descartes.includes(a.i)?'#d97770':'#b9dbc7'} stroke="#47775a" strokeWidth={.15}/><text x={a.x+w/cols/2} y={a.y+h/filas/2} fontSize={Math.min(w/cols,h/filas)*.13} textAnchor="middle" fill="#214d36">{a.i+1}</text></g>)}</svg>
 <p>Selecciona las piezas que quedaron buenas:</p><div className="acciones">{piezas.map(a=><label key={a.i}><input type="checkbox" checked={!descartes.includes(a.i)} onChange={()=>D(prev=>prev.includes(a.i)?prev.filter(i=>i!==a.i):[...prev,a.i])}/> {a.i+1}</label>)}</div>
 <p>Medida por pieza: {(w/cols).toFixed(2)} × {(h/filas).toFixed(2)} cm · Aprovechamiento: {area.toFixed(2)}% · Merma: {(100-area).toFixed(2)}%</p></>:<p role="alert">Revisa las medidas, bordes y cantidades.</p>}
 <div className="fila">{campo('Pliegos a cortar',cantidad,Q,1)}{campo('Precio por pieza ($)',precio,P,.01)}</div>
 {valido&&<p><strong>{buenas*cantidad} piezas vendibles · Ingreso potencial: ${(buenas*cantidad*precio).toFixed(2)}</strong></p>}
 <div className="modal-pie"><button className="sec" onClick={onCerrar}>Cerrar</button></div>
 </Modal>
}
