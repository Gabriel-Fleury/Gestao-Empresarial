import { codigo, useStore } from '../store'
import type { Lancamento, TipoLanc } from '../types'
import { dataCurta, dataHora, dinheiro, instaladoresDe, LOJA, orcamentoVencido, pagamentoAtrasado, pagamentoPendente, pagamentoPrazo, subtotalPecas, totalLanc } from '../util'
import { Logo } from './ui'

const TITULOS: Record<TipoLanc, string> = { venda: 'Vendas', orcamento: 'Orçamentos', servico: 'Serviços realizados' }

const situacaoTexto = (l: Lancamento) => {
  if (l.situacao === 'cancelado') return 'Cancelado'
  if (l.situacao === 'convertido') return 'Convertido'
  if (orcamentoVencido(l)) return 'Vencido'
  if (l.tipo === 'orcamento') return 'Aberto'
  if (pagamentoAtrasado(l)) return 'Pagamento atrasado'
  if (pagamentoPendente(l)) return 'A receber'
  return 'Concluído'
}

/** Relatório A4 da lista filtrada; só aparece na impressão (mesmo esquema do documento do lançamento) */
export function RelatorioLancamentos({ tipo, lista, periodo, filtros }: { tipo: TipoLanc; lista: Lancamento[]; periodo: string; filtros: string[] }) {
  const { colaborador, usuario } = useStore()
  const validos = lista.filter((l) => l.situacao !== 'cancelado')
  const soma = validos.reduce((s, l) => s + totalLanc(l), 0)
  const pecas = validos.reduce((s, l) => s + subtotalPecas(l), 0)
  const mao = validos.reduce((s, l) => s + l.maoDeObra, 0)
  const aReceber = validos.filter(pagamentoPendente).reduce((s, l) => s + (pagamentoPrazo(l)?.valor ?? 0), 0)
  const primeiroNome = (id?: string) => colaborador(id)?.nome.split(' ')[0] ?? '—'

  const resumo: [string, string][] = [
    ['Lançamentos', `${lista.length}${lista.length !== validos.length ? ` (${lista.length - validos.length} cancelado${lista.length - validos.length === 1 ? '' : 's'})` : ''}`],
    ...(tipo !== 'venda' ? ([['Peças', dinheiro(pecas)], ['Mão de obra', dinheiro(mao)]] as [string, string][]) : []),
    ...(tipo !== 'orcamento' && aReceber > 0 ? ([['A receber (a prazo)', dinheiro(aReceber)]] as [string, string][]) : []),
    ['Total (sem cancelados)', dinheiro(soma)],
  ]

  return (
    <div className="documento-impresso hidden bg-white text-[9.5pt] text-black print:block">
      <header className="flex items-center gap-4 border-b-2 border-black pb-3">
        <Logo size={64} />
        <div className="flex-1">
          <div className="font-marca text-xl leading-tight font-bold uppercase">{LOJA.nome}</div>
          <div>{LOJA.razaoSocial} · {LOJA.cnpj}</div>
        </div>
        <div className="text-right">
          <div className="font-display text-xl font-bold uppercase">Relatório de {TITULOS[tipo].toLowerCase()}</div>
          <div>{periodo}</div>
        </div>
      </header>

      <div className="my-3 flex flex-wrap justify-between gap-2 text-[9pt]">
        <span>{filtros.length ? <><b>Filtros:</b> {filtros.join(' · ')}</> : 'Sem filtros além do período'}</span>
        <span>Emitido em {dataCurta(new Date())} {new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} por {usuario.nome}</span>
      </div>

      <div className="mb-4 grid grid-cols-4 gap-2">
        {resumo.map(([rotulo, valor]) => (
          <div key={rotulo} className="rounded border border-slate-400 px-2 py-1.5">
            <div className="text-[8pt] uppercase">{rotulo}</div>
            <div className="text-[11pt] font-bold">{valor}</div>
          </div>
        ))}
      </div>

      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y border-black text-left">
            <th className="py-1 pr-2">Nº</th>
            <th className="py-1 pr-2">Data</th>
            <th className="py-1 pr-2">Cliente</th>
            <th className="py-1 pr-2">Veículo</th>
            {tipo === 'servico' && <th className="py-1 pr-2">Placa</th>}
            <th className="py-1 pr-2">{tipo === 'servico' ? 'Instalador' : 'Lançado por'}</th>
            {tipo !== 'orcamento' && <th className="py-1 pr-2">Pagamento</th>}
            <th className="py-1 pr-2">Situação</th>
            <th className="py-1 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {lista.map((l) => {
            const cancelado = l.situacao === 'cancelado'
            return (
              <tr key={l.id} className={`break-inside-avoid border-b border-slate-300 align-top ${cancelado ? 'text-slate-500' : ''}`}>
                <td className="py-1 pr-2 font-semibold whitespace-nowrap">{codigo(l)}</td>
                <td className="py-1 pr-2 whitespace-nowrap">{dataHora(l.criadoEm)}</td>
                <td className="py-1 pr-2">{l.cliente}</td>
                <td className="py-1 pr-2">{l.veiculo || '—'}</td>
                {tipo === 'servico' && <td className="py-1 pr-2 whitespace-nowrap">{l.placa || '—'}</td>}
                <td className="py-1 pr-2">{tipo === 'servico' ? instaladoresDe(l).map(primeiroNome).join(' e ') || '—' : primeiroNome(l.criadoPor)}</td>
                {tipo !== 'orcamento' && <td className="py-1 pr-2">{l.pagamentos.map((p) => p.forma + (p.parcelas ? ` ${p.parcelas}x` : '')).join(' + ') || '—'}</td>}
                <td className="py-1 pr-2">{situacaoTexto(l)}</td>
                <td className={`py-1 text-right whitespace-nowrap ${cancelado ? 'line-through' : ''}`}>{dinheiro(totalLanc(l))}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-black font-bold">
            <td colSpan={tipo === 'servico' ? 8 : tipo === 'venda' ? 7 : 6} className="py-1.5 text-right">Total (sem cancelados)</td>
            <td className="py-1.5 text-right whitespace-nowrap">{dinheiro(soma)}</td>
          </tr>
        </tfoot>
      </table>
      {lista.length === 0 && <p className="py-6 text-center">Nenhum lançamento com esses filtros.</p>}
    </div>
  )
}
