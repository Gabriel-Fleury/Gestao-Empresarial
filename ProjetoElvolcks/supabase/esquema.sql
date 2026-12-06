-- =====================================================================
-- Gestão Empresarial — esquema do banco (Supabase / PostgreSQL)
--
-- Como usar: no painel do Supabase, abra SQL Editor → New query,
-- cole este arquivo inteiro e clique em Run. Rode UMA vez, num projeto vazio.
--
-- Multiempresa: toda tabela tem loja_id, e as regras (RLS) só deixam cada
-- pessoa ver e mexer nos dados da loja dela.
-- Gravações que mexem em mais de uma tabela (lançar, cancelar, editar,
-- confirmar pagamento, estoque) são funções: ou tudo acontece, ou nada.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------

create table public.lojas (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  nome         text not null,
  razao_social text,
  cnpj         text,
  endereco     text,
  cep          text,
  whatsapp     text,
  telefone     text,
  logo_url     text,
  criado_em    timestamptz not null default now()
);

create table public.colaboradores (
  id              text primary key default gen_random_uuid()::text,
  loja_id         uuid not null references public.lojas(id),
  nome            text not null,
  funcoes         text[] not null default '{}' check (funcoes <@ array['vende','instala','admin']),
  ativo           boolean not null default true,
  comissao_padrao numeric(5,2) not null default 0,
  -- Nome de usuário para entrar (único no sistema todo, porque vira o login)
  usuario         text unique check (usuario ~ '^[a-z0-9._-]{3,20}$'),
  user_id         uuid unique references auth.users(id) on delete set null,
  criado_em       timestamptz not null default now()
);
create index on public.colaboradores (loja_id);

create table public.clientes (
  id        text primary key default gen_random_uuid()::text,
  loja_id   uuid not null references public.lojas(id),
  nome      text not null,
  telefone  text not null,
  cpf_cnpj  text,
  cep       text,
  endereco  text,
  email     text,
  criado_em timestamptz not null default now()
);
create index on public.clientes (loja_id);

create table public.produtos (
  id         text primary key default gen_random_uuid()::text,
  loja_id    uuid not null references public.lojas(id),
  codigo     integer,
  nome       text not null,
  marca      text,
  custo      numeric(12,2),
  preco      numeric(12,2) not null default 0,
  -- Decimal: fio vendido por metro
  quantidade numeric(12,3) not null default 0,
  excluido   boolean not null default false,
  criado_em  timestamptz not null default now(),
  unique (loja_id, codigo)
);
create index on public.produtos (loja_id);

create table public.lancamentos (
  id               text primary key default gen_random_uuid()::text,
  loja_id          uuid not null references public.lojas(id),
  tipo             text not null check (tipo in ('orcamento','venda','servico')),
  numero           integer not null,
  cliente          text not null,
  telefone         text,
  veiculo          text not null default '',
  placa            text,
  km               integer,
  descricao        text,
  -- [{ produtoId, quantidade, preco }]
  itens            jsonb not null default '[]',
  mao_de_obra      numeric(12,2) not null default 0,
  instalador_id    text,
  comissao_pct     numeric(5,2) not null default 0,
  -- [{ valor, instaladorId, comissaoPct }]
  maos_de_obra     jsonb,
  desconto         numeric(12,2) not null default 0,
  -- [{ forma, valor, parcelas?, vencimento?, pagoEm?, recebidoCom?, recebidoPor? }]
  pagamentos       jsonb not null default '[]',
  nf_emitida       boolean not null default false,
  nf_numero        text,
  situacao         text not null default 'ativo' check (situacao in ('ativo','cancelado','convertido')),
  origem_id        text references public.lancamentos(id),
  convertido_em_id text references public.lancamentos(id),
  criado_por       text not null references public.colaboradores(id),
  criado_em        timestamptz not null default now(),
  unique (loja_id, tipo, numero)
);
create index on public.lancamentos (loja_id, criado_em desc);

create table public.movimentacoes (
  id                text primary key default gen_random_uuid()::text,
  loja_id           uuid not null references public.lojas(id),
  produto_id        text not null references public.produtos(id),
  tipo              text not null check (tipo in ('entrada','ajuste','venda','servico','cancelamento')),
  quantidade        numeric(12,3) not null,
  colaborador_id    text not null references public.colaboradores(id),
  data              timestamptz not null default now(),
  lancamento_numero text
);
create index on public.movimentacoes (loja_id, data desc);

create table public.alteracoes (
  id             text primary key default gen_random_uuid()::text,
  loja_id        uuid not null references public.lojas(id),
  lancamento_id  text not null references public.lancamentos(id),
  colaborador_id text not null references public.colaboradores(id),
  data           timestamptz not null default now(),
  descricao      text not null
);
create index on public.alteracoes (loja_id, data desc);

-- Numeração separada por loja: orcamento, venda, servico (O-1, V-1, S-1…) e produto (código)
create table public.contadores (
  loja_id uuid not null references public.lojas(id),
  chave   text not null,
  valor   integer not null default 0,
  primary key (loja_id, chave)
);

-- ---------------------------------------------------------------------
-- Quem é o usuário logado
-- ---------------------------------------------------------------------

-- Loja de quem está logado (nula se a conta estiver desativada ou sem cadastro)
create function public.minha_loja() returns uuid
language sql stable security definer set search_path = '' as $$
  select loja_id from public.colaboradores where user_id = auth.uid() and ativo
$$;

create function public.meu_colaborador() returns text
language sql stable security definer set search_path = '' as $$
  select id from public.colaboradores where user_id = auth.uid() and ativo
$$;

create function public.sou_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select 'admin' = any(funcoes) from public.colaboradores where user_id = auth.uid() and ativo), false)
$$;

-- ---------------------------------------------------------------------
-- Regras de acesso (RLS)
-- ---------------------------------------------------------------------

alter table public.lojas         enable row level security;
alter table public.colaboradores enable row level security;
alter table public.clientes      enable row level security;
alter table public.produtos      enable row level security;
alter table public.lancamentos   enable row level security;
alter table public.movimentacoes enable row level security;
alter table public.alteracoes    enable row level security;
alter table public.contadores    enable row level security;

create policy "ver a própria loja" on public.lojas for select to authenticated
  using (id = (select public.minha_loja()));
create policy "admin edita a loja" on public.lojas for update to authenticated
  using (id = (select public.minha_loja()) and (select public.sou_admin()))
  with check (id = (select public.minha_loja()));

-- Cada um sempre enxerga o próprio cadastro (é assim que o app percebe que a conta foi desativada)
create policy "ver a equipe" on public.colaboradores for select to authenticated
  using (loja_id = (select public.minha_loja()) or user_id = (select auth.uid()));
create policy "admin cadastra" on public.colaboradores for insert to authenticated
  with check (loja_id = (select public.minha_loja()) and (select public.sou_admin()) and user_id is null and usuario is null);
-- Nome, funções e ativo: o login (usuario/user_id) só muda pela função salvar_colaborador
create policy "admin edita" on public.colaboradores for update to authenticated
  using (loja_id = (select public.minha_loja()) and (select public.sou_admin()))
  with check (loja_id = (select public.minha_loja()));

create policy "ver clientes" on public.clientes for select to authenticated
  using (loja_id = (select public.minha_loja()));
create policy "cadastrar clientes" on public.clientes for insert to authenticated
  with check (loja_id = (select public.minha_loja()));
create policy "editar clientes" on public.clientes for update to authenticated
  using (loja_id = (select public.minha_loja())) with check (loja_id = (select public.minha_loja()));
create policy "admin apaga clientes" on public.clientes for delete to authenticated
  using (loja_id = (select public.minha_loja()) and (select public.sou_admin()));

-- Estas só são lidas direto; toda gravação passa pelas funções abaixo
create policy "ver produtos" on public.produtos for select to authenticated
  using (loja_id = (select public.minha_loja()));
create policy "ver lançamentos" on public.lancamentos for select to authenticated
  using (loja_id = (select public.minha_loja()));
create policy "ver movimentações" on public.movimentacoes for select to authenticated
  using (loja_id = (select public.minha_loja()));
create policy "ver alterações" on public.alteracoes for select to authenticated
  using (loja_id = (select public.minha_loja()));
create policy "ver contadores" on public.contadores for select to authenticated
  using (loja_id = (select public.minha_loja()));

-- Quem não está logado não toca em nada; logado, só o que as regras acima permitem
revoke all on all tables in schema public from anon;
grant select on all tables in schema public to authenticated;
grant insert, update (nome, funcoes, ativo, comissao_padrao) on public.colaboradores to authenticated;
grant insert, update, delete on public.clientes to authenticated;
grant update (nome, razao_social, cnpj, endereco, cep, whatsapp, telefone, logo_url) on public.lojas to authenticated;

-- ---------------------------------------------------------------------
-- Funções internas (não chamadas pelo app)
-- ---------------------------------------------------------------------

create function public._exigir_login() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.minha_loja() is null then
    raise exception 'Sua conta está desativada ou sem acesso.' using errcode = '42501';
  end if;
end $$;

create function public._exigir_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._exigir_login();
  if not public.sou_admin() then
    raise exception 'Apenas administradores podem ver/fazer isso' using errcode = '42501';
  end if;
end $$;

-- Próximo número da loja (atômico: dois lançamentos ao mesmo tempo nunca pegam o mesmo)
create function public._proximo_numero(p_loja uuid, p_chave text) returns integer
language sql security definer set search_path = '' as $$
  insert into public.contadores (loja_id, chave, valor) values (p_loja, p_chave, 1)
  on conflict (loja_id, chave) do update set valor = public.contadores.valor + 1
  returning valor
$$;

-- Soma/subtrai no estoque e registra no histórico. p_qtd já vem com sinal (negativo = saiu)
create function public._mover(p_loja uuid, p_produto text, p_tipo text, p_qtd numeric, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_qtd = 0 then return; end if;
  update public.produtos set quantidade = quantidade + p_qtd where id = p_produto and loja_id = p_loja;
  if not found then raise exception 'Produto não encontrado: %', p_produto; end if;
  insert into public.movimentacoes (loja_id, produto_id, tipo, quantidade, colaborador_id, lancamento_numero)
  values (p_loja, p_produto, p_tipo, p_qtd, public.meu_colaborador(), p_ref);
end $$;

create function public._codigo(p_tipo text, p_numero integer) returns text
language sql immutable set search_path = '' as $$
  select case p_tipo when 'orcamento' then 'O' when 'venda' then 'V' else 'S' end || '-' || p_numero
$$;

create function public._registrar(p_loja uuid, p_lancamento text, p_descricao text) returns void
language sql security definer set search_path = '' as $$
  insert into public.alteracoes (loja_id, lancamento_id, colaborador_id, descricao)
  values (p_loja, p_lancamento, public.meu_colaborador(), p_descricao)
$$;

-- ---------------------------------------------------------------------
-- Operações do app
-- ---------------------------------------------------------------------

-- Novo orçamento, venda ou serviço. Recebe o lançamento no formato do app (camelCase).
create function public.lancar(p jsonb) returns public.lancamentos
language plpgsql security definer set search_path = '' as $$
declare
  v_loja uuid := public.minha_loja();
  v_tipo text := p->>'tipo';
  v_l public.lancamentos;
  v_i jsonb;
begin
  perform public._exigir_login();
  if v_tipo is null or v_tipo not in ('orcamento','venda','servico') then
    raise exception 'Tipo de lançamento inválido';
  end if;

  insert into public.lancamentos (
    loja_id, tipo, numero, cliente, telefone, veiculo, placa, km, descricao, itens,
    mao_de_obra, instalador_id, comissao_pct, maos_de_obra, desconto, pagamentos,
    nf_emitida, nf_numero, origem_id, criado_por, criado_em
  ) values (
    v_loja, v_tipo, public._proximo_numero(v_loja, v_tipo),
    p->>'cliente', p->>'telefone', coalesce(p->>'veiculo', ''), p->>'placa', (p->>'km')::integer, p->>'descricao',
    coalesce(nullif(p->'itens', 'null'), '[]'),
    coalesce((p->>'maoDeObra')::numeric, 0), nullif(p->>'instaladorId', ''), coalesce((p->>'comissaoPct')::numeric, 0),
    nullif(p->'maosDeObra', 'null'), coalesce((p->>'desconto')::numeric, 0),
    coalesce(nullif(p->'pagamentos', 'null'), '[]'),
    coalesce((p->>'nfEmitida')::boolean, false), p->>'nfNumero', nullif(p->>'origemId', ''),
    public.meu_colaborador(),
    -- O app pode lançar com a data de um dia anterior; nunca no futuro
    least(coalesce((p->>'criadoEm')::timestamptz, now()), now())
  ) returning * into v_l;

  if v_l.origem_id is not null then
    update public.lancamentos set situacao = 'convertido', convertido_em_id = v_l.id
    where id = v_l.origem_id and loja_id = v_loja and tipo = 'orcamento';
  end if;

  if v_tipo <> 'orcamento' then
    for v_i in select * from jsonb_array_elements(v_l.itens) loop
      perform public._mover(v_loja, v_i->>'produtoId', v_tipo, -(v_i->>'quantidade')::numeric, public._codigo(v_tipo, v_l.numero));
    end loop;
  end if;
  return v_l;
end $$;

-- Cancelar (só administrador): devolve as peças e tira do caixa
create function public.cancelar_lancamento(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_loja uuid := public.minha_loja();
  v_l public.lancamentos;
  v_i jsonb;
begin
  perform public._exigir_admin();
  select * into v_l from public.lancamentos where id = p_id and loja_id = v_loja for update;
  if not found or v_l.situacao = 'cancelado' then return; end if;
  update public.lancamentos set situacao = 'cancelado' where id = p_id;
  if v_l.tipo <> 'orcamento' then
    for v_i in select * from jsonb_array_elements(v_l.itens) loop
      perform public._mover(v_loja, v_i->>'produtoId', 'cancelamento', (v_i->>'quantidade')::numeric, public._codigo(v_l.tipo, v_l.numero));
    end loop;
  end if;
  perform public._registrar(v_loja, p_id, case when v_l.tipo = 'orcamento' then 'Orçamento cancelado'
    else 'Lançamento cancelado: peças devolvidas ao estoque e valor retirado do caixa' end);
end $$;

-- Marca o "A prazo" como pago agora (entra no caixa do dia)
create function public.confirmar_pagamento(p_id text, p_forma text, p_descricao text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_loja uuid := public.minha_loja();
  v_l public.lancamentos;
begin
  perform public._exigir_admin();
  if p_forma not in ('PIX','Dinheiro','Débito','Crédito à vista','Crédito parcelado') then
    raise exception 'Forma de pagamento inválida';
  end if;
  select * into v_l from public.lancamentos where id = p_id and loja_id = v_loja for update;
  if not found or v_l.situacao = 'cancelado' then return; end if;
  update public.lancamentos set pagamentos = (
    select coalesce(jsonb_agg(
      case when e->>'forma' = 'A prazo' and e->>'pagoEm' is null
        then e || jsonb_build_object('pagoEm', to_jsonb(now()), 'recebidoCom', p_forma, 'recebidoPor', public.meu_colaborador())
        else e end
      order by n), '[]')
    from jsonb_array_elements(v_l.pagamentos) with ordinality as t(e, n)
  ) where id = p_id;
  perform public._registrar(v_loja, p_id, p_descricao);
end $$;

-- Editar (só administrador). p_mudancas traz só os campos alterados, no formato do app;
-- campo com valor null é apagado. Se as peças mudarem, o estoque acompanha só a diferença.
create function public.editar_lancamento(p_id text, p_mudancas jsonb, p_descricao text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_loja uuid := public.minha_loja();
  m jsonb := p_mudancas;
  v_l public.lancamentos;
  r record;
begin
  perform public._exigir_admin();
  select * into v_l from public.lancamentos where id = p_id and loja_id = v_loja for update;
  if not found then raise exception 'Lançamento não encontrado'; end if;

  update public.lancamentos set
    cliente       = case when m ? 'cliente'     then m->>'cliente' else cliente end,
    telefone      = case when m ? 'telefone'    then m->>'telefone' else telefone end,
    veiculo       = case when m ? 'veiculo'     then coalesce(m->>'veiculo', '') else veiculo end,
    placa         = case when m ? 'placa'       then m->>'placa' else placa end,
    km            = case when m ? 'km'          then (m->>'km')::integer else km end,
    descricao     = case when m ? 'descricao'   then m->>'descricao' else descricao end,
    itens         = case when m ? 'itens'       then coalesce(nullif(m->'itens', 'null'), '[]') else itens end,
    mao_de_obra   = case when m ? 'maoDeObra'   then coalesce((m->>'maoDeObra')::numeric, 0) else mao_de_obra end,
    instalador_id = case when m ? 'instaladorId' then nullif(m->>'instaladorId', '') else instalador_id end,
    comissao_pct  = case when m ? 'comissaoPct' then coalesce((m->>'comissaoPct')::numeric, 0) else comissao_pct end,
    maos_de_obra  = case when m ? 'maosDeObra'  then nullif(m->'maosDeObra', 'null') else maos_de_obra end,
    desconto      = case when m ? 'desconto'    then coalesce((m->>'desconto')::numeric, 0) else desconto end,
    pagamentos    = case when m ? 'pagamentos'  then coalesce(nullif(m->'pagamentos', 'null'), '[]') else pagamentos end,
    nf_emitida    = case when m ? 'nfEmitida'   then coalesce((m->>'nfEmitida')::boolean, false) else nf_emitida end,
    nf_numero     = case when m ? 'nfNumero'    then m->>'nfNumero' else nf_numero end
  where id = p_id;

  if m ? 'itens' and v_l.tipo <> 'orcamento' and v_l.situacao <> 'cancelado' then
    for r in
      with novos as (
        select e->>'produtoId' as pid, sum((e->>'quantidade')::numeric) as q
        from jsonb_array_elements(coalesce(nullif(m->'itens', 'null'), '[]')) e group by 1
      ), velhos as (
        select e->>'produtoId' as pid, sum((e->>'quantidade')::numeric) as q
        from jsonb_array_elements(v_l.itens) e group by 1
      )
      select coalesce(n.pid, v.pid) as pid, coalesce(n.q, 0) - coalesce(v.q, 0) as delta
      from novos n full join velhos v on n.pid = v.pid
    loop
      perform public._mover(v_loja, r.pid, 'ajuste', -r.delta, public._codigo(v_l.tipo, v_l.numero));
    end loop;
  end if;

  perform public._registrar(v_loja, p_id, p_descricao);
end $$;

-- Entrada ou ajuste manual de estoque (qualquer pessoa da loja). p_qtd com sinal.
create function public.movimentar_estoque(p_produto text, p_tipo text, p_qtd numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._exigir_login();
  if p_tipo not in ('entrada','ajuste') then raise exception 'Tipo de movimentação inválido'; end if;
  perform public._mover(public.minha_loja(), p_produto, p_tipo, p_qtd, null);
end $$;

-- Cadastra o produto com o próximo código da loja; devolve o código
create function public.novo_produto(p_nome text, p_marca text, p_custo numeric, p_preco numeric, p_qtd numeric) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_loja uuid := public.minha_loja();
  v_codigo integer;
  v_id text;
begin
  perform public._exigir_login();
  v_codigo := public._proximo_numero(v_loja, 'produto');
  insert into public.produtos (loja_id, codigo, nome, marca, custo, preco, quantidade)
  values (v_loja, v_codigo, trim(p_nome), nullif(trim(coalesce(p_marca, '')), ''), nullif(p_custo, 0), coalesce(p_preco, 0), 0)
  returning id into v_id;
  perform public._mover(v_loja, v_id, 'entrada', coalesce(p_qtd, 0), null);
  return v_codigo;
end $$;

-- Muda nome, marca e preços; p_delta ≠ 0 corrige a quantidade (fica no histórico como ajuste)
create function public.corrigir_produto(p_id text, p_nome text, p_marca text, p_custo numeric, p_preco numeric, p_delta numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_loja uuid := public.minha_loja();
begin
  perform public._exigir_login();
  update public.produtos
  set nome = trim(p_nome), marca = nullif(trim(coalesce(p_marca, '')), ''), custo = nullif(p_custo, 0), preco = coalesce(p_preco, 0)
  where id = p_id and loja_id = v_loja;
  if not found then raise exception 'Produto não encontrado'; end if;
  perform public._mover(v_loja, p_id, 'ajuste', coalesce(p_delta, 0), null);
end $$;

-- Tira do estoque (só administrador); lançamentos antigos continuam mostrando a peça
create function public.excluir_produto(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._exigir_admin();
  update public.produtos set excluido = true where id = p_id and loja_id = public.minha_loja();
end $$;

-- ---------------------------------------------------------------------
-- Equipe e acesso ao sistema (só administrador)
--
-- A pessoa entra com um nome de usuário; por baixo, a conta usa o e-mail
-- interno <usuario>@<dominio_login>, que nunca recebe nada.
-- Com p_usuario nulo, a pessoa perde o acesso (a conta de login é apagada).
-- p_senha nula mantém a senha atual (só vale para quem já tem acesso).
-- ---------------------------------------------------------------------

create function public.dominio_login() returns text
language sql immutable set search_path = '' as $$ select 'gestao-empresarial.app' $$;

-- Cria a conta de login (Supabase Auth) já confirmada; devolve o id
create function public._criar_conta_login(p_email text, p_senha text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := gen_random_uuid();
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new
  ) values (
    '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_senha, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
  );
  insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_uid, v_uid::text, 'email',
    jsonb_build_object('sub', v_uid::text, 'email', p_email, 'email_verified', true), now(), now(), now());
  return v_uid;
end $$;

create function public._definir_acesso(p_colaborador text, p_usuario text, p_senha text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_c public.colaboradores;
  v_usuario text := lower(trim(coalesce(p_usuario, '')));
  v_email text;
  v_uid uuid;
begin
  perform public._exigir_admin();
  select * into v_c from public.colaboradores where id = p_colaborador and loja_id = public.minha_loja() for update;
  if not found then raise exception 'Colaborador não encontrado'; end if;
  -- Nada mudou no acesso
  if v_usuario = coalesce(v_c.usuario, '') and p_senha is null then return; end if;
  if v_c.user_id = auth.uid() then raise exception 'Você não pode mudar ou tirar o seu próprio acesso.'; end if;

  -- Sem acesso
  if v_usuario = '' then
    update public.colaboradores set usuario = null, user_id = null where id = v_c.id;
    if v_c.user_id is not null then delete from auth.users where id = v_c.user_id; end if;
    return;
  end if;

  if v_usuario !~ '^[a-z0-9._-]{3,20}$' then
    raise exception 'Usuário: de 3 a 20 letras minúsculas, números, ponto, hífen ou _ (sem espaço nem acento).';
  end if;
  if exists (select 1 from public.colaboradores where usuario = v_usuario and id <> v_c.id) then
    raise exception 'Esse usuário já existe. Escolha outro.' using errcode = '23505';
  end if;
  if p_senha is not null and length(p_senha) < 6 then
    raise exception 'A senha precisa ter pelo menos 6 caracteres.';
  end if;
  v_email := v_usuario || '@' || public.dominio_login();

  if v_c.user_id is null then
    if p_senha is null then raise exception 'Defina uma senha para o acesso.'; end if;
    if exists (select 1 from auth.users where email = v_email) then
      raise exception 'Esse usuário já existe. Escolha outro.' using errcode = '23505';
    end if;
    v_uid := public._criar_conta_login(v_email, p_senha);
    update public.colaboradores set usuario = v_usuario, user_id = v_uid where id = v_c.id;
  else
    -- Mesma conta: troca o nome de usuário e/ou redefine a senha
    update auth.users set
      email = v_email,
      encrypted_password = case when p_senha is null then encrypted_password else extensions.crypt(p_senha, extensions.gen_salt('bf')) end,
      updated_at = now()
    where id = v_c.user_id;
    update auth.identities set identity_data = identity_data || jsonb_build_object('email', v_email)
    where user_id = v_c.user_id and provider = 'email';
    -- Senha redefinida: derruba as sessões abertas dessa pessoa
    if p_senha is not null then delete from auth.sessions where user_id = v_c.user_id; end if;
    update public.colaboradores set usuario = v_usuario where id = v_c.id;
  end if;
end $$;

-- Cadastra ou edita uma pessoa da equipe, com o acesso, tudo de uma vez; devolve o id
create function public.salvar_colaborador(p_id text, p_nome text, p_funcoes text[], p_usuario text, p_senha text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_loja uuid := public.minha_loja();
  v_id text := p_id;
begin
  perform public._exigir_admin();
  if length(trim(coalesce(p_nome, ''))) < 2 then raise exception 'Informe o nome.'; end if;
  if coalesce(cardinality(p_funcoes), 0) = 0 then raise exception 'Escolha pelo menos uma função.'; end if;
  if v_id is null then
    insert into public.colaboradores (loja_id, nome, funcoes) values (v_loja, trim(p_nome), p_funcoes) returning id into v_id;
  else
    if v_id = public.meu_colaborador() and not ('admin' = any(p_funcoes)) then
      raise exception 'Você não pode tirar o seu próprio acesso de administrador.';
    end if;
    update public.colaboradores set nome = trim(p_nome), funcoes = p_funcoes where id = v_id and loja_id = v_loja;
    if not found then raise exception 'Colaborador não encontrado'; end if;
  end if;
  perform public._definir_acesso(v_id, p_usuario, nullif(p_senha, ''));
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- Permissões das funções: só usuários logados chamam as do app
-- ---------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.minha_loja(), public.meu_colaborador(), public.sou_admin(), public.dominio_login(),
  public.lancar(jsonb), public.cancelar_lancamento(text), public.confirmar_pagamento(text, text, text),
  public.editar_lancamento(text, jsonb, text), public.movimentar_estoque(text, text, numeric),
  public.novo_produto(text, text, numeric, numeric, numeric),
  public.corrigir_produto(text, text, text, numeric, numeric, numeric),
  public.excluir_produto(text), public.salvar_colaborador(text, text, text[], text, text)
to authenticated;

-- Funções criadas depois também nascem fechadas
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Atualização ao vivo entre aparelhos (Supabase Realtime)
-- ---------------------------------------------------------------------

alter publication supabase_realtime add table
  public.lojas, public.colaboradores, public.clientes, public.produtos,
  public.lancamentos, public.movimentacoes, public.alteracoes;
