import { useState } from 'react'
import { Botao, Cadeado, Campo, inputCls, Modal, Painel, Selo, Titulo, Vazio } from '../components/ui'
import { useStore } from '../store'
import type { Produto, TipoMov } from '../types'
import { buscarProdutos, dataHora, dinheiro, produtoComMesmoNome, qtd } from '../util'

const NOME_MOV: Record<TipoMov, { t: string; cor: 'verde' | 'azul' | 'cinza' | 'ambar' | 'vermelho' }> = {
  entrada: { t: 'Entrada', cor: 'verde' },
  ajuste: { t: 'Correção', cor: 'ambar' },
  venda: { t: 'Venda', cor: 'azul' },
  servico: { t: 'Serviço', cor: 'azul' },
  cancelamento: { t: 'Cancelamento', cor: 'vermelho' },
}

export function Estoque() {
  const { produtos, movimentacoes, produto, colaborador } = useStore()
  const [aba, setAba] = useState<'produtos' | 'historico'>('produtos')
  const [busca, setBusca] = useState('')
  const [soBaixo, setSoBaixo] = useState(false)
  const [soSemCusto, setSoSemCusto] = useState(false)
  const [mexendo, setMexendo] = useState<{ p: Produto; tipo: 'entrada' | 'ajuste' } | null>(null)
  const [novo, setNovo] = useState(false)

  const lista = buscarProdutos(produtos, busca).filter((p) => (!soBaixo || p.quantidade <= 1) && (!soSemCusto || !p.custo))

  // Valor parado na prateleira (quantidade negativa não conta)
  const emEstoque = produtos.filter((p) => p.quantidade > 0)
  const valorCusto = emEstoque.reduce((s, p) => s + p.quantidade * (p.custo ?? 0), 0)
  const valorVenda = emEstoque.reduce((s, p) => s + p.quantidade * p.preco, 0)
  const semCusto = emEstoque.filter((p) => !p.custo).length
  const unidades = emEstoque.reduce((s, p) => s + p.quantidade, 0)

  return (
    <>
      <Titulo acao={<Botao onClick={() => setNovo(true)}>+ Novo produto</Botao>}>Estoque</Titulo>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Painel>
          <div className="p-4">
            <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Mercadorias pelo preço de custo</div>
            <div className="mt-1 font-display text-3xl font-bold text-slate-800 tabular-nums">{dinheiro(valorCusto)}</div>
            <div className={`text-xs ${semCusto ? 'text-amber-700' : 'text-slate-500'}`}>
              {semCusto ? `${semCusto} ${semCusto === 1 ? 'produto sem' : 'produtos sem'} preço de custo ${semCusto === 1 ? 'ficou' : 'ficaram'} de fora` : 'Quanto foi investido no que está na prateleira'}
            </div>
          </div>
        </Painel>
        <Painel>
          <div className="p-4">
            <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Mercadorias pelo preço de venda</div>
            <div className="mt-1 font-display text-3xl font-bold text-emerald-700 tabular-nums">{dinheiro(valorVenda)}</div>
            <div className="text-xs text-slate-500">Quanto entra se vender tudo</div>
          </div>
        </Painel>
        <Painel>
          <div className="p-4">
            <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Itens em estoque</div>
            <div className="mt-1 font-display text-3xl font-bold text-slate-800 tabular-nums">{qtd(unidades)}</div>
            <div className="text-xs text-slate-500">{emEstoque.length} {emEstoque.length === 1 ? 'produto' : 'produtos'} com quantidade</div>
          </div>
        </Painel>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-slate-200/70 p-1">
          {(['produtos', 'historico'] as const).map((a) => (
            <button key={a} onClick={() => setAba(a)} className={`rounded-md px-3 py-1.5 text-sm font-semibold ${aba === a ? 'bg-white text-blue-800 shadow' : 'text-slate-600'}`}>
              {a === 'produtos' ? `Produtos (${produtos.length})` : 'Histórico'}
            </button>
          ))}
        </div>
        {aba === 'produtos' && (
          <>
            <input className={`${inputCls} max-w-xs`} placeholder="Buscar por código, nome ou marca…" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-red-600" checked={soBaixo} onChange={(e) => setSoBaixo(e.target.checked)} /> Só estoque baixo
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-amber-600" checked={soSemCusto} onChange={(e) => setSoSemCusto(e.target.checked)} /> Sem preço de custo
            </label>
          </>
        )}
      </div>

      {aba === 'produtos' ? (
        <Painel>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs tracking-wide text-slate-500 uppercase">
                <tr><th className="w-16 py-2.5 pl-4">Cód.</th><th className="px-3 py-2.5">Produto</th><th className="px-3 py-2.5">Marca</th><th className="px-3 py-2.5 text-right">Preço de custo</th><th className="px-3 py-2.5 text-right">Preço de venda</th><th className="px-3 py-2.5 text-right">Quantidade</th><th className="px-4 py-2.5 text-center">Ações</th></tr>
              </thead>
              <tbody>
                {lista.map((p) => (
                  <tr key={p.id} className="border-b border-slate-100">
                    <td className="py-2.5 pl-4 text-slate-500 tabular-nums">{p.codigo ?? '—'}</td>
                    <td className="px-3 py-2.5 font-medium">{p.nome}</td>
                    <td className="px-3 py-2.5 text-slate-600">{p.marca || '—'}</td>
                    <td className="px-3 py-2.5 text-right text-slate-400 tabular-nums">{p.custo ? dinheiro(p.custo) : '—'}</td>
                    <td className="px-3 py-2.5 text-right text-emerald-700 tabular-nums">{dinheiro(p.preco)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <span className={`rounded-md px-2 py-0.5 font-semibold tabular-nums ${p.quantidade < 0 ? 'bg-red-600 text-white' : p.quantidade <= 1 ? 'bg-red-50 text-red-700' : ''}`}>{qtd(p.quantidade)}</span>
                    </td>
                    <td className="px-4 py-2 text-center whitespace-nowrap">
                      <button onClick={() => setMexendo({ p, tipo: 'entrada' })} className="rounded-md px-2 py-1 text-sm font-semibold text-blue-700 hover:bg-blue-50">Entrada</button>
                      <button onClick={() => setMexendo({ p, tipo: 'ajuste' })} className="rounded-md px-2 py-1 text-sm font-semibold text-slate-600 hover:bg-slate-100">Corrigir</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {lista.length === 0 && <Vazio>Nenhum produto encontrado.</Vazio>}
          <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">Alerta de estoque baixo com 1 unidade ou menos. Pode vender com estoque zerado (fica negativo).</p>
        </Painel>
      ) : (
        <Painel>
          <ul className="divide-y divide-slate-100">
            {movimentacoes.slice(0, 120).map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <span className="w-28 shrink-0 text-slate-500 tabular-nums">{dataHora(m.data)}</span>
                <Selo cor={NOME_MOV[m.tipo].cor}>{NOME_MOV[m.tipo].t}</Selo>
                <span className="min-w-0 flex-1 truncate">{produto(m.produtoId)?.nome}</span>
                <span className="text-xs text-slate-500">{colaborador(m.colaboradorId)?.nome.split(' ')[0]}{m.lancamentoNumero ? ` · ${m.lancamentoNumero}` : ''}</span>
                <span className={`w-16 text-right font-semibold tabular-nums ${m.quantidade < 0 ? 'text-slate-700' : 'text-emerald-700'}`}>{m.quantidade > 0 ? '+' : ''}{qtd(m.quantidade)}</span>
              </li>
            ))}
          </ul>
        </Painel>
      )}

      {mexendo?.tipo === 'entrada' && <MexerEstoque {...mexendo} aoFechar={() => setMexendo(null)} />}
      {mexendo?.tipo === 'ajuste' && <CorrigirProduto p={mexendo.p} aoFechar={() => setMexendo(null)} />}
      {novo && <NovoProduto aoFechar={() => setNovo(false)} />}
    </>
  )
}

function MexerEstoque({ p, tipo, aoFechar }: { p: Produto; tipo: 'entrada' | 'ajuste'; aoFechar: () => void }) {
  const { movimentarEstoque, avisar } = useStore()
  const [valor, setValor] = useState(tipo === 'ajuste' ? p.quantidade : 1)
  const salvar = () => {
    const delta = tipo === 'entrada' ? valor : +(valor - p.quantidade).toFixed(2)
    if (!delta) return aoFechar()
    movimentarEstoque(p.id, tipo, delta)
    avisar(`${p.nome}: ${tipo === 'entrada' ? `+${qtd(delta)} no estoque` : `corrigido para ${qtd(valor)}`}`)
    aoFechar()
  }
  return (
    <Modal aberto aoFechar={aoFechar} titulo={tipo === 'entrada' ? 'Entrada de mercadoria' : 'Corrigir estoque'} largura="max-w-md">
      <p className="mb-3 text-sm"><b>{p.nome}</b><br /><span className="text-slate-500">Hoje: {qtd(p.quantidade)}</span></p>
      <Campo rotulo={tipo === 'entrada' ? 'Quantidade que chegou' : 'Quantidade correta na prateleira'}>
        <input type="number" step="any" autoFocus className={inputCls} value={valor} onChange={(e) => setValor(+e.target.value)} />
      </Campo>
      <p className="mt-2 text-xs text-slate-500">Fica registrado no histórico com seu nome, data e hora.</p>
      <div className="mt-4 flex justify-end gap-2">
        <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
        <Botao onClick={salvar}>Salvar</Botao>
      </div>
    </Modal>
  )
}

function CorrigirProduto({ p, aoFechar }: { p: Produto; aoFechar: () => void }) {
  const { corrigirProduto, excluirProduto, avisar, avisoAdmin, isAdmin, produtos } = useStore()
  const [excluindo, setExcluindo] = useState(false)
  const [nome, setNome] = useState(p.nome)
  const [marca, setMarca] = useState(p.marca ?? '')
  const [custo, setCusto] = useState(p.custo ?? 0)
  const [preco, setPreco] = useState(p.preco)
  const [quantidade, setQuantidade] = useState(p.quantidade)
  const repetido = produtoComMesmoNome(produtos, nome, p.id)
  const salvar = async () => {
    const delta = +(quantidade - p.quantidade).toFixed(2)
    const dados = { nome: nome.trim(), marca: marca.trim(), custo, preco }
    if (!delta && dados.nome === p.nome && dados.marca === (p.marca ?? '') && custo === (p.custo ?? 0) && preco === p.preco) return aoFechar()
    if (await corrigirProduto(p.id, dados, delta)) {
      avisar(`${dados.nome}: dados corrigidos`)
      aoFechar()
    }
  }
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Corrigir produto" largura="max-w-md">
      {p.codigo && <p className="mb-3 text-sm text-slate-500">Código {p.codigo}</p>}
      <div className="space-y-3">
        <Campo rotulo="Nome"><input autoFocus className={inputCls} value={nome} onChange={(e) => setNome(e.target.value)} /></Campo>
        {repetido && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            Já existe um produto com esse nome: <b>{repetido.nome}</b>{repetido.codigo ? ` (código ${repetido.codigo})` : ''}.
          </p>
        )}
        <Campo rotulo="Marca"><input className={inputCls} value={marca} onChange={(e) => setMarca(e.target.value)} /></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Preço de custo (R$)"><input type="number" step="0.01" className={inputCls} value={custo || ''} onChange={(e) => setCusto(+e.target.value)} /></Campo>
          <Campo rotulo="Preço de venda (R$)"><input type="number" step="0.01" className={inputCls} value={preco || ''} onChange={(e) => setPreco(+e.target.value)} /></Campo>
          <Campo rotulo="Quantidade na prateleira"><input type="number" step="any" className={inputCls} value={quantidade} onChange={(e) => setQuantidade(+e.target.value)} /></Campo>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">Mudança de quantidade fica registrada no histórico com seu nome, data e hora. O novo preço vale para os próximos lançamentos.</p>
      {excluindo ? (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm">
          <p className="font-semibold text-red-800">Excluir {p.nome}?</p>
          <p className="text-red-700">Ele sai do estoque e das buscas. Vendas, serviços e orçamentos antigos continuam mostrando a peça.</p>
          <div className="mt-3 flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setExcluindo(false)}>Voltar</Botao>
            <Botao className="bg-red-700 hover:bg-red-800" onClick={async () => { if (await excluirProduto(p.id)) { avisar(`${p.nome} excluído do estoque`); aoFechar() } }}>Excluir produto</Botao>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => (isAdmin ? setExcluindo(true) : avisoAdmin())}
            className="mr-auto inline-flex items-center gap-1 rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
            title="Excluir produto"
            aria-label="Excluir produto"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" /></svg>
            {!isAdmin && <Cadeado />}
          </button>
          <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
          <Botao disabled={!nome.trim() || preco <= 0 || !!repetido} onClick={salvar}>Salvar</Botao>
        </div>
      )}
    </Modal>
  )
}

function NovoProduto({ aoFechar }: { aoFechar: () => void }) {
  const { novoProduto, produtos } = useStore()
  const [nome, setNome] = useState('')
  const [marca, setMarca] = useState('')
  const [custo, setCusto] = useState(0)
  const [preco, setPreco] = useState(0)
  const [quantidade, setQuantidade] = useState(0)
  const repetido = produtoComMesmoNome(produtos, nome)
  return (
    <Modal aberto aoFechar={aoFechar} titulo="Novo produto" largura="max-w-md">
      <div className="space-y-3">
        <Campo rotulo="Nome"><input autoFocus className={inputCls} value={nome} onChange={(e) => setNome(e.target.value)} /></Campo>
        {repetido && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            Já existe um produto com esse nome: <b>{repetido.nome}</b>{repetido.codigo ? ` (código ${repetido.codigo})` : ''}.
          </p>
        )}
        <Campo rotulo="Marca"><input className={inputCls} value={marca} onChange={(e) => setMarca(e.target.value)} /></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Preço de custo (R$)"><input type="number" step="0.01" className={inputCls} value={custo || ''} onChange={(e) => setCusto(+e.target.value)} /></Campo>
          <Campo rotulo="Preço de venda (R$)"><input type="number" step="0.01" className={inputCls} value={preco || ''} onChange={(e) => setPreco(+e.target.value)} /></Campo>
          <Campo rotulo="Quantidade"><input type="number" step="any" className={inputCls} value={quantidade || ''} onChange={(e) => setQuantidade(+e.target.value)} /></Campo>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">O código do produto é gerado automaticamente ao cadastrar.</p>
      <div className="mt-4 flex justify-end gap-2">
        <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
        <Botao disabled={!nome.trim() || preco <= 0 || !!repetido} onClick={() => { novoProduto(nome.trim(), marca.trim(), custo, preco, quantidade); aoFechar() }}>Cadastrar</Botao>
      </div>
    </Modal>
  )
}
