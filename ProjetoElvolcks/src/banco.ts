// Conversão entre as linhas do banco (snake_case) e os tipos usados nas telas (camelCase).
// As telas continuam recebendo exatamente os mesmos objetos de antes da migração.
import type { Alteracao, Cliente, Colaborador, Funcao, Lancamento, Loja, MaoDeObra, MovEstoque, Pagamento, Produto, Item, TipoMov } from './types'

type Linha = Record<string, unknown>

/** null → undefined (campo opcional ausente, como no Firestore) */
const op = <T,>(v: unknown) => (v === null || v === undefined ? undefined : (v as T))
const num = (v: unknown) => Number(v ?? 0)
const numOp = (v: unknown) => (v === null || v === undefined ? undefined : Number(v))
/** Data sempre em ISO com Z, venha da API ou do Realtime */
export const iso = (v: unknown) => {
  if (!v) return ''
  const s = String(v)
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`).toISOString()
}

export const deLoja = (r: Linha): Loja => ({
  id: r.id as string,
  nome: r.nome as string,
  razaoSocial: op(r.razao_social),
  cnpj: op(r.cnpj),
  endereco: op(r.endereco),
  cep: op(r.cep),
  whatsapp: op(r.whatsapp),
  telefone: op(r.telefone),
  logoUrl: op(r.logo_url),
})

export const deColaborador = (r: Linha): Colaborador & { lojaId: string } => ({
  id: r.id as string,
  lojaId: r.loja_id as string,
  nome: r.nome as string,
  funcoes: (r.funcoes as Funcao[]) ?? [],
  temLogin: !!r.usuario,
  ativo: !!r.ativo,
  comissaoPadrao: num(r.comissao_padrao),
  usuario: op(r.usuario),
  uid: op(r.user_id),
})

export const deCliente = (r: Linha): Cliente => ({
  id: r.id as string,
  nome: r.nome as string,
  telefone: r.telefone as string,
  cpfCnpj: op(r.cpf_cnpj),
  cep: op(r.cep),
  endereco: op(r.endereco),
  email: op(r.email),
})

export const deProduto = (r: Linha): Produto => ({
  id: r.id as string,
  codigo: numOp(r.codigo),
  nome: r.nome as string,
  marca: op(r.marca),
  custo: numOp(r.custo),
  preco: num(r.preco),
  quantidade: num(r.quantidade),
  excluido: !!r.excluido || undefined,
})

const deItem = (i: Item): Item => ({ produtoId: i.produtoId, quantidade: num(i.quantidade), preco: num(i.preco) })

export const deLancamento = (r: Linha): Lancamento => ({
  id: r.id as string,
  tipo: r.tipo as Lancamento['tipo'],
  numero: num(r.numero),
  cliente: r.cliente as string,
  telefone: op(r.telefone),
  veiculo: (r.veiculo as string) ?? '',
  placa: op(r.placa),
  km: numOp(r.km),
  descricao: op(r.descricao),
  itens: ((r.itens as Item[]) ?? []).map(deItem),
  maoDeObra: num(r.mao_de_obra),
  instaladorId: op(r.instalador_id),
  comissaoPct: num(r.comissao_pct),
  maosDeObra: op<MaoDeObra[]>(r.maos_de_obra),
  desconto: num(r.desconto),
  pagamentos: ((r.pagamentos as Pagamento[]) ?? []).map((p) => ({ ...p, valor: num(p.valor), ...(p.pagoEm && { pagoEm: iso(p.pagoEm) }) })),
  nfEmitida: !!r.nf_emitida,
  nfNumero: op(r.nf_numero),
  situacao: r.situacao as Lancamento['situacao'],
  origemId: op(r.origem_id),
  convertidoEmId: op(r.convertido_em_id),
  criadoPor: r.criado_por as string,
  criadoEm: iso(r.criado_em),
})

export const deMov = (r: Linha): MovEstoque => ({
  id: r.id as string,
  produtoId: r.produto_id as string,
  tipo: r.tipo as TipoMov,
  quantidade: num(r.quantidade),
  colaboradorId: r.colaborador_id as string,
  data: iso(r.data),
  lancamentoNumero: op(r.lancamento_numero),
})

export const deAlteracao = (r: Linha): Alteracao => ({
  id: r.id as string,
  lancamentoId: r.lancamento_id as string,
  colaboradorId: r.colaborador_id as string,
  data: iso(r.data),
  descricao: r.descricao as string,
})

/** Para as funções do banco: campo undefined vira null (= apagar), em vez de sumir do JSON */
export const comNulos = (o: object) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === undefined ? null : v]))
