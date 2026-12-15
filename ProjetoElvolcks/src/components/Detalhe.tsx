import { useRef, useState, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { codigo, useStore } from '../store'
import { FORMAS_CAIXA, type Forma, type Item, type Lancamento, type MaoDeObra, type Pagamento } from '../types'
import { baixarPdf } from '../pdf'
import { chaveDia, dataCurta, dataDia, dataHora, dinheiro, formatarTelefone, instaladoresDe, LOJA, maosDeObra, NOME_TIPO, orcamentoVencido, pagamentoAtrasado, pagamentoPendente, pagamentoPrazo, qtd, subtotalPecas, telefoneValido, totalLanc, validadeOrcamento } from '../util'
import { EditorMaosDeObra, EditorPecas, erroMaosDeObra, NovoLancamento } from './NovoLancamento'
import { Botao, Cadeado, Campo, InputDinheiro, inputCls, Logo, MAX_DESCRICAO, MAX_NOME_CLIENTE, MAX_TEXTO, Modal, SeloSituacao } from './ui'

export function Detalhe({ id, aoFechar }: { id: string; aoFechar: () => void }) {
  const { lancamentos, alteracoes, colaborador, produto, isAdmin, avisoAdmin, cancelar, editar, confirmarPagamento, avisar } = useStore()
  const l = lancamentos.find((x) => x.id === id)
  const [modo, setModo] = useState<'ver' | 'editar' | 'cancelar' | 'converter' | 'receber'>('ver')
  const [recebidoCom, setRecebidoCom] = useState<Forma>('PIX')
  const [pagoNoDia, setPagoNoDia] = useState(() => chaveDia(new Date()))
  const [ed, setEd] = useState(() => ({ cliente: l?.cliente ?? '', telefone: l?.telefone ?? '', veiculo: l?.veiculo ?? '', placa: l?.placa ?? '', km: l?.km ?? 0, descricao: l?.descricao ?? '', desconto: l?.desconto ?? 0, nfEmitida: l?.nfEmitida ?? false, nfNumero: l?.nfNumero ?? '' }))
  const [itensEd, setItensEd] = useState<Item[]>(() => l?.itens.map((i) => ({ ...i })) ?? [])
  const [maosEd, setMaosEd] = useState<MaoDeObra[]>(() => (l ? maosParaEditar(l) : []))
  const [erroEd, setErroEd] = useState('')
  const [gerando, setGerando] = useState(false)
  const impresso = useRef<HTMLDivElement>(null)
  if (!l) return null

  const historico = alteracoes.filter((a) => a.lancamentoId === l.id)
  const origem = l.origemId ? lancamentos.find((x) => x.id === l.origemId) : undefined
  const destino = l.convertidoEmId ? lancamentos.find((x) => x.id === l.convertidoEmId) : undefined
  const ativo = l.situacao === 'ativo'
  const prazo = pagamentoPrazo(l)
  const pendente = pagamentoPendente(l)
  const atrasado = pagamentoAtrasado(l)

  if (modo === 'converter') return <NovoLancamento origem={l} aoFechar={aoFechar} />

  const salvarEdicao = () => {
    if (!ed.cliente.trim()) return setErroEd('Informe o nome do cliente.')
    const mudou: string[] = []
    if (ed.cliente !== l.cliente) mudou.push(`Cliente: "${l.cliente}" → "${ed.cliente}"`)
    if (ed.telefone && !telefoneValido(ed.telefone)) return setErroEd('Confira o telefone (com DDD) ou deixe em branco.')
    if (ed.telefone !== (l.telefone ?? '')) mudou.push(`Telefone: "${l.telefone || '—'}" → "${ed.telefone || '—'}"`)
    if (ed.veiculo !== l.veiculo) mudou.push(`Veículo: "${l.veiculo || '—'}" → "${ed.veiculo || '—'}"`)
    if (ed.placa.trim() !== (l.placa ?? '')) mudou.push(`Placa: "${l.placa || '—'}" → "${ed.placa.trim() || '—'}"`)
    if (ed.km !== (l.km ?? 0)) mudou.push(`KM: ${l.km ? qtd(l.km) : '—'} → ${ed.km ? qtd(ed.km) : '—'}`)
    if (ed.descricao.trim() !== (l.descricao ?? '')) mudou.push(`Descrição do serviço: "${l.descricao || '—'}" → "${ed.descricao.trim() || '—'}"`)
    if (ed.desconto !== l.desconto) mudou.push(`Desconto: ${dinheiro(l.desconto)} → ${dinheiro(ed.desconto)}`)
    if (ed.nfEmitida !== l.nfEmitida || (ed.nfNumero || '') !== (l.nfNumero || '')) mudou.push(`NF: ${l.nfEmitida ? `nº ${l.nfNumero}` : 'não emitida'} → ${ed.nfEmitida ? `nº ${ed.nfNumero}` : 'não emitida'}`)

    const itens = itensEd.filter((i) => i.quantidade > 0)
    const mudouPecas = mudancasPecas(l.itens, itens, (id) => produto(id)?.nome ?? '(peça excluída)')
    mudou.push(...mudouPecas)

    // Mão de obra: no serviço cada uma tem instalador e comissão; no orçamento é só o valor
    const maoDeObra = somaMaos(maosEd)
    const erroMaos = l.tipo === 'servico' && erroMaosDeObra(maosEd)
    if (erroMaos) return setErroEd(erroMaos)
    const textoMaos = (ms: MaoDeObra[]) => ms.map((m) => `${dinheiro(m.valor)}${l.tipo === 'servico' ? ` (${colaborador(m.instaladorId)?.nome.split(' ')[0] ?? '—'} ${m.comissaoPct}%)` : ''}`).join(' + ')
    const antesMaos = textoMaos(maosParaEditar(l))
    const mudouMaos = l.tipo !== 'venda' && antesMaos !== textoMaos(maosEd)
    if (mudouMaos) mudou.push(`Mão de obra: ${antesMaos} → ${textoMaos(maosEd)}`)

    if (!itens.length && !maoDeObra) return setErroEd('Deixe pelo menos uma peça (ou a mão de obra).')
    if (ed.desconto > subtotalPecas({ itens }) + maoDeObra) return setErroEd('O desconto é maior que o total.')

    // Total mudou numa venda/serviço: o pagamento acompanha para o caixa continuar batendo
    const total = totalLanc({ itens, maoDeObra, desconto: ed.desconto })
    let pagamentos: Pagamento[] | undefined
    if (l.tipo !== 'orcamento' && total !== totalLanc(l)) {
      const ajuste = ajustarPagamentos(l.pagamentos, total)
      if (typeof ajuste === 'string') return setErroEd(ajuste)
      pagamentos = ajuste
      mudou.push(`Total: ${dinheiro(totalLanc(l))} → ${dinheiro(total)}`)
    }

    if (!mudou.length) return setModo('ver')
    const { placa, km, ...resto } = ed
    const doVeiculo = l.tipo === 'servico' ? { placa: placa.trim() || undefined, km: km || undefined } : l.tipo === 'orcamento' ? { placa: placa.trim() || undefined } : {}
    editar(l.id, {
      ...resto, ...doVeiculo, telefone: ed.telefone || undefined, descricao: ed.descricao.trim() || undefined, nfNumero: ed.nfEmitida ? ed.nfNumero : undefined,
      ...(mudouPecas.length && { itens }), ...(pagamentos && { pagamentos }),
      ...(mudouMaos && (l.tipo === 'servico'
        ? { maoDeObra, instaladorId: maosEd[0].instaladorId, comissaoPct: maosEd[0].comissaoPct, maosDeObra: maosEd }
        : { maoDeObra })),
    }, mudou.join('; '))
    setModo('ver')
  }

  const abrirEdicao = () => {
    setItensEd(l.itens.map((i) => ({ ...i })))
    setMaosEd(maosParaEditar(l))
    setErroEd('')
    setModo('editar')
  }

  const baixar = async () => {
    if (!impresso.current) return
    const nome = `${codigo(l)} - ${l.cliente}.pdf`.replace(/[\\/:*?"<>|]/g, '-')
    setGerando(true)
    try {
      await baixarPdf(impresso.current, nome)
    } catch {
      avisar('Não foi possível gerar o PDF. Tente imprimir e salvar como PDF.', 'erro')
    } finally {
      setGerando(false)
    }
  }

  const restrito = (acao: () => void) => () => (isAdmin ? acao() : avisoAdmin())

  return (
    <>
      <Modal aberto aoFechar={aoFechar} titulo={<span className="flex items-center gap-3">{NOME_TIPO[l.tipo]} {codigo(l)} <SeloSituacao l={l} /></span>}>
        <div className="space-y-4 text-sm">
          {modo === 'editar' ? (
            <div className="grid gap-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3 sm:grid-cols-2">
              <Campo rotulo="Cliente"><input className={inputCls} maxLength={MAX_NOME_CLIENTE} value={ed.cliente} onChange={(e) => { setEd({ ...ed, cliente: e.target.value }); setErroEd('') }} /></Campo>
              <Campo rotulo="Telefone"><input type="tel" inputMode="numeric" className={inputCls} value={ed.telefone} onChange={(e) => setEd({ ...ed, telefone: formatarTelefone(e.target.value) })} placeholder="(66) 99999-9999" /></Campo>
              <Campo rotulo="Veículo"><input className={inputCls} maxLength={MAX_TEXTO} value={ed.veiculo} onChange={(e) => setEd({ ...ed, veiculo: e.target.value })} /></Campo>
              {l.tipo !== 'venda' && <Campo rotulo="Placa"><input className={`${inputCls} uppercase`} maxLength={8} value={ed.placa} onChange={(e) => setEd({ ...ed, placa: e.target.value.toUpperCase() })} /></Campo>}
              {l.tipo === 'servico' && <Campo rotulo="KM"><input type="number" min={0} inputMode="numeric" className={inputCls} value={ed.km || ''} onChange={(e) => setEd({ ...ed, km: Math.max(0, Math.round(+e.target.value)) })} /></Campo>}
              {l.tipo !== 'venda' && (
                <Campo rotulo="Descrição do serviço" className="sm:col-span-2">
                  <textarea className={`${inputCls} min-h-[72px] resize-y`} maxLength={MAX_DESCRICAO} value={ed.descricao} onChange={(e) => setEd({ ...ed, descricao: e.target.value })} />
                </Campo>
              )}
              <Campo rotulo="Desconto (R$)"><InputDinheiro valor={ed.desconto} aoMudar={(v) => setEd({ ...ed, desconto: v })} /></Campo>
              {l.tipo !== 'orcamento' && (
                <Campo rotulo="Nota fiscal">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" className="size-4 accent-blue-700" checked={ed.nfEmitida} onChange={(e) => setEd({ ...ed, nfEmitida: e.target.checked })} />
                    <input className={inputCls} disabled={!ed.nfEmitida} value={ed.nfNumero} onChange={(e) => setEd({ ...ed, nfNumero: e.target.value })} placeholder="Número" />
                  </div>
                </Campo>
              )}
              <div className="sm:col-span-2">
                <EditorPecas itens={itensEd} setItens={(v) => { setItensEd(v); setErroEd('') }} avisarEstoque={l.tipo !== 'orcamento'} jaBaixado={l.tipo !== 'orcamento' ? l.itens : []} />
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs text-slate-500">{l.tipo !== 'orcamento' && 'Ao salvar, o estoque é corrigido pela diferença e o pagamento acompanha o novo total.'}</span>
                  <span className="font-semibold">Total: <span className="text-emerald-700 tabular-nums">{dinheiro(totalLanc({ itens: itensEd, maoDeObra: somaMaos(maosEd), desconto: ed.desconto }))}</span></span>
                </div>
              </div>
              {l.tipo === 'servico' && (
                <div className="sm:col-span-2">
                  <EditorMaosDeObra maos={maosEd} setMaos={(v) => { setMaosEd(v); setErroEd('') }} manter={instaladoresDe(l)} />
                </div>
              )}
              {l.tipo === 'orcamento' && (
                <Campo rotulo="Mão de obra (R$)"><InputDinheiro valor={maosEd[0]?.valor ?? 0} aoMudar={(v) => { setMaosEd([{ valor: v, instaladorId: '', comissaoPct: 0 }]); setErroEd('') }} /></Campo>
              )}
              {erroEd && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2">{erroEd}</p>}
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Botao variante="secundario" onClick={() => setModo('ver')}>Voltar</Botao>
                <Botao onClick={salvarEdicao}>Salvar alteração</Botao>
              </div>
            </div>
          ) : (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
              <Info rotulo="Cliente" valor={l.cliente} />
              <Info rotulo="Telefone" valor={l.telefone || '—'} />
              <Info rotulo="Veículo" valor={l.veiculo || '—'} />
              {l.tipo !== 'venda' && <Info rotulo="Placa" valor={l.placa || '—'} />}
              {l.tipo === 'servico' && <Info rotulo="KM" valor={l.km ? `${qtd(l.km)} km` : '—'} />}
              <Info rotulo={l.tipo === 'servico' ? 'Data do serviço' : l.tipo === 'venda' ? 'Data da venda' : 'Lançado em'} valor={dataHora(l.criadoEm)} />
              <Info rotulo="Lançado por" valor={colaborador(l.criadoPor)?.nome ?? '—'} />
              {l.tipo === 'servico' && <Info rotulo={instaladoresDe(l).length > 1 ? 'Instaladores' : 'Instalador'} valor={instaladoresDe(l).map((c) => colaborador(c)?.nome).join(' e ') || '—'} />}
              {l.tipo === 'orcamento' && <Info rotulo="Válido até" valor={dataCurta(validadeOrcamento(l))} destaque={orcamentoVencido(l)} />}
              {l.tipo !== 'orcamento' && <Info rotulo="Nota fiscal" valor={l.nfEmitida ? `Emitida · nº ${l.nfNumero}` : 'Não emitida'} />}
              {origem && <Info rotulo="Origem" valor={`Orçamento ${codigo(origem)}`} />}
              {destino && <Info rotulo="Convertido em" valor={`${NOME_TIPO[destino.tipo]} ${codigo(destino)}`} />}
              {l.descricao && (
                <div className="col-span-2 sm:col-span-3">
                  <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Descrição do serviço</dt>
                  <dd className="whitespace-pre-line text-slate-800">{l.descricao}</dd>
                </div>
              )}
            </dl>
          )}

          {modo !== 'editar' && <ItensTabela l={l} />}

          {prazo && l.situacao !== 'cancelado' && (
            <div className={`rounded-xl border-2 p-3 ${atrasado ? 'border-red-400 bg-red-50' : pendente ? 'border-amber-400 bg-amber-50' : 'border-emerald-300 bg-emerald-50'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className={`font-display text-base font-bold uppercase ${atrasado ? 'text-red-800' : pendente ? 'text-amber-900' : 'text-emerald-800'}`}>
                    {atrasado ? '⚠ Pagamento atrasado' : pendente ? '⏳ Pagamento pendente' : '✓ Pago'}
                  </div>
                  <dl className="mt-1 grid grid-cols-2 gap-x-6 gap-y-1">
                    <Info rotulo={l.tipo === 'servico' ? 'Serviço realizado em' : 'Venda feita em'} valor={dataCurta(l.criadoEm)} />
                    <Info rotulo="Pagamento combinado para" valor={prazo.vencimento ? dataDia(prazo.vencimento) : '—'} destaque={atrasado} />
                    <Info rotulo="Valor a prazo" valor={dinheiro(prazo.valor)} />
                    {prazo.pagoEm && <Info rotulo="Pago em" valor={`${dataCurta(prazo.pagoEm)} · ${prazo.recebidoCom ?? ''}`} />}
                    {prazo.recebidoPor && <Info rotulo="Confirmado por" valor={colaborador(prazo.recebidoPor)?.nome ?? '—'} />}
                  </dl>
                </div>
                {pendente && modo === 'ver' && (
                  <Botao className="bg-emerald-700 hover:bg-emerald-800" onClick={restrito(() => { setPagoNoDia(chaveDia(new Date())); setModo('receber') })}>{!isAdmin && <Cadeado />} Confirmar pagamento</Botao>
                )}
              </div>
              {modo === 'receber' && (
                <div className="mt-3 flex flex-wrap items-end justify-end gap-2 border-t border-amber-300 pt-3">
                  <Campo rotulo="Como o cliente pagou?">
                    <select className={inputCls} value={recebidoCom} onChange={(e) => setRecebidoCom(e.target.value as Forma)}>
                      {FORMAS_CAIXA.map((f) => <option key={f}>{f}</option>)}
                    </select>
                  </Campo>
                  <Campo rotulo="Dia em que o cliente pagou">
                    <input type="date" className={inputCls} min={chaveDia(l.criadoEm)} max={chaveDia(new Date())} value={pagoNoDia} onChange={(e) => setPagoNoDia(e.target.value)} />
                  </Campo>
                  <Botao variante="secundario" onClick={() => setModo('ver')}>Voltar</Botao>
                  <Botao
                    className="bg-emerald-700 hover:bg-emerald-800"
                    disabled={!pagoNoDia || pagoNoDia > chaveDia(new Date()) || pagoNoDia < chaveDia(l.criadoEm)}
                    onClick={() => { confirmarPagamento(l.id, recebidoCom, pagoNoDia); setModo('ver') }}
                  >
                    Confirmar {dinheiro(prazo.valor)} recebido {pagoNoDia === chaveDia(new Date()) ? 'hoje' : `em ${dataDia(pagoNoDia)}`}
                  </Botao>
                </div>
              )}
            </div>
          )}

          {l.pagamentos.length > 0 && (
            <div>
              <h3 className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">Pagamento</h3>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {l.pagamentos.map((p, k) => (
                  <li key={k} className="flex justify-between px-3 py-2">
                    <span>{p.forma}{p.parcelas ? ` · ${p.parcelas}x de ${dinheiro(p.valor / p.parcelas)}` : ''}{p.vencimento ? ` · pagar até ${dataDia(p.vencimento)}${p.pagoEm ? ` (pago em ${dataCurta(p.pagoEm)})` : ''}` : ''}</span>
                    <span className="text-emerald-700 tabular-nums">{dinheiro(p.valor)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {historico.length > 0 && (
            <div>
              <h3 className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase">Histórico de alterações</h3>
              <ul className="space-y-1.5">
                {historico.map((a) => (
                  <li key={a.id} className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                    <span className="font-semibold">{colaborador(a.colaboradorId)?.nome}</span> · {dataHora(a.data)}
                    <div>{a.descricao}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {modo === 'cancelar' ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3">
              <p className="font-semibold text-red-800">Cancelar {codigo(l)}?</p>
              <p className="text-red-700">{l.tipo === 'orcamento' ? 'O orçamento fica marcado como cancelado.' : `As peças voltam ao estoque e ${dinheiro(totalLanc(l))} sai do caixa.`}</p>
              <div className="mt-3 flex justify-end gap-2">
                <Botao variante="secundario" onClick={() => setModo('ver')}>Voltar</Botao>
                <Botao className="bg-red-700 hover:bg-red-800" onClick={() => { cancelar(l.id); setModo('ver') }}>Confirmar cancelamento</Botao>
              </div>
            </div>
          ) : modo === 'ver' && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
              <Botao variante="secundario" onClick={() => window.print()}>Imprimir (A4)</Botao>
              <Botao variante="secundario" onClick={baixar} disabled={gerando}>{gerando ? 'Gerando PDF…' : 'Baixar PDF'}</Botao>
              {ativo && <Botao variante="perigo" onClick={restrito(() => setModo('cancelar'))}>{!isAdmin && <Cadeado />} Cancelar</Botao>}
              {l.situacao !== 'cancelado' && <Botao variante="secundario" onClick={restrito(abrirEdicao)}>{!isAdmin && <Cadeado />} Editar</Botao>}
              {l.tipo === 'orcamento' && ativo && <Botao onClick={() => setModo('converter')}>Converter em venda/serviço</Botao>}
            </div>
          )}
        </div>
      </Modal>
      {createPortal(
        <DocumentoImpresso
          ref={impresso}
          l={l}
          produtoNome={(id) => produto(id)?.nome ?? ''}
          vendedor={colaborador(l.criadoPor)?.nome ?? ''}
          instaladores={instaladoresDe(l).map((c) => colaborador(c)?.nome ?? '')}
        />,
        document.body,
      )}
    </>
  )
}

/** Mãos de obra do lançamento para o formulário de edição (venda não tem) */
const maosParaEditar = (l: Lancamento): MaoDeObra[] =>
  l.tipo === 'servico' ? maosDeObra(l).map((m) => ({ ...m })) : l.tipo === 'orcamento' ? [{ valor: l.maoDeObra, instaladorId: '', comissaoPct: 0 }] : []

const somaMaos = (ms: MaoDeObra[]) => +ms.reduce((s, m) => s + m.valor, 0).toFixed(2)

/** O que mudou nas peças, em texto para o histórico */
function mudancasPecas(antes: Item[], depois: Item[], nome: (id: string) => string) {
  const r: string[] = []
  for (const a of antes) {
    const d = depois.find((x) => x.produtoId === a.produtoId)
    if (!d) r.push(`Peça removida: ${nome(a.produtoId)} (${qtd(a.quantidade)})`)
    else {
      if (d.quantidade !== a.quantidade) r.push(`${nome(a.produtoId)}: qtd. ${qtd(a.quantidade)} → ${qtd(d.quantidade)}`)
      if (d.preco !== a.preco) r.push(`${nome(a.produtoId)}: preço ${dinheiro(a.preco)} → ${dinheiro(d.preco)}`)
    }
  }
  for (const d of depois) if (!antes.some((a) => a.produtoId === d.produtoId)) r.push(`Peça adicionada: ${nome(d.produtoId)} (${qtd(d.quantidade)} × ${dinheiro(d.preco)})`)
  return r
}

/**
 * Leva a diferença do total para o "A prazo" ainda não recebido ou, sem ele, para a última forma
 * de pagamento (um "A prazo" já recebido fica como está). Devolve a mensagem de erro se não der.
 */
function ajustarPagamentos(pagamentos: Pagamento[], total: number): Pagamento[] | string {
  const pendente = pagamentos.findIndex((p) => p.forma === 'A prazo' && !p.pagoEm)
  const k = pendente >= 0 ? pendente : pagamentos.findLastIndex((p) => !(p.forma === 'A prazo' && p.pagoEm))
  if (k < 0) return 'O pagamento a prazo já foi recebido: não dá para mudar o total deste lançamento.'
  const outros = pagamentos.reduce((s, p, j) => (j === k ? s : s + p.valor), 0)
  const valor = +(total - outros).toFixed(2)
  if (valor <= 0) return `Com o novo total (${dinheiro(total)}), o pagamento em ${pagamentos[k].forma} ficaria sem valor. Ajuste o desconto ou as peças.`
  return pagamentos.map((p, j) => (j === k ? { ...p, valor } : p))
}

function Info({ rotulo, valor, destaque }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{rotulo}</dt>
      <dd className={destaque ? 'font-semibold text-red-600' : 'text-slate-800'}>{valor}</dd>
    </div>
  )
}

function ItensTabela({ l }: { l: Lancamento }) {
  const { produto, colaborador } = useStore()
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
          <tr><th className="px-3 py-2">Peça</th><th className="px-3 py-2 text-right">Qtd.</th><th className="px-3 py-2 text-right">Preço</th><th className="px-3 py-2 text-right">Subtotal</th></tr>
        </thead>
        <tbody>
          {l.itens.map((i) => (
            <tr key={i.produtoId} className="border-t border-slate-100">
              <td className="px-3 py-1.5">{produto(i.produtoId)?.nome}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{qtd(i.quantidade)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{dinheiro(i.preco)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{dinheiro(i.quantidade * i.preco)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50/60">
          <Rodape rotulo="Peças" valor={dinheiro(subtotalPecas(l))} />
          {l.tipo !== 'servico' && l.maoDeObra > 0 && <Rodape rotulo="Mão de obra" valor={dinheiro(l.maoDeObra)} />}
          {l.tipo === 'servico' && maosDeObra(l).filter((m) => m.valor > 0).map((m, k) => (
            <Rodape key={k} rotulo={`Mão de obra (${colaborador(m.instaladorId)?.nome.split(' ')[0] ?? '—'})`} valor={dinheiro(m.valor)} />
          ))}
          {l.tipo === 'servico' && maosDeObra(l).filter((m) => m.valor > 0).map((m, k) => (
            <Rodape key={`c${k}`} rotulo={`Comissão de ${colaborador(m.instaladorId)?.nome.split(' ')[0] ?? '—'} (${m.comissaoPct}%)${pagamentoPendente(l) ? ' — conta quando o pagamento for confirmado' : ''}`} valor={dinheiro((m.valor * m.comissaoPct) / 100)} fraco />
          ))}
          {l.desconto > 0 && <Rodape rotulo="Desconto" valor={`− ${dinheiro(l.desconto)}`} />}
          <tr>
            <td colSpan={3} className="px-3 py-2 text-right font-display text-base font-semibold uppercase">Total</td>
            <td className="px-3 py-2 text-right font-display text-xl font-bold text-emerald-700 tabular-nums">{dinheiro(totalLanc(l))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function Rodape({ rotulo, valor, fraco }: { rotulo: string; valor: string; fraco?: boolean }) {
  return (
    <tr className={fraco ? 'text-slate-500' : ''}>
      <td colSpan={3} className="px-3 py-1 text-right">{rotulo}</td>
      <td className="px-3 py-1 text-right tabular-nums">{valor}</td>
    </tr>
  )
}

function DocumentoImpresso({ l, produtoNome, vendedor, instaladores, ref }: { l: Lancamento; produtoNome: (id: string) => string; vendedor: string; instaladores: string[]; ref?: Ref<HTMLDivElement> }) {
  const orc = l.tipo === 'orcamento'
  return (
    <div ref={ref} className="documento-impresso hidden bg-white text-[11pt] text-black print:block">
      <header className="flex items-center gap-5 border-b-2 border-black pb-4">
        <Logo size={96} />
        <div className="flex-1">
          <div className="font-marca text-2xl leading-tight font-bold uppercase">{LOJA.nome}</div>
          <div>{LOJA.razaoSocial} · {LOJA.cnpj}</div>
          <div>{LOJA.endereco} · {LOJA.cep}</div>
          <div>WhatsApp {LOJA.whatsapp} · Telefone {LOJA.telefone}</div>
        </div>
        <div className="text-right">
          <div className="font-display text-2xl font-bold uppercase">{NOME_TIPO[l.tipo]}</div>
          <div className="text-lg">{codigo(l)}</div>
          {l.situacao === 'cancelado' && <div className="font-bold text-red-700 uppercase">Cancelado</div>}
        </div>
      </header>
      <div className="my-4 grid grid-cols-2 gap-1">
        <div><b>Cliente:</b> {l.cliente}</div>
        <div><b>Data:</b> {dataCurta(l.criadoEm)}</div>
        {l.telefone && <div><b>Telefone:</b> {l.telefone}</div>}
        <div><b>Veículo:</b> {l.veiculo || '—'}</div>
        {l.placa && <div><b>Placa:</b> {l.placa}</div>}
        {!!l.km && <div><b>KM:</b> {qtd(l.km)} km</div>}
        {orc && <div><b>Válido até:</b> {dataCurta(validadeOrcamento(l))} (7 dias)</div>}
        <div><b>Atendente:</b> {vendedor}</div>
        {l.tipo === 'servico' && instaladores.length > 0 && <div><b>{instaladores.length > 1 ? 'Instaladores' : 'Instalador'}:</b> {instaladores.join(' e ')}</div>}
        {!orc && l.nfEmitida && <div><b>Nota fiscal:</b> nº {l.nfNumero}</div>}
      </div>
      {l.descricao && (
        <div className="mb-4 rounded border border-slate-300 px-3 py-2">
          <b>Descrição do serviço:</b>
          <div className="whitespace-pre-line">{l.descricao}</div>
        </div>
      )}
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y border-black text-left">
            <th className="py-1.5">Descrição</th><th className="py-1.5 text-right">Qtd.</th><th className="py-1.5 text-right">Valor un.</th><th className="py-1.5 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {l.itens.map((i) => (
            <tr key={i.produtoId} className="border-b border-slate-300">
              <td className="py-1.5">{produtoNome(i.produtoId)}</td>
              <td className="py-1.5 text-right">{qtd(i.quantidade)}</td>
              <td className="py-1.5 text-right">{dinheiro(i.preco)}</td>
              <td className="py-1.5 text-right">{dinheiro(i.quantidade * i.preco)}</td>
            </tr>
          ))}
          {(l.tipo === 'servico' ? maosDeObra(l) : [{ valor: l.maoDeObra }]).filter((m) => m.valor > 0).map((m, k) => (
            <tr key={`m${k}`} className="border-b border-slate-300"><td className="py-1.5">Mão de obra / instalação</td><td /><td /><td className="py-1.5 text-right">{dinheiro(m.valor)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 ml-auto w-64 space-y-1">
        {l.desconto > 0 && <div className="flex justify-between"><span>Desconto</span><span>− {dinheiro(l.desconto)}</span></div>}
        <div className="flex justify-between border-t-2 border-black pt-1 text-lg font-bold"><span>TOTAL</span><span>{dinheiro(totalLanc(l))}</span></div>
      </div>
      {l.pagamentos.length > 0 && (
        <div className="mt-4 w-80">
          <b>Pagamento</b>
          {l.pagamentos.map((p, k) => (
            <div key={k} className="flex justify-between border-b border-slate-300 py-1">
              <span>{p.forma}{p.parcelas ? ` · ${p.parcelas}x de ${dinheiro(p.valor / p.parcelas)}` : ''}{p.vencimento ? ` · pagar até ${dataDia(p.vencimento)}${p.pagoEm ? ` (pago em ${dataCurta(p.pagoEm)})` : ''}` : ''}</span>
              <span>{dinheiro(p.valor)}</span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-10 text-sm">
        {orc ? 'Orçamento sem reserva de peças. Valores sujeitos à disponibilidade em estoque.' : 'Obrigado pela preferência! Este documento não substitui a nota fiscal.'}
      </p>
      <div className="mt-16 grid break-inside-avoid grid-cols-2 items-start gap-12 text-center">
        <div>
          <div className="border-t border-black pt-1">Assinatura do vendedor</div>
          <img src="/emblema-elvolcks-13anos.svg" alt="Elvolcks Auto Som — 13 anos" width={110} height={129} className="mx-auto mt-4" />
        </div>
        <div className="border-t border-black pt-1">Assinatura do cliente</div>
      </div>
    </div>
  )
}
