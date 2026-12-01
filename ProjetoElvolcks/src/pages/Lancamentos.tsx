import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Detalhe } from '../components/Detalhe'
import { RelatorioLancamentos } from '../components/RelatorioLancamentos'
import { Botao, inputCls, Painel, SeloSituacao, Titulo, Vazio } from '../components/ui'
import { codigo, useStore } from '../store'
import type { TipoLanc } from '../types'
import { chaveDia, chaveMes, dataDia, dataHora, dinheiro, ehHoje, instaladoresDe, orcamentoVencido, pagamentoAtrasado, pagamentoPendente, pagamentoPrazo, nomeMes, totalLanc } from '../util'

const TITULOS: Record<TipoLanc, string> = { venda: 'Vendas', orcamento: 'Orçamentos', servico: 'Serviços realizados' }
type Periodo = 'hoje' | '7' | 'mes' | 'tudo' | 'datas'

export function Lancamentos({ tipo, novoLancamento }: { tipo: TipoLanc; novoLancamento: (t: TipoLanc) => void }) {
  const { lancamentos, colaborador } = useStore()
  const [busca, setBusca] = useState('')
  const [periodo, setPeriodo] = useState<Periodo>('7')
  const [situacao, setSituacao] = useState('todas')
  // Período escolhido à mão (AAAA-MM-DD); vazio = sem limite daquele lado
  const [de, setDe] = useState(() => chaveDia(new Date()))
  const [ate, setAte] = useState(() => chaveDia(new Date()))
  const [aberto, setAberto] = useState<string | null>(null)

  const lista = useMemo(() => {
    const b = busca.trim().toLowerCase()
    const seteDias = chaveDia(new Date(Date.now() - 6 * 864e5))
    return lancamentos.filter((l) => {
      if (l.tipo !== tipo) return false
      // Pendentes aparecem em qualquer período: o filtro de data não pode esconder dinheiro a receber
      if (situacao === 'pendente') return pagamentoPendente(l) && (!b || `${l.cliente} ${l.telefone ?? ''} ${l.veiculo} ${l.placa ?? ''} ${codigo(l)}`.toLowerCase().includes(b))
      if (periodo === 'hoje' && !ehHoje(l.criadoEm)) return false
      if (periodo === '7' && chaveDia(l.criadoEm) < seteDias) return false
      if (periodo === 'mes' && chaveMes(l.criadoEm) !== chaveMes(new Date())) return false
      if (periodo === 'datas' && ((de && chaveDia(l.criadoEm) < de) || (ate && chaveDia(l.criadoEm) > ate))) return false
      if (situacao === 'aberto' && !(l.situacao === 'ativo' && !orcamentoVencido(l))) return false
      if (situacao !== 'todas' && situacao !== 'aberto' && situacao !== 'vencido' && l.situacao !== situacao) return false
      if (situacao === 'vencido' && !orcamentoVencido(l)) return false
      if (b && !`${l.cliente} ${l.telefone ?? ''} ${l.veiculo} ${l.placa ?? ''} ${codigo(l)} ${l.descricao ?? ''}`.toLowerCase().includes(b)) return false
      return true
    })
  }, [lancamentos, tipo, busca, periodo, situacao, de, ate])

  const soma = lista.filter((l) => l.situacao !== 'cancelado').reduce((s, l) => s + totalLanc(l), 0)
  const pendentes = tipo === 'orcamento' ? [] : lancamentos.filter((l) => l.tipo === tipo && pagamentoPendente(l))
  const aReceber = pendentes.reduce((s, l) => s + (pagamentoPrazo(l)?.valor ?? 0), 0)

  // Textos do cabeçalho do relatório impresso
  const hoje = new Date()
  const textoPeriodo = situacao === 'pendente' ? 'A receber — qualquer data'
    : periodo === 'hoje' ? dataDia(chaveDia(hoje))
    : periodo === '7' ? `${dataDia(chaveDia(new Date(Date.now() - 6 * 864e5)))} a ${dataDia(chaveDia(hoje))}`
    : periodo === 'mes' ? nomeMes(chaveMes(hoje))
    : periodo === 'datas' ? (de && ate ? (de === ate ? dataDia(de) : `${dataDia(de)} a ${dataDia(ate)}`) : de ? `A partir de ${dataDia(de)}` : ate ? `Até ${dataDia(ate)}` : 'Todo o período')
    : 'Todo o período'
  const NOME_SITUACAO: Record<string, string> = { aberto: 'Abertos', convertido: 'Convertidos', vencido: 'Vencidos', ativo: 'Concluídos', pendente: 'A receber (a prazo)', cancelado: 'Cancelados' }
  const filtros = [...(situacao !== 'todas' ? [NOME_SITUACAO[situacao]] : []), ...(busca.trim() ? [`Busca: "${busca.trim()}"`] : [])]

  return (
    <>
      <Titulo acao={<div className="flex gap-2"><Botao variante="secundario" onClick={() => window.print()} disabled={!lista.length}>Imprimir relatório</Botao><Botao onClick={() => novoLancamento(tipo)}>+ {tipo === 'orcamento' ? 'Novo orçamento' : tipo === 'venda' ? 'Nova venda' : 'Novo serviço'}</Botao></div>}>{TITULOS[tipo]}</Titulo>

      {pendentes.length > 0 && situacao !== 'pendente' && (
        <button
          onClick={() => setSituacao('pendente')}
          className={`mb-3 flex w-full items-center justify-between gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm ${pendentes.some(pagamentoAtrasado) ? 'border-red-400 bg-red-50 text-red-900' : 'border-amber-400 bg-amber-50 text-amber-900'}`}
        >
          <span>
            <b>{pendentes.length} {pendentes.length === 1 ? 'pagamento a prazo pendente' : 'pagamentos a prazo pendentes'}</b>
            {pendentes.some(pagamentoAtrasado) && <> · {pendentes.filter(pagamentoAtrasado).length} atrasado(s)</>}
          </span>
          <span className="whitespace-nowrap">A receber: <b className="tabular-nums">{dinheiro(aReceber)}</b> · Ver →</span>
        </button>
      )}

      <div className="mb-3 flex flex-wrap gap-2">
        <input className={`${inputCls} max-w-xs`} placeholder={`Buscar cliente, telefone, veículo${tipo !== 'venda' ? ', placa' : ''} ou número…`} value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className={`${inputCls} w-auto!`} value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)}>
          <option value="hoje">Hoje</option>
          <option value="7">Últimos 7 dias</option>
          <option value="mes">Este mês</option>
          <option value="tudo">Tudo</option>
          <option value="datas">Escolher datas…</option>
        </select>
        {periodo === 'datas' && (
          <span className="flex items-center gap-1.5 text-sm text-slate-600">
            De <input type="date" className={`${inputCls} w-auto!`} value={de} max={ate || undefined} onChange={(e) => setDe(e.target.value)} />
            até <input type="date" className={`${inputCls} w-auto!`} value={ate} min={de || undefined} onChange={(e) => setAte(e.target.value)} />
          </span>
        )}
        <select className={`${inputCls} w-auto!`} value={situacao} onChange={(e) => setSituacao(e.target.value)}>
          <option value="todas">Todas as situações</option>
          {tipo === 'orcamento' ? (
            <>
              <option value="aberto">Abertos</option>
              <option value="convertido">Convertidos</option>
              <option value="vencido">Vencidos</option>
            </>
          ) : (
            <>
              <option value="ativo">Concluídos</option>
              <option value="pendente">A receber (a prazo)</option>
            </>
          )}
          <option value="cancelado">Cancelados</option>
        </select>
      </div>

      <Painel>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs tracking-wide text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-2.5">Nº</th>
                <th className="px-3 py-2.5">Data</th>
                <th className="px-3 py-2.5">Cliente</th>
                <th className="px-3 py-2.5">Veículo</th>
                {tipo === 'servico' && <th className="px-3 py-2.5">Instalador</th>}
                <th className="px-3 py-2.5">{tipo === 'servico' ? 'Placa' : 'Lançado por'}</th>
                <th className="px-3 py-2.5">Situação</th>
                <th className="px-4 py-2.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {lista.slice(0, 200).map((l) => (
                <tr
                  key={l.id}
                  onClick={() => setAberto(l.id)}
                  className={`cursor-pointer border-b border-slate-100 ${pagamentoAtrasado(l) ? 'border-l-4 border-l-red-500 bg-red-50 hover:bg-red-100/70' : pagamentoPendente(l) ? 'border-l-4 border-l-amber-400 bg-amber-50 hover:bg-amber-100/70' : 'hover:bg-blue-50/40'}`}
                >
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold text-blue-800">{codigo(l)}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">{dataHora(l.criadoEm)}</td>
                  <td className="px-3 py-2.5 font-medium">{l.cliente}</td>
                  <td className="px-3 py-2.5 text-slate-600">{l.veiculo || '—'}</td>
                  {tipo === 'servico' && <td className="px-3 py-2.5">{instaladoresDe(l).map((c) => colaborador(c)?.nome.split(' ')[0]).join(' e ')}</td>}
                  {tipo === 'servico'
                    ? <td className="px-3 py-2.5 font-mono text-xs text-slate-600">{l.placa || '—'}</td>
                    : <td className="px-3 py-2.5 text-slate-600">{colaborador(l.criadoPor)?.nome.split(' ')[0]}</td>}
                  <td className="px-3 py-2.5"><SeloSituacao l={l} /></td>
                  <td className={`px-4 py-2.5 text-right tabular-nums ${l.situacao === 'cancelado' ? 'text-slate-400 line-through' : 'text-emerald-700'}`}>{dinheiro(totalLanc(l))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {lista.length === 0 ? <Vazio>Nada encontrado com esses filtros.</Vazio> : (
          <div className="flex justify-between border-t border-slate-200 px-4 py-3 text-sm">
            <span className="text-slate-500">{lista.length} {lista.length === 1 ? 'lançamento' : 'lançamentos'}</span>
            <span>Soma (sem cancelados): <b className="text-emerald-700 tabular-nums">{dinheiro(soma)}</b></span>
          </div>
        )}
      </Painel>
      {aberto && <Detalhe id={aberto} aoFechar={() => setAberto(null)} />}
      {/* Com um lançamento aberto, imprimir sai o documento dele; senão, o relatório da lista */}
      {!aberto && createPortal(<RelatorioLancamentos tipo={tipo} lista={lista} periodo={textoPeriodo} filtros={filtros} />, document.body)}
    </>
  )
}
