export type Funcao = 'vende' | 'instala' | 'admin'

/** Dados da loja (vêm da tabela lojas; aparecem no orçamento impresso e nos relatórios) */
export interface Loja {
  id: string
  nome: string
  razaoSocial?: string
  /** Só os números formatados: 00.000.000/0000-00 */
  cnpj?: string
  endereco?: string
  /** 00000-000 */
  cep?: string
  whatsapp?: string
  telefone?: string
  /** Endereço da imagem da logo; sem ela, usa a logo padrão */
  logoUrl?: string
}

export interface Colaborador {
  id: string
  nome: string
  funcoes: Funcao[]
  temLogin: boolean
  ativo: boolean
  comissaoPadrao: number
  /** Nome de usuário para entrar no sistema */
  usuario?: string
  /** Conta de login (Supabase Auth) ligada a esta pessoa */
  uid?: string
}

export interface Cliente {
  id: string
  nome: string
  telefone: string
  /** Só dígitos formatados: 000.000.000-00 ou 00.000.000/0000-00 */
  cpfCnpj?: string
  cep?: string
  endereco?: string
  email?: string
}

export interface Produto {
  id: string
  /** Código sequencial (1, 2, 3…) gerado no cadastro; produtos antigos podem não ter */
  codigo?: number
  nome: string
  marca?: string
  /** Preço de custo (quanto a loja pagou); opcional */
  custo?: number
  preco: number
  quantidade: number
  /** Excluído do estoque: some das listas e buscas, mas lançamentos antigos continuam mostrando a peça */
  excluido?: boolean
}

export type TipoMov = 'entrada' | 'ajuste' | 'venda' | 'servico' | 'cancelamento'

export interface MovEstoque {
  id: string
  produtoId: string
  tipo: TipoMov
  quantidade: number
  colaboradorId: string
  data: string
  lancamentoNumero?: string
}

export type TipoLanc = 'orcamento' | 'venda' | 'servico'

export type Forma = 'PIX' | 'Dinheiro' | 'Débito' | 'Crédito à vista' | 'Crédito parcelado' | 'A prazo'

export const FORMAS: Forma[] = ['PIX', 'Dinheiro', 'Débito', 'Crédito à vista', 'Crédito parcelado', 'A prazo']

/** Formas com que o dinheiro entra de fato no caixa (inclusive ao quitar um "A prazo") */
export const FORMAS_CAIXA = FORMAS.filter((f) => f !== 'A prazo')

export interface Item {
  produtoId: string
  quantidade: number
  preco: number
}

export interface MaoDeObra {
  valor: number
  instaladorId: string
  comissaoPct: number
}

export interface Pagamento {
  forma: Forma
  valor: number
  parcelas?: number
  /** A prazo: dia combinado para o pagamento (AAAA-MM-DD) */
  vencimento?: string
  /** A prazo: quando foi confirmado o pagamento */
  pagoEm?: string
  /** A prazo: forma com que o cliente pagou */
  recebidoCom?: Forma
  /** A prazo: quem confirmou o pagamento */
  recebidoPor?: string
}

export type Situacao = 'ativo' | 'cancelado' | 'convertido'

export interface Lancamento {
  id: string
  tipo: TipoLanc
  numero: number
  cliente: string
  telefone?: string
  veiculo: string
  /** Só em serviço realizado e orçamento */
  placa?: string
  /** Quilometragem do veículo no serviço (só em serviço realizado) */
  km?: number
  /** Serviço realizado: o que foi feito (ex.: montagem de peça trazida pelo cliente) */
  descricao?: string
  itens: Item[]
  /** Soma das mãos de obra */
  maoDeObra: number
  /** Instalador e comissão da primeira mão de obra (serviços antigos só têm estes) */
  instaladorId?: string
  comissaoPct: number
  /** Serviço realizado: cada mão de obra com o seu instalador e comissão */
  maosDeObra?: MaoDeObra[]
  desconto: number
  pagamentos: Pagamento[]
  nfEmitida: boolean
  nfNumero?: string
  situacao: Situacao
  origemId?: string
  convertidoEmId?: string
  criadoPor: string
  criadoEm: string
}

export interface Alteracao {
  id: string
  lancamentoId: string
  colaboradorId: string
  data: string
  descricao: string
}
