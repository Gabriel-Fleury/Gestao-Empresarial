-- =====================================================================
-- Cria as contas de login da equipe, com senha provisória
--
-- Rode no SQL Editor do Supabase DEPOIS de copiar os dados (npm run copiar-dados).
-- Para cada colaborador que tem nome de usuário mas ainda não tem conta,
-- cria a conta e mostra a senha provisória na tabela de resultado.
-- Anote as senhas: cada pessoa troca a sua em "Trocar senha" no menu.
-- Pode rodar de novo sem problema: quem já tem conta é pulado.
-- =====================================================================

create temporary table if not exists acessos_criados (usuario text, senha_provisoria text);
truncate acessos_criados;

do $$
declare
  c record;
  v_senha text;
begin
  for c in select * from public.colaboradores where usuario is not null and user_id is null and ativo order by nome loop
    -- 8 letras e números fáceis de ler (sem 0/O, 1/l)
    v_senha := (select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + floor(random() * 31)::int, 1), '') from generate_series(1, 8));
    update public.colaboradores
    set user_id = public._criar_conta_login(c.usuario || '@' || public.dominio_login(), v_senha)
    where id = c.id;
    insert into acessos_criados values (c.usuario, v_senha);
  end loop;
end $$;

select * from acessos_criados;
