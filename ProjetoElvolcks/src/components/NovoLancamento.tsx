import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { mensagemErro } from '../firebase'
import { codigo, useStore } from '../store'
import { FORMAS, type Forma, type Item, type Lancamento, type MaoDeObra, type TipoLanc } from '../types'
import { buscarProdutos, chaveDia, dinheiro, formatarTelefone, NOME_TIPO, normalizar, qtd, telefoneValido, totalLanc } from '../util'
import { Botao, Campo, InputDinheiro, inputCls, MAX_DESCRICAO, MAX_NOME_CLIENTE, MAX_TEXTO, Modal } from './ui'

const LIMITE_PARCELAS = 12 // limite ainda a definir com o dono

interface Pag {
  forma: Forma
  valor: number
  parcelas: number
  vencimento: string
}

export function NovoLancamento({ aoFechar, tipoInicial = 'servico', origem }: { aoFechar: () => void; tipoInicial?: TipoLanc; origem?: Lancamento }) {
  const [tipo, setTipo] = useState<TipoLanc>(origem ? 'servico' : tipoInicial)
  const tipos: TipoLanc[] = origem ? ['venda', 'servico'] : ['orcamento', 'venda', 'servico']

  return (
    <Modal aberto aoFechar={aoFechar} titulo={origem ? `Converter orçamento ${codigo(origem)}` : 'Novo lançamento'} largura="max-w-3xl">
      <div className="space-y-5">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1" role="tablist">
          {tipos.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tipo === t}
              onClick={() => setTipo(t)}
              className={`rounded-lg px-2 py-2 text-sm font-semibold transition ${tipo === t ? 'bg-white text-blue-800 shadow' : 'text-slate-600 hover:text-slate-900'}`}
            >
              {NOME_TIPO[t]}
            </button>
          ))}
        </div>
        <p className="-mt-2 text-xs text-slate-500">
          {tipo === 'orcamento' && 'Não mexe no estoque nem no caixa. Validade de 7 dias, sem reserva de peças.'}
          {tipo === 'venda' && 'Só peças. Baixa o estoque e lança no caixa na hora.'}
          {tipo === 'servico' && 'Peças + mão de obra. Baixa o estoque e lança no caixa ao salvar.'}
        </p>
        {/* Cada aba tem o seu próprio formulário: o que se digita numa não aparece nas outras */}
        {tipos.map((t) => (
          <div key={t} hidden={t !== tipo}>
            <Formulario tipo={t} origem={origem} aoFechar={aoFechar} />
          </div>
        ))}
      </div>
    </Modal>
  )
}

function Formulario({ tipo, origem, aoFechar }: { tipo: TipoLanc; origem?: Lancamento; aoFechar: () => void }) {
  const { colaboradores, clientes, lancar, avisar } = useStore()
  const [cliente, setCliente] = useState(origem?.cliente ?? '')
  const [telefone, setTelefone] = useState(origem?.telefone ?? '')
  const [focoCliente, setFocoCliente] = useState(false)
  const [veiculo, setVeiculo] = useState(origem?.veiculo ?? '')
  const [placa, setPlaca] = useState(origem?.placa ?? '')
  const [km, setKm] = useState(origem?.km ?? 0)
  const [data, setData] = useState(() => chaveDia(new Date()))
  const [descricao, setDescricao] = useState(origem?.descricao ?? '')
  const [itens, setItens] = useState<Item[]>(origem?.itens.map((i) => ({ ...i })) ?? [])
  // Orçamento usa só o valor da primeira; serviço pode ter duas, cada uma com instalador e comissão
  const [maos, setMaos] = useState<MaoDeObra[]>([{ valor: origem?.maoDeObra ?? 0, instaladorId: '', comissaoPct: 50 }])
  const mudarMao = (k: number, m: Partial<MaoDeObra>) => { setMaos((ms) => ms.map((x, j) => (j === k ? { ...x, ...m } : x))); setErro('') }
  const [desconto, setDesconto] = useState(origem?.desconto ?? 0)
  const [pags, setPags] = useState<Pag[]>([{ forma: 'PIX', valor: 0, parcelas: 2, vencimento: '' }])
  const [nfEmitida, setNfEmitida] = useState(false)
  const [nfNumero, setNfNumero] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  const mao = tipo === 'venda' ? 0 : tipo === 'orcamento' ? maos[0].valor : +maos.reduce((s, m) => s + m.valor, 0).toFixed(2)
  const total = totalLanc({ itens, maoDeObra: mao, desconto })
  const pecas = itens.reduce((s, i) => s + i.quantidade * i.preco, 0)
  // Com uma forma, ela recebe o total; com duas, a segunda recebe o que faltar
  const pagamentos = pags.length === 1 ? [{ ...pags[0], valor: total }] : [pags[0], { ...pags[1], valor: +(total - pags[0].valor).toFixed(2) }]

  // Clientes cadastrados com o nome (ou telefone) que está sendo digitado — escolher é opcional
  const clientesSugeridos = useMemo(() => {
    const b = normalizar(cliente)
    if (!focoCliente || !b) return []
    const digitos = cliente.replace(/\D/g, '')
    return clientes
      .filter((c) => !(c.nome === cliente && c.telefone === telefone))
      .filter((c) => normalizar(c.nome).includes(b) || (digitos.length >= 3 && c.telefone.replace(/\D/g, '').includes(digitos)))
      .sort((x, y) => Number(normalizar(y.nome).startsWith(b)) - Number(normalizar(x.nome).startsWith(b)) || x.nome.localeCompare(y.nome))
      .slice(0, 6)
  }, [cliente, telefone, clientes, focoCliente])

  const salvar = async () => {
    if (salvando) return
    if (!cliente.trim()) return setErro('Informe o nome do cliente.')
    if (!itens.length && !mao) return setErro('Adicione pelo menos uma peça ou a mão de obra.')
    const erroMaos = tipo === 'servico' && erroMaosDeObra(maos)
    if (erroMaos) return setErro(erroMaos)
    if (desconto > pecas + mao) return setErro('O desconto é maior que o total.')
    if (tipo !== 'orcamento' && pagamentos.some((p) => p.valor <= 0)) return setErro('Confira os valores do pagamento.')
    const prazos = tipo === 'orcamento' ? [] : pagamentos.filter((p) => p.forma === 'A prazo')
    if (prazos.length > 1) return setErro('Use "A prazo" em só uma das formas de pagamento.')
    if (prazos.some((p) => !p.vencimento)) return setErro('Escolha a data em que o cliente vai pagar.')
    if (prazos.some((p) => p.vencimento < chaveDia(new Date()))) return setErro('A data do pagamento a prazo não pode ser antes de hoje.')
    if (telefone && !telefoneValido(telefone)) return setErro('Confira o telefone (com DDD) ou deixe em branco.')
    const hoje = chaveDia(new Date())
    if (!data || data > hoje) return setErro('A data não pode ser depois de hoje.')
    // Dia escolhido no formulário com a hora de agora (lançar no dia seguinte o serviço feito ontem)
    const agora = new Date()
    const [a, m, d] = data.split('-').map(Number)
    const criadoEm = new Date(a, m - 1, d, agora.getHours(), agora.getMinutes(), agora.getSeconds()).toISOString()
    setSalvando(true)
    let novo
    try {
      novo = await lancar({
      criadoEm,
      tipo,
      cliente: cliente.trim(),
      telefone: telefone || undefined,
      veiculo: veiculo.trim(),
      placa: tipo !== 'venda' ? placa.trim() || undefined : undefined,
      km: tipo === 'servico' && km > 0 ? km : undefined,
      descricao: tipo !== 'venda' ? descricao.trim() || undefined : undefined,
      itens: itens.filter((i) => i.quantidade > 0),
      maoDeObra: mao,
      instaladorId: tipo === 'servico' ? maos[0].instaladorId : undefined,
      comissaoPct: tipo === 'servico' ? maos[0].comissaoPct : 0,
      maosDeObra: tipo === 'servico' ? maos : undefined,
      desconto,
      pagamentos: tipo === 'orcamento' ? [] : pagamentos.map((p) => ({ forma: p.forma, valor: p.valor, parcelas: p.forma === 'Crédito parcelado' ? p.parcelas : undefined, vencimento: p.forma === 'A prazo' ? p.vencimento : undefined })),
      nfEmitida: tipo !== 'orcamento' && nfEmitida,
      nfNumero: nfEmitida ? nfNumero : undefined,
      origemId: origem?.id,
      })
    } catch (e) {
      setSalvando(false)
      return setErro(`Não foi possível salvar: ${mensagemErro(e)}`)
    }
    const aPrazo = novo.pagamentos.some((p) => p.forma === 'A prazo')
    avisar(`${NOME_TIPO[tipo]} ${codigo(novo)} lançado${tipo === 'orcamento' ? '' : aPrazo ? ' — estoque atualizado; o valor a prazo entra no caixa quando for pago' : ' — estoque e caixa atualizados'}`)
    aoFechar()
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Cliente *">
          <div className="relative">
            <input
              className={inputCls}
              required
              maxLength={MAX_NOME_CLIENTE}
              autoComplete="off"
              value={cliente}
              onChange={(e) => { setCliente(e.target.value); setErro('') }}
              onFocus={() => setFocoCliente(true)}
              onBlur={() => setFocoCliente(false)}
              placeholder="Nome do cliente"
            />
            {clientesSugeridos.length > 0 && (
              <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                {clientesSugeridos.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      // mousedown evita que o campo perca o foco antes do clique
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => { setCliente(c.nome); setTelefone(c.telefone); setFocoCliente(false); setErro('') }}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-blue-50"
                    >
                      <span>{c.nome}</span>
                      <span className="shrink-0 text-xs text-slate-500 tabular-nums">{c.telefone}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Campo>
        <Campo rotulo="Telefone">
          <input type="tel" inputMode="numeric" className={inputCls} value={telefone} onChange={(e) => { setTelefone(formatarTelefone(e.target.value)); setErro('') }} placeholder="(66) 99999-9999" />
        </Campo>
        <Campo rotulo="Veículo">
          <input className={inputCls} maxLength={MAX_TEXTO} value={veiculo} onChange={(e) => setVeiculo(e.target.value)} placeholder="Ex.: Gol G5 2012 prata" />
        </Campo>
        {tipo !== 'venda' && (
          <Campo rotulo="Placa">
            <input className={`${inputCls} uppercase`} maxLength={8} value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} placeholder="Ex.: ABC1D23" />
          </Campo>
        )}
        {tipo === 'servico' && (
          <Campo rotulo="KM">
            <input type="number" min={0} inputMode="numeric" className={inputCls} value={km || ''} onChange={(e) => setKm(Math.max(0, Math.round(+e.target.value)))} placeholder="Quilometragem do veículo" />
          </Campo>
        )}
        <Campo rotulo="Data">
          <input type="date" className={inputCls} max={chaveDia(new Date())} value={data} onChange={(e) => { setData(e.target.value); setErro('') }} />
        </Campo>
      </div>

      <EditorPecas itens={itens} setItens={setItens} avisarEstoque={tipo !== 'orcamento'} />

      {tipo !== 'venda' && (
        <Campo rotulo="Descrição do serviço">
          <textarea
            className={`${inputCls} min-h-[72px] resize-y`}
            maxLength={MAX_DESCRICAO}
            value={descricao}
            onChange={(e) => setDescricao(e.target.value)}
            placeholder="Ex.: Instalação de módulo trazido pelo cliente, passagem de cabo e regulagem"
          />
          <span className="mt-0.5 block text-right text-xs text-slate-400 tabular-nums">{descricao.length}/{MAX_DESCRICAO}</span>
        </Campo>
      )}

      {tipo === 'orcamento' && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Mão de obra (R$)">
            <InputDinheiro vazioSeZero valor={maos[0].valor} aoMudar={(v) => mudarMao(0, { valor: v })} />
          </Campo>
        </div>
      )}

      {tipo === 'servico' && (
        <EditorMaosDeObra maos={maos} setMaos={(v) => { setMaos(v); setErro('') }} />
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Campo rotulo="Desconto (R$)">
          <InputDinheiro vazioSeZero valor={desconto} aoMudar={setDesconto} />
        </Campo>
        {tipo !== 'orcamento' && (
          <>
            <Campo rotulo="Nota fiscal">
              <label className="flex h-[38px] items-center gap-2 text-sm">
                <input type="checkbox" checked={nfEmitida} onChange={(e) => setNfEmitida(e.target.checked)} className="size-4 accent-blue-700" />
                Emitida (fora do sistema)
              </label>
            </Campo>
            {nfEmitida && (
              <Campo rotulo="Número da NF">
                <input className={inputCls} value={nfNumero} onChange={(e) => setNfNumero(e.target.value)} placeholder="Ex.: 4832" />
              </Campo>
            )}
          </>
        )}
      </div>

      {tipo !== 'orcamento' && (
        <div className="rounded-xl border border-slate-200 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Pagamento</span>
            {pags.length === 1 ? (
              <button className="text-sm font-semibold text-blue-700 hover:underline" onClick={() => setPags((p) => [{ ...p[0], valor: Math.round(total / 2) }, { forma: p[0].forma === 'PIX' ? 'Dinheiro' : 'PIX', valor: 0, parcelas: 2, vencimento: '' }])}>
                + Segunda forma
              </button>
            ) : (
              <button className="text-sm font-semibold text-slate-500 hover:underline" onClick={() => setPags((p) => [p[0]])}>Usar só uma forma</button>
            )}
          </div>
          <div className="space-y-3">
            {pagamentos.map((p, k) => (
              <div key={k} className="grid gap-2 sm:grid-cols-[1fr_9rem_10rem]">
                <select className={inputCls} value={p.forma} onChange={(e) => setPags((ps) => ps.map((x, j) => (j === k ? { ...x, forma: e.target.value as Forma } : x)))}>
                  {FORMAS.map((f) => <option key={f}>{f}</option>)}
                </select>
                <InputDinheiro
                  className={k === 0 && pags.length === 2 ? '' : 'bg-slate-50 text-slate-500'}
                  readOnly={!(k === 0 && pags.length === 2)}
                  valor={p.valor}
                  aoMudar={(v) => setPags((ps) => ps.map((x, j) => (j === 0 ? { ...x, valor: v } : x)))}
                />
                {p.forma === 'Crédito parcelado' ? (
                  <select className={inputCls} value={p.parcelas} onChange={(e) => setPags((ps) => ps.map((x, j) => (j === k ? { ...x, parcelas: +e.target.value } : x)))}>
                    {Array.from({ length: LIMITE_PARCELAS - 1 }, (_, i) => i + 2).map((n) => (
                      <option key={n} value={n}>{n}x de {dinheiro(p.valor / n)}</option>
                    ))}
                  </select>
                ) : p.forma === 'A prazo' ? (
                  <input
                    type="date"
                    title="Data em que o cliente vai pagar"
                    className={`${inputCls} ${!p.vencimento ? 'border-amber-400 bg-amber-50' : ''}`}
                    min={chaveDia(new Date())}
                    value={p.vencimento}
                    onChange={(e) => { setPags((ps) => ps.map((x, j) => (j === k ? { ...x, vencimento: e.target.value } : x))); setErro('') }}
                  />
                ) : <span />}
              </div>
            ))}
          </div>
          {pagamentos.some((p) => p.forma === 'A prazo') && (
            <p className="mt-2 text-xs text-amber-700">A prazo: escolha ao lado a data combinada. O valor só entra no caixa quando o pagamento for confirmado.</p>
          )}
        </div>
      )}

      <div className="rounded-xl bg-slate-50 p-4 text-sm">
        <Linha rotulo="Peças" valor={dinheiro(pecas)} />
        {tipo === 'orcamento' && <Linha rotulo="Mão de obra" valor={dinheiro(mao)} />}
        {tipo === 'servico' && maos.map((m, k) => <Linha key={k} rotulo={`Mão de obra${maos.length > 1 ? ` ${k + 1}` : ''}`} valor={dinheiro(m.valor)} />)}
        {desconto > 0 && <Linha rotulo="Desconto" valor={`− ${dinheiro(desconto)}`} />}
        {tipo === 'servico' && maos.map((m, k) => m.valor > 0 && (
          <Linha key={k} rotulo={`Comissão de ${colaboradores.find((c) => c.id === m.instaladorId)?.nome.split(' ')[0] ?? 'instalador'} (${m.comissaoPct}%)`} valor={dinheiro((m.valor * m.comissaoPct) / 100)} fraco />
        ))}
        <div className="mt-2 flex items-baseline justify-between border-t border-slate-200 pt-2">
          <span className="font-display text-lg font-semibold uppercase">Total</span>
          <span className="font-display text-3xl font-bold text-emerald-700 tabular-nums">{dinheiro(total)}</span>
        </div>
      </div>

      {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}

      <div className="flex justify-end gap-2 pb-1">
        <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
        <Botao onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : `Salvar ${NOME_TIPO[tipo].toLowerCase()}`}</Botao>
      </div>
    </div>
  )
}

/** O que falta preencher nas mãos de obra do serviço */
export const erroMaosDeObra = (maos: MaoDeObra[]) => {
  const k = maos.findIndex((m) => !m.instaladorId)
  if (k >= 0) return maos.length > 1 ? `Escolha o instalador da mão de obra ${k + 1}.` : 'Escolha o instalador.'
  if (maos.length > 1 && maos[1].valor <= 0) return 'Informe o valor da segunda mão de obra ou remova-a.'
  return null
}

/**
 * Mãos de obra do serviço (até duas), cada uma com instalador e comissão.
 * `manter`: instaladores já escolhidos que continuam na lista mesmo se desativados (edição).
 */
export function EditorMaosDeObra({ maos, setMaos, manter = [] }: { maos: MaoDeObra[]; setMaos: (m: MaoDeObra[]) => void; manter?: string[] }) {
  const { colaboradores } = useStore()
  const instaladores = colaboradores.filter((c) => (c.ativo && c.funcoes.includes('instala')) || manter.includes(c.id))
  const mudarMao = (k: number, m: Partial<MaoDeObra>) => setMaos(maos.map((x, j) => (j === k ? { ...x, ...m } : x)))

  return (
    <div className="space-y-2">
      {maos.map((m, k) => (
        <div key={k} className="grid items-end gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-[10rem_1fr_7rem_auto]">
          <Campo rotulo={maos.length > 1 ? `Mão de obra ${k + 1} (R$)` : 'Mão de obra (R$)'}>
            <InputDinheiro vazioSeZero valor={m.valor} aoMudar={(v) => mudarMao(k, { valor: v })} />
          </Campo>
          <Campo rotulo="Instalador">
            <select className={inputCls} value={m.instaladorId} onChange={(e) => mudarMao(k, { instaladorId: e.target.value })}>
              <option value="">Escolha…</option>
              {instaladores.map((c) => (
                <option key={c.id} value={c.id}>{c.nome}{!c.temLogin ? ' (sem login)' : ''}</option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Comissão (%)">
            <input type="number" min={0} max={100} className={inputCls} value={m.comissaoPct} onChange={(e) => mudarMao(k, { comissaoPct: +e.target.value })} />
          </Campo>
          {k > 0 ? (
            <button type="button" onClick={() => setMaos(maos.slice(0, 1))} className="mb-1.5 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Remover segunda mão de obra">✕</button>
          ) : <span className="hidden sm:block sm:w-6" />}
        </div>
      ))}
      {maos.length < 2 && (
        <button type="button" className="text-sm font-semibold text-blue-700 hover:underline" onClick={() => setMaos([...maos, { valor: 0, instaladorId: '', comissaoPct: 50 }])}>
          + Segunda mão de obra
        </button>
      )}
    </div>
  )
}

/**
 * Busca e tabela de peças (novo lançamento e edição).
 * `jaBaixado`: peças que este lançamento já tirou do estoque — contam como disponíveis no aviso de estoque.
 */
export function EditorPecas({ itens, setItens, avisarEstoque, jaBaixado = [] }: { itens: Item[]; setItens: Dispatch<SetStateAction<Item[]>>; avisarEstoque: boolean; jaBaixado?: Item[] }) {
  const { produtos, produto } = useStore()
  const [busca, setBusca] = useState('')

  const sugestoes = useMemo(() => {
    if (!busca.trim()) return []
    return buscarProdutos(produtos, busca).slice(0, 6)
  }, [busca, produtos])

  const addItem = (id: string) => {
    const p = produto(id)!
    setItens((is) => (is.some((i) => i.produtoId === id) ? is.map((i) => (i.produtoId === id ? { ...i, quantidade: i.quantidade + 1 } : i)) : [...is, { produtoId: id, quantidade: 1, preco: p.preco }]))
    setBusca('')
  }
  const mudarItem = (id: string, campo: 'quantidade' | 'preco', v: number) => setItens((is) => is.map((i) => (i.produtoId === id ? { ...i, [campo]: v } : i)))

  return (
    <div>
      <Campo rotulo="Peças">
        <div className="relative">
          <input className={inputCls} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar peça pelo nome…" />
          {sugestoes.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
              {sugestoes.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => addItem(p.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-blue-50">
                    <span>{p.codigo && <span className="text-xs text-slate-400 tabular-nums">#{p.codigo} </span>}{p.nome}{p.marca && <span className="text-slate-500"> · {p.marca}</span>}</span>
                    <span className="shrink-0 text-xs text-slate-500">
                      <span className={p.quantidade <= 1 ? 'font-semibold text-red-600' : ''}>{qtd(p.quantidade)} em estoque</span> · <span className="text-emerald-700">{dinheiro(p.preco)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Campo>
      {itens.length > 0 && (
        <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500 uppercase">
              <tr>
                <th className="px-3 py-2">Peça</th>
                <th className="w-24 px-2 py-2">Qtd.</th>
                <th className="w-32 px-2 py-2">Preço un.</th>
                <th className="px-3 py-2 text-right">Subtotal</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {itens.map((i) => {
                const p = produto(i.produtoId)
                const antes = jaBaixado.find((x) => x.produtoId === i.produtoId)?.quantidade ?? 0
                const fica = p ? p.quantidade + antes - i.quantidade : 0
                return (
                  <tr key={i.produtoId} className="border-t border-slate-100">
                    <td className="px-3 py-1.5">
                      {p?.nome ?? '(peça excluída)'}
                      {avisarEstoque && p && fica < 0 && <div className="text-xs text-red-600">Estoque vai ficar em {qtd(fica)}</div>}
                    </td>
                    <td className="px-2 py-1.5">
                      <input type="number" min={0} step="any" className={`${inputCls} py-1`} value={i.quantidade} onChange={(e) => mudarItem(i.produtoId, 'quantidade', +e.target.value)} />
                    </td>
                    <td className="px-2 py-1.5">
                      <InputDinheiro className="py-1" valor={i.preco} aoMudar={(v) => mudarItem(i.produtoId, 'preco', v)} />
                    </td>
                    <td className="px-3 py-1.5 text-right text-emerald-700 tabular-nums">{dinheiro(i.quantidade * i.preco)}</td>
                    <td className="pr-2">
                      <button type="button" onClick={() => setItens((is) => is.filter((x) => x.produtoId !== i.produtoId))} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Remover">✕</button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Linha({ rotulo, valor, fraco }: { rotulo: string; valor: string; fraco?: boolean }) {
  return (
    <div className={`flex justify-between py-0.5 ${fraco ? 'text-slate-500' : ''}`}>
      <span>{rotulo}</span>
      <span className="tabular-nums">{valor}</span>
    </div>
  )
}
