-- Decisão 158 (08/12/2026): Munck com cadastro de clientes próprio, orçamento, foto e operador no apontamento,
-- e valores bloqueados para os operadores (pedido do Gabriel, 08/12).
-- * Cliente do munck é outro cadastro (não é a tabela Empresas de Vendas).
-- * Orçamento padrão, só muda o valor da hora (e o ajudante, cobrado à parte). Textos e foto do equipamento ficam no
--   modelo do orçamento (configuracoes 'munck_orcamento').
-- * Tudo que envolve valor (orçamento, valor da hora, fechamento, pacotes) só para quem tem a permissão individual
--   "Munck: aprovar": Gabriel, Pedro, Caio e Fabiano (quando tiver login). Acesso total não basta.
-- * Apontamento: escolhe o operador, horas > 0 e cliente obrigatórios, fotos do serviço (bucket 'munck').

-- 1) Clientes do munck
create table public.munck_clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) >= 2),
  razao_social text not null default '',
  documento text not null default '',
  inscricao_estadual text not null default '',
  contato text not null default '',
  telefone text not null default '',
  email text not null default '',
  endereco text not null default '',
  cidade text not null default '',
  prazo_dias integer check (prazo_dias is null or prazo_dias between 0 and 365),
  observacoes text not null default '',
  ativo boolean not null default true,
  empresa_origem_id uuid references public.empresas(id),
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index munck_clientes_nome_idx on public.munck_clientes (lower(trim(nome)));

-- Valor da hora por cliente: tabela separada para o operador não conseguir ler.
create table public.munck_cliente_precos (
  cliente_id uuid primary key references public.munck_clientes(id),
  valor_hora numeric(12,2) check (valor_hora is null or valor_hora >= 0),
  ajudante_valor_hora numeric(12,2) check (ajudante_valor_hora is null or ajudante_valor_hora >= 0),
  atualizado_por uuid default auth.uid() references public.usuarios(id),
  atualizado_em timestamptz not null default now()
);

-- 2) Orçamentos
create table public.munck_orcamentos (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  cliente_id uuid not null references public.munck_clientes(id),
  data date not null default current_date,
  validade_dias integer not null default 15 check (validade_dias between 1 and 365),
  valor_hora numeric(12,2) not null check (valor_hora >= 0),
  ajudante_valor_hora numeric(12,2) check (ajudante_valor_hora is null or ajudante_valor_hora >= 0),
  local text not null default '',
  servico text not null default '',
  previsao text not null default '',
  observacoes text not null default '',
  status text not null default 'emitido' check (status in ('emitido', 'aprovado', 'recusado', 'cancelado')),
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- 3) Fotos do serviço (opcionais) no apontamento
create table public.munck_apontamento_fotos (
  id uuid primary key default gen_random_uuid(),
  apontamento_id uuid not null references public.munck_apontamentos(id),
  caminho text not null unique,
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now()
);
create index munck_apontamento_fotos_ap_idx on public.munck_apontamento_fotos (apontamento_id);

alter table public.munck_agendamentos add column munck_cliente_id uuid references public.munck_clientes(id);
alter table public.munck_apontamentos add column munck_cliente_id uuid references public.munck_clientes(id);
alter table public.munck_apontamentos add column registrado_por uuid default auth.uid() references public.usuarios(id);
alter table public.munck_pacotes add column munck_cliente_id uuid references public.munck_clientes(id);

-- Dados de teste que já existem: a empresa usada no munck vira cliente do munck.
insert into public.munck_clientes (nome, razao_social, documento, inscricao_estadual, endereco, cidade, empresa_origem_id)
select e.nome_fantasia, coalesce(e.razao_social, ''), coalesce(e.cnpj, ''), coalesce(e.inscricao_estadual, ''),
  trim(both ', ' from concat_ws(', ', nullif(e.logradouro, ''), nullif(e.numero, ''), nullif(e.bairro, ''))),
  trim(both '/' from concat_ws('/', nullif(e.cidade, ''), nullif(e.uf, ''))), e.id
from public.empresas e
where e.id in (select empresa_id from public.munck_agendamentos union select empresa_id from public.munck_apontamentos
               union select empresa_id from public.munck_pacotes union select empresa_id from public.munck_valores)
on conflict do nothing;
update public.munck_agendamentos a set munck_cliente_id = c.id from public.munck_clientes c where c.empresa_origem_id = a.empresa_id;
update public.munck_apontamentos a set munck_cliente_id = c.id from public.munck_clientes c where c.empresa_origem_id = a.empresa_id;
update public.munck_pacotes a set munck_cliente_id = c.id from public.munck_clientes c where c.empresa_origem_id = a.empresa_id;
insert into public.munck_cliente_precos (cliente_id, valor_hora)
select c.id, v.valor_hora from public.munck_valores v join public.munck_clientes c on c.empresa_origem_id = v.empresa_id
on conflict do nothing;

create trigger munck_clientes_atualizado before update on public.munck_clientes for each row execute function tocar_atualizado_em();
create trigger munck_orcamentos_atualizado before update on public.munck_orcamentos for each row execute function tocar_atualizado_em();
create trigger munck_clientes_auditoria after insert or update on public.munck_clientes for each row execute function registrar_auditoria();
create trigger munck_cliente_precos_auditoria after insert or update on public.munck_cliente_precos for each row execute function registrar_auditoria();
create trigger munck_orcamentos_auditoria after insert or update on public.munck_orcamentos for each row execute function registrar_auditoria();
create trigger munck_apontamento_fotos_auditoria after insert on public.munck_apontamento_fotos for each row execute function registrar_auditoria();

-- 4) Leitura. Nome do cliente: quem usa o munck (o operador escolhe no apontamento). Valores: só "Munck: aprovar".
alter table public.munck_clientes enable row level security;
alter table public.munck_cliente_precos enable row level security;
alter table public.munck_orcamentos enable row level security;
alter table public.munck_apontamento_fotos enable row level security;
create policy munck_clientes_ler on public.munck_clientes for select to authenticated
  using (tem_permissao('munck', 'ler') or tem_permissao('financeiro', 'ler'));
create policy munck_cliente_precos_ler on public.munck_cliente_precos for select to authenticated using (munck_pode_fechar());
create policy munck_orcamentos_ler on public.munck_orcamentos for select to authenticated using (munck_pode_fechar());
create policy munck_apontamento_fotos_ler on public.munck_apontamento_fotos for select to authenticated
  using (tem_permissao('munck', 'ler') or tem_permissao('financeiro', 'ler') or criado_por = auth.uid());
grant select on public.munck_clientes, public.munck_cliente_precos, public.munck_orcamentos, public.munck_apontamento_fotos to authenticated;

alter policy munck_valores_ler on public.munck_valores using (munck_pode_fechar());
alter policy munck_pacotes_ler on public.munck_pacotes using (munck_pode_fechar() or tem_permissao('financeiro', 'ler'));

-- 5) Arquivos: fotos do serviço (quem aponta) e foto do equipamento (quem cuida dos valores).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('munck', 'munck', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy munck_arquivos_ler on storage.objects for select to authenticated
  using (bucket_id = 'munck' and (tem_permissao('munck', 'ler') or tem_permissao('financeiro', 'ler') or owner = auth.uid()));
create policy munck_arquivos_fotos on storage.objects for insert to authenticated
  with check (bucket_id = 'munck' and (storage.foldername(name))[1] = 'apontamentos' and tem_permissao('munck', 'criar'));
create policy munck_arquivos_equipamento on storage.objects for insert to authenticated
  with check (bucket_id = 'munck' and (storage.foldername(name))[1] = 'equipamento' and munck_pode_fechar());

-- 6) Funções
create or replace function public.munck_cliente_salvar(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p_dados->>'id', '')::uuid; v_nome text := trim(coalesce(p_dados->>'nome', ''));
begin
  if not munck_pode_fechar() then raise exception 'Só Gabriel, Pedro, Caio e Fabiano cadastram clientes do munck.'; end if;
  if length(v_nome) < 2 then raise exception 'Informe o nome do cliente.'; end if;
  if exists (select 1 from munck_clientes where lower(trim(nome)) = lower(v_nome) and id is distinct from v_id) then
    raise exception 'Já existe um cliente do munck com esse nome.';
  end if;
  if v_id is null then
    insert into munck_clientes (nome, razao_social, documento, inscricao_estadual, contato, telefone, email, endereco, cidade, prazo_dias, observacoes)
    values (v_nome, trim(coalesce(p_dados->>'razao_social', '')), trim(coalesce(p_dados->>'documento', '')), trim(coalesce(p_dados->>'inscricao_estadual', '')),
      trim(coalesce(p_dados->>'contato', '')), trim(coalesce(p_dados->>'telefone', '')), trim(coalesce(p_dados->>'email', '')),
      trim(coalesce(p_dados->>'endereco', '')), trim(coalesce(p_dados->>'cidade', '')), nullif(p_dados->>'prazo_dias', '')::integer,
      coalesce(p_dados->>'observacoes', ''))
    returning id into v_id;
  else
    update munck_clientes set nome = v_nome, razao_social = trim(coalesce(p_dados->>'razao_social', '')), documento = trim(coalesce(p_dados->>'documento', '')),
      inscricao_estadual = trim(coalesce(p_dados->>'inscricao_estadual', '')), contato = trim(coalesce(p_dados->>'contato', '')),
      telefone = trim(coalesce(p_dados->>'telefone', '')), email = trim(coalesce(p_dados->>'email', '')), endereco = trim(coalesce(p_dados->>'endereco', '')),
      cidade = trim(coalesce(p_dados->>'cidade', '')), prazo_dias = nullif(p_dados->>'prazo_dias', '')::integer, observacoes = coalesce(p_dados->>'observacoes', ''),
      ativo = coalesce((p_dados->>'ativo')::boolean, ativo)
    where id = v_id;
    if not found then raise exception 'Cliente não encontrado.'; end if;
  end if;
  if p_dados ? 'valor_hora' or p_dados ? 'ajudante_valor_hora' then
    insert into munck_cliente_precos (cliente_id, valor_hora, ajudante_valor_hora)
    values (v_id, nullif(p_dados->>'valor_hora', '')::numeric, nullif(p_dados->>'ajudante_valor_hora', '')::numeric)
    on conflict (cliente_id) do update set valor_hora = excluded.valor_hora, ajudante_valor_hora = excluded.ajudante_valor_hora,
      atualizado_por = auth.uid(), atualizado_em = now();
  end if;
  return v_id;
end $$;

-- Agendar: agora com o cliente do munck.
create or replace function public.munck_agendar(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v munck_agendamentos; v_id uuid := nullif(p_dados->>'id', '')::uuid; c munck_clientes; v_comp uuid; v_titulo text; v_ini timestamptz;
  v_hora time := nullif(p_dados->>'hora', '')::time; v_data date := (p_dados->>'data')::date; v_op uuid := nullif(p_dados->>'operador_id', '')::uuid;
  v_cid uuid := nullif(p_dados->>'munck_cliente_id', '')::uuid; v_cli text;
begin
  if not tem_permissao('munck', 'criar') then raise exception 'Sem permissão para agendar o munck.'; end if;
  if v_data is null then raise exception 'Informe o dia.'; end if;
  if v_cid is not null then select * into c from munck_clientes where id = v_cid; if not found then v_cid := null; end if; end if;
  v_cli := coalesce(c.nome, nullif(trim(p_dados->>'cliente_nome'), ''), '');
  if v_cli = '' then raise exception 'Informe o cliente.'; end if;
  if v_id is null then
    insert into munck_agendamentos (munck_cliente_id, cliente_nome, local, data, hora, operador_id, veiculo_id, descricao)
    values (v_cid, v_cli, coalesce(p_dados->>'local', ''), v_data, v_hora, v_op, nullif(p_dados->>'veiculo_id', '')::uuid, coalesce(p_dados->>'descricao', ''))
    returning * into v;
  else
    update munck_agendamentos set munck_cliente_id = v_cid, empresa_id = null, cliente_nome = v_cli, local = coalesce(p_dados->>'local', ''), data = v_data, hora = v_hora,
      operador_id = v_op, veiculo_id = nullif(p_dados->>'veiculo_id', '')::uuid, descricao = coalesce(p_dados->>'descricao', '')
    where id = v_id and status = 'agendado' returning * into v;
    if not found then raise exception 'Agendamento não encontrado ou já realizado/cancelado.'; end if;
  end if;
  v_titulo := left('Munck: ' || v.cliente_nome, 200);
  v_ini := munck_inicio(v.data, v.hora);
  if v.compromisso_id is null then
    insert into compromissos (titulo, inicio, fim, dia_inteiro, local, descricao, cor, criado_por)
    values (v_titulo, v_ini, v_ini + interval '1 hour', v.hora is null, nullif(v.local, ''), nullif(v.descricao, ''), 'amarelo', auth.uid())
    returning id into v_comp;
    update munck_agendamentos set compromisso_id = v_comp where id = v.id;
  else
    v_comp := v.compromisso_id;
    update compromissos set titulo = v_titulo, inicio = v_ini, fim = v_ini + interval '1 hour', dia_inteiro = v.hora is null,
      local = nullif(v.local, ''), descricao = nullif(v.descricao, ''), excluido_em = null where id = v_comp;
    update compromisso_participantes set removido_em = now() where compromisso_id = v_comp and removido_em is null
      and usuario_id not in (auth.uid(), coalesce(v.operador_id, auth.uid()));
  end if;
  insert into compromisso_participantes (compromisso_id, usuario_id) select v_comp, u from (select auth.uid() u union select v.operador_id) x where u is not null
  on conflict (compromisso_id, usuario_id) do update set removido_em = null, visto_em = case when compromisso_participantes.removido_em is null then compromisso_participantes.visto_em else null end;
  return v.id;
end $$;

-- Apontamento: operador escolhido, cliente e horas obrigatórios. Reenviar o mesmo id não duplica.
create or replace function public.munck_registrar_apontamento(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p_dados->>'id')::uuid; v_ag uuid := nullif(p_dados->>'agendamento_id', '')::uuid; a munck_agendamentos; c munck_clientes;
  v_cid uuid := nullif(p_dados->>'munck_cliente_id', '')::uuid; v_cli text; v_horas numeric := nullif(p_dados->>'horas', '')::numeric;
  v_op uuid := coalesce(nullif(p_dados->>'operador_id', '')::uuid, auth.uid());
begin
  if not tem_permissao('munck', 'criar') then raise exception 'Sem permissão para apontar serviço de munck.'; end if;
  if v_id is null then raise exception 'Apontamento sem identificação.'; end if;
  if exists (select 1 from munck_apontamentos where id = v_id) then return v_id; end if;
  if v_ag is not null then
    select * into a from munck_agendamentos where id = v_ag;
    if not found then v_ag := null; end if;
    v_cid := coalesce(v_cid, a.munck_cliente_id);
  end if;
  if v_cid is not null then select * into c from munck_clientes where id = v_cid; if not found then v_cid := null; end if; end if;
  v_cli := coalesce(c.nome, nullif(trim(p_dados->>'cliente_nome'), ''), a.cliente_nome, '');
  if v_cli = '' then raise exception 'Informe o cliente.'; end if;
  if v_horas is null or v_horas <= 0 then raise exception 'Informe as horas trabalhadas.'; end if;
  if v_horas > 24 then raise exception 'Horas trabalhadas acima de 24 no dia.'; end if;
  if not exists (select 1 from usuarios where id = v_op and ativo) then raise exception 'Operador inválido.'; end if;
  if coalesce(p_dados->>'assinatura', '') = '' then raise exception 'Falta a assinatura do responsável.'; end if;
  insert into munck_apontamentos (id, agendamento_id, munck_cliente_id, cliente_nome, local, data, inicio, fim, intervalo_min, horas, descricao,
    responsavel_nome, responsavel_documento, assinatura, assinado_em, operador_id, registrado_por, veiculo_id)
  values (v_id, v_ag, v_cid, v_cli, coalesce(p_dados->>'local', a.local, ''), (p_dados->>'data')::date, nullif(p_dados->>'inicio', '')::time,
    nullif(p_dados->>'fim', '')::time, coalesce(nullif(p_dados->>'intervalo_min', '')::integer, 0), v_horas,
    coalesce(p_dados->>'descricao', ''), trim(p_dados->>'responsavel_nome'), coalesce(p_dados->>'responsavel_documento', ''),
    p_dados->>'assinatura', coalesce(nullif(p_dados->>'assinado_em', '')::timestamptz, now()), v_op, auth.uid(),
    coalesce(nullif(p_dados->>'veiculo_id', '')::uuid, a.veiculo_id));
  if v_ag is not null then update munck_agendamentos set status = 'realizado' where id = v_ag and status = 'agendado'; end if;
  return v_id;
end $$;

-- Foto do serviço já enviada para o bucket: liga ao apontamento (repetir não duplica).
create or replace function public.munck_foto_registrar(p_apontamento uuid, p_caminho text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tem_permissao('munck', 'criar') then raise exception 'Sem permissão.'; end if;
  if not exists (select 1 from munck_apontamentos where id = p_apontamento) then raise exception 'Apontamento não encontrado.'; end if;
  if p_caminho is null or p_caminho not like 'apontamentos/' || p_apontamento::text || '/%' then raise exception 'Caminho da foto inválido.'; end if;
  insert into munck_apontamento_fotos (apontamento_id, caminho) values (p_apontamento, p_caminho) on conflict (caminho) do nothing;
end $$;

create or replace function public.munck_corrigir_apontamento(p_id uuid, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c munck_clientes;
begin
  if not tem_permissao('munck', 'editar') then raise exception 'Sem permissão para corrigir apontamentos.'; end if;
  if nullif(p_dados->>'munck_cliente_id', '') is not null then
    select * into c from munck_clientes where id = (p_dados->>'munck_cliente_id')::uuid;
    if not found then raise exception 'Cliente não encontrado.'; end if;
  end if;
  if nullif(p_dados->>'horas', '') is not null and ((p_dados->>'horas')::numeric <= 0 or (p_dados->>'horas')::numeric > 24) then
    raise exception 'Horas inválidas.';
  end if;
  update munck_apontamentos set
    data = coalesce(nullif(p_dados->>'data', '')::date, data),
    inicio = case when p_dados ? 'inicio' then nullif(p_dados->>'inicio', '')::time else inicio end,
    fim = case when p_dados ? 'fim' then nullif(p_dados->>'fim', '')::time else fim end,
    intervalo_min = coalesce(nullif(p_dados->>'intervalo_min', '')::integer, intervalo_min),
    horas = coalesce(nullif(p_dados->>'horas', '')::numeric, horas),
    descricao = coalesce(p_dados->>'descricao', descricao),
    local = coalesce(p_dados->>'local', local),
    operador_id = coalesce(nullif(p_dados->>'operador_id', '')::uuid, operador_id),
    munck_cliente_id = coalesce(c.id, munck_cliente_id),
    cliente_nome = coalesce(c.nome, nullif(trim(p_dados->>'cliente_nome'), ''), cliente_nome)
  where id = p_id and status = 'aberto';
  if not found then raise exception 'Só dá para corrigir apontamento aberto (ainda não fechado em pacote).'; end if;
end $$;

-- Valor por empresa (decisão 150) fica só para quem cuida dos valores.
create or replace function public.munck_definir_valor(p_empresa uuid, p_valor numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not munck_pode_fechar() then raise exception 'Sem permissão.'; end if;
  if p_valor is null or p_valor < 0 then raise exception 'Valor inválido.'; end if;
  insert into munck_valores (empresa_id, valor_hora) values (p_empresa, p_valor)
  on conflict (empresa_id) do update set valor_hora = excluded.valor_hora, atualizado_por = auth.uid(), atualizado_em = now();
end $$;

-- Fechar o pacote: agrupa pelo cliente do munck (ou pelo nome digitado). Dá para ligar ao cadastro na hora de fechar.
create or replace function public.munck_fechar_pacote(p_ids uuid[], p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_n integer; v_horas numeric; v_valor numeric := (p_dados->>'valor_hora')::numeric; v_cid uuid; v_cli text;
  v_extras numeric := coalesce(nullif(p_dados->>'extras', '')::numeric, 0); v_total numeric; v_dias text; v_titulo text;
  c munck_clientes; v_rec uuid; v_pac uuid;
begin
  if not munck_pode_fechar() then raise exception 'Só Gabriel, Pedro, Caio e Fabiano fecham o pacote do munck (permissão "Munck: aprovar").'; end if;
  if p_ids is null or array_length(p_ids, 1) is null then raise exception 'Escolha os apontamentos.'; end if;
  perform 1 from munck_apontamentos where id = any(p_ids) for update;
  if (select count(*) from munck_apontamentos where id = any(p_ids) and status = 'aberto') <> array_length(p_ids, 1) then
    raise exception 'Algum apontamento já foi fechado ou cancelado. Atualize a tela.';
  end if;
  select count(distinct coalesce(munck_cliente_id::text, 'nome:' || lower(trim(cliente_nome)))), sum(horas), min(munck_cliente_id::text)::uuid, min(cliente_nome)
    into v_n, v_horas, v_cid, v_cli
    from munck_apontamentos where id = any(p_ids);
  if v_n <> 1 then raise exception 'O pacote é de um cliente só.'; end if;
  v_cid := coalesce(nullif(p_dados->>'munck_cliente_id', '')::uuid, v_cid);
  if v_cid is not null then
    select * into c from munck_clientes where id = v_cid;
    if not found then raise exception 'Cliente do munck não encontrado.'; end if;
    v_cli := coalesce(nullif(c.razao_social, ''), c.nome);
  end if;
  if v_valor is null or v_valor < 0 then raise exception 'Informe o valor da hora.'; end if;
  if v_extras < 0 then raise exception 'Extras inválidos.'; end if;
  v_total := round(v_horas * v_valor + v_extras, 2);
  if v_total <= 0 then raise exception 'O pacote ficou sem valor.'; end if;
  select string_agg(to_char(d, 'DD/MM'), ', ' order by d) into v_dias from (select distinct data d from munck_apontamentos where id = any(p_ids)) x;
  v_titulo := 'Serviço de munck: ' || num_br(v_horas) || 'h a R$ ' || reais(v_valor) || '/h (dias ' || v_dias || ')'
    || case when v_extras > 0 then ' + ' || coalesce(nullif(trim(p_dados->>'extras_descricao'), ''), 'extras') || ' R$ ' || reais(v_extras) else '' end;
  insert into fin_receber (origem, empresa_id, cliente_nome, cliente_cnpj, titulo, pedido_cliente, valor_total, prazo_dias)
  values ('avulso', null, v_cli, coalesce(c.documento, ''), left(v_titulo, 500), coalesce(p_dados->>'pedido_cliente', ''), v_total, c.prazo_dias)
  returning id into v_rec;
  insert into fin_receber_eventos (receber_id, tipo, descricao, dados)
  values (v_rec, 'criado', 'Pacote de munck fechado (' || array_length(p_ids, 1) || ' apontamento(s))', jsonb_build_object('valor', v_total, 'horas', v_horas));
  insert into munck_pacotes (munck_cliente_id, cliente_nome, horas, valor_hora, extras, extras_descricao, valor_total, observacoes, receber_id)
  values (v_cid, v_cli, v_horas, v_valor, v_extras, coalesce(p_dados->>'extras_descricao', ''), v_total, coalesce(p_dados->>'observacoes', ''), v_rec)
  returning id into v_pac;
  update munck_apontamentos set status = 'fechado', pacote_id = v_pac, munck_cliente_id = coalesce(v_cid, munck_cliente_id),
    cliente_nome = coalesce(c.nome, cliente_nome) where id = any(p_ids);
  if v_cid is not null and coalesce((p_dados->>'guardar_valor')::boolean, true) then
    insert into munck_cliente_precos (cliente_id, valor_hora) values (v_cid, v_valor)
    on conflict (cliente_id) do update set valor_hora = excluded.valor_hora, atualizado_por = auth.uid(), atualizado_em = now();
  end if;
  return v_pac;
end $$;

create or replace function public.munck_pacotes_listar()
returns table (id uuid, empresa_id uuid, cliente_nome text, horas numeric, valor_hora numeric, extras numeric, extras_descricao text,
  valor_total numeric, criado_em timestamptz, criado_por_nome text, receber_id uuid, situacao text, apontamentos integer)
language sql stable security definer set search_path = public as $$
  select p.id, p.munck_cliente_id, p.cliente_nome, p.horas, p.valor_hora, p.extras, p.extras_descricao, p.valor_total, p.criado_em, u.nome, p.receber_id,
    case when r.status = 'cancelado' then 'Cancelado no Financeiro'
         when r.status = 'concluido' then 'Pago'
         when exists (select 1 from fin_notas n where n.receber_id = r.id and n.status = 'emitida') then 'NF emitida'
         when exists (select 1 from fin_notas n where n.receber_id = r.id and n.status = 'solicitada') then 'NF pedida ao escritório'
         else 'Aguardando NF' end,
    (select count(*)::integer from munck_apontamentos a where a.pacote_id = p.id)
  from munck_pacotes p
  left join fin_receber r on r.id = p.receber_id
  left join usuarios u on u.id = p.criado_por
  where munck_pode_fechar() or tem_permissao('financeiro', 'ler')
  order by p.criado_em desc;
$$;

-- Orçamento: número MK-AA-NNN por ano.
create or replace function public.munck_orcamento_salvar(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p_dados->>'id', '')::uuid; v_data date := coalesce(nullif(p_dados->>'data', '')::date, current_date);
  v_cid uuid := nullif(p_dados->>'cliente_id', '')::uuid; v_valor numeric := nullif(p_dados->>'valor_hora', '')::numeric; v_num text; v_seq integer;
begin
  if not munck_pode_fechar() then raise exception 'Só Gabriel, Pedro, Caio e Fabiano fazem orçamento do munck.'; end if;
  if v_cid is null or not exists (select 1 from munck_clientes where id = v_cid) then raise exception 'Escolha o cliente.'; end if;
  if v_valor is null or v_valor < 0 then raise exception 'Informe o valor da hora.'; end if;
  if v_id is null then
    perform pg_advisory_xact_lock(hashtext('munck_orcamento_numero'));
    select coalesce(max(split_part(numero, '-', 3)::integer), 0) + 1 into v_seq from munck_orcamentos where numero like 'MK-' || to_char(v_data, 'YY') || '-%';
    v_num := 'MK-' || to_char(v_data, 'YY') || '-' || lpad(v_seq::text, 3, '0');
    insert into munck_orcamentos (numero, cliente_id, data, validade_dias, valor_hora, ajudante_valor_hora, local, servico, previsao, observacoes)
    values (v_num, v_cid, v_data, coalesce(nullif(p_dados->>'validade_dias', '')::integer, 15), v_valor, nullif(p_dados->>'ajudante_valor_hora', '')::numeric,
      coalesce(p_dados->>'local', ''), coalesce(p_dados->>'servico', ''), coalesce(p_dados->>'previsao', ''), coalesce(p_dados->>'observacoes', ''))
    returning id into v_id;
  else
    update munck_orcamentos set cliente_id = v_cid, data = v_data, validade_dias = coalesce(nullif(p_dados->>'validade_dias', '')::integer, validade_dias),
      valor_hora = v_valor, ajudante_valor_hora = nullif(p_dados->>'ajudante_valor_hora', '')::numeric, local = coalesce(p_dados->>'local', ''),
      servico = coalesce(p_dados->>'servico', ''), previsao = coalesce(p_dados->>'previsao', ''), observacoes = coalesce(p_dados->>'observacoes', '')
    where id = v_id and status <> 'cancelado';
    if not found then raise exception 'Orçamento não encontrado ou cancelado.'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.munck_orcamento_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare o munck_orcamentos;
begin
  if not munck_pode_fechar() then raise exception 'Sem permissão.'; end if;
  if p_status not in ('emitido', 'aprovado', 'recusado', 'cancelado') then raise exception 'Situação inválida.'; end if;
  update munck_orcamentos set status = p_status where id = p_id returning * into o;
  if not found then raise exception 'Orçamento não encontrado.'; end if;
  -- Aprovado: o valor da hora passa a ser o do cliente (usado no fechamento).
  if p_status = 'aprovado' then
    insert into munck_cliente_precos (cliente_id, valor_hora, ajudante_valor_hora) values (o.cliente_id, o.valor_hora, o.ajudante_valor_hora)
    on conflict (cliente_id) do update set valor_hora = excluded.valor_hora,
      ajudante_valor_hora = coalesce(excluded.ajudante_valor_hora, munck_cliente_precos.ajudante_valor_hora), atualizado_por = auth.uid(), atualizado_em = now();
  end if;
end $$;

-- Modelo do orçamento (textos, dados do equipamento e foto). Fica em configuracoes, chave 'munck_orcamento'.
create or replace function public.munck_salvar_modelo(p_valor jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not munck_pode_fechar() then raise exception 'Sem permissão.'; end if;
  if p_valor is null or jsonb_typeof(p_valor) <> 'object' then raise exception 'Modelo inválido.'; end if;
  insert into configuracoes (chave, valor) values ('munck_orcamento', p_valor)
  on conflict (chave) do update set valor = excluded.valor, atualizado_em = now();
end $$;

revoke execute on function public.munck_cliente_salvar(jsonb), public.munck_foto_registrar(uuid, text), public.munck_orcamento_salvar(jsonb),
  public.munck_orcamento_status(uuid, text), public.munck_salvar_modelo(jsonb) from public, anon;
grant execute on function public.munck_cliente_salvar(jsonb), public.munck_foto_registrar(uuid, text), public.munck_orcamento_salvar(jsonb),
  public.munck_orcamento_status(uuid, text), public.munck_salvar_modelo(jsonb) to authenticated;

-- 7) Valores do munck: Gabriel, Pedro e agora o Caio (o Fabiano recebe quando tiver login).
insert into public.usuario_permissoes (usuario_id, permissao_id, concedida)
select u.id, pm.id, true from usuarios u join permissoes pm on pm.modulo = 'munck' and pm.acao = 'aprovar'
where u.email = 'caio.silva@fabriacobrasil.com.br'
on conflict (usuario_id, permissao_id) do update set concedida = true;
