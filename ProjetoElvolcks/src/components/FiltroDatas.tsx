import { chaveDia, nomeMes, ultimosMeses, type FiltroData } from '../util'
import { inputCls } from './ui'

/** Hoje, ontem, esta semana, os últimos meses ou um período escolhido (De/Até) */
export function FiltroDatas({ valor, aoMudar }: { valor: FiltroData; aoMudar: (f: FiltroData) => void }) {
  const hoje = chaveDia(new Date())
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className={`${inputCls} w-auto!`} value={valor.periodo} onChange={(e) => aoMudar({ ...valor, periodo: e.target.value })} aria-label="Período">
        <option value="hoje">Hoje</option>
        <option value="ontem">Ontem</option>
        <option value="semana">Esta semana</option>
        <optgroup label="Por mês">
          {ultimosMeses(12).map((m) => <option key={m} value={m}>{nomeMes(m)}</option>)}
        </optgroup>
        <option value="datas">Escolher datas…</option>
      </select>
      {valor.periodo === 'datas' && (
        <span className="flex items-center gap-1.5 text-sm text-slate-600">
          De <input type="date" className={`${inputCls} w-auto!`} value={valor.de} max={valor.ate || hoje} onChange={(e) => aoMudar({ ...valor, de: e.target.value })} />
          até <input type="date" className={`${inputCls} w-auto!`} value={valor.ate} min={valor.de || undefined} max={hoje} onChange={(e) => aoMudar({ ...valor, ate: e.target.value })} />
        </span>
      )}
    </div>
  )
}
