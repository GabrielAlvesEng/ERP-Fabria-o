-- Decisão 150 (08/12/2026): página Munck (docs/PLANEJAMENTO_MUNCK_LASER_DOBRA.md).
-- Agenda dos serviços (que também entra na Agenda do operador), apontamento em campo com assinatura do responsável
-- (feito no celular, funciona sem sinal e é enviado depois) e fechamento do pacote de horas por cliente, que vira um
-- faturamento avulso no À receber do Financeiro. Munck não tem ligação com propostas (Gabriel, 08/12).
-- Valor da hora por cliente; sem hora mínima. Fechar pacote: só quem tem a permissão individual munck.aprovar
-- (Gabriel, Pedro e Fabiano por enquanto), mesmo quem tem acesso total.

insert into public.permissoes (modulo, acao) values
  ('munck','ler'), ('munck','criar'), ('munck','editar'), ('munck','aprovar')
on conflict do nothing;

-- Número em texto no formato brasileiro, sem zeros sobrando: 18.50 → "18,5"; 18.00 → "18".
create or replace function public.num_br(p numeric) returns text
language sql immutable as $$ select replace(rtrim(rtrim(round(p, 3)::text, '0'), '.'), '.', ',') $$;

-- Valor da hora do munck por cliente (resposta 1: muda por cliente).
create table public.munck_valores (
  empresa_id uuid primary key references public.empresas(id),
  valor_hora numeric(12,2) not null check (valor_hora >= 0),
  atualizado_por uuid default auth.uid() references public.usuarios(id),
  atualizado_em timestamptz not null default now()
);

create table public.munck_agendamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid references public.empresas(id),
  cliente_nome text not null check (length(trim(cliente_nome)) >= 1),
  local text not null default '',
  data date not null,
  hora time,
  operador_id uuid references public.usuarios(id),
  veiculo_id uuid references public.ref_veiculos(id),
  descricao text not null default '',
  status text not null default 'agendado' check (status in ('agendado', 'realizado', 'cancelado')),
  cancelado_motivo text not null default '',
  compromisso_id uuid references public.compromissos(id),
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index munck_agendamentos_data_idx on public.munck_agendamentos (data);

create table public.munck_pacotes (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid references public.empresas(id),
  cliente_nome text not null,
  horas numeric(8,2) not null check (horas > 0),
  valor_hora numeric(12,2) not null check (valor_hora >= 0),
  extras numeric(12,2) not null default 0 check (extras >= 0),
  extras_descricao text not null default '',
  valor_total numeric(14,2) not null check (valor_total > 0),
  observacoes text not null default '',
  receber_id uuid references public.fin_receber(id),
  criado_por uuid default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now()
);

-- O id vem do celular (o apontamento pode ser feito sem sinal e enviado depois; reenviar não duplica).
create table public.munck_apontamentos (
  id uuid primary key,
  agendamento_id uuid references public.munck_agendamentos(id),
  empresa_id uuid references public.empresas(id),
  cliente_nome text not null check (length(trim(cliente_nome)) >= 1),
  local text not null default '',
  data date not null,
  inicio time,
  fim time,
  intervalo_min integer not null default 0 check (intervalo_min between 0 and 1440),
  horas numeric(6,2) not null check (horas > 0 and horas <= 24),
  descricao text not null default '',
  responsavel_nome text not null check (length(trim(responsavel_nome)) >= 2),
  responsavel_documento text not null default '',
  assinatura text not null check (assinatura like 'data:image/png;base64,%' and length(assinatura) < 400000),
  assinado_em timestamptz not null,
  operador_id uuid not null default auth.uid() references public.usuarios(id),
  veiculo_id uuid references public.ref_veiculos(id),
  status text not null default 'aberto' check (status in ('aberto', 'fechado', 'cancelado')),
  cancelado_motivo text not null default '',
  pacote_id uuid references public.munck_pacotes(id),
  enviado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index munck_apontamentos_cliente_idx on public.munck_apontamentos (empresa_id, status);

create trigger munck_agendamentos_atualizado before update on public.munck_agendamentos for each row execute function tocar_atualizado_em();
create trigger munck_apontamentos_atualizado before update on public.munck_apontamentos for each row execute function tocar_atualizado_em();
create trigger munck_agendamentos_auditoria after insert or update on public.munck_agendamentos for each row execute function registrar_auditoria();
create trigger munck_apontamentos_auditoria after insert or update on public.munck_apontamentos for each row execute function registrar_auditoria();
create trigger munck_pacotes_auditoria after insert or update on public.munck_pacotes for each row execute function registrar_auditoria();
create trigger munck_valores_auditoria after insert or update on public.munck_valores for each row execute function registrar_auditoria();

-- Leitura: quem tem o Munck ou o Financeiro (o pedido avulso mostra os apontamentos). Gravação só pelas funções.
alter table public.munck_valores enable row level security;
alter table public.munck_agendamentos enable row level security;
alter table public.munck_apontamentos enable row level security;
alter table public.munck_pacotes enable row level security;
create policy munck_valores_ler on public.munck_valores for select to authenticated using (tem_permissao('munck', 'ler'));
create policy munck_agendamentos_ler on public.munck_agendamentos for select to authenticated using (tem_permissao('munck', 'ler'));
create policy munck_apontamentos_ler on public.munck_apontamentos for select to authenticated
  using (tem_permissao('munck', 'ler') or tem_permissao('financeiro', 'ler') or operador_id = auth.uid());
create policy munck_pacotes_ler on public.munck_pacotes for select to authenticated using (tem_permissao('munck', 'ler') or tem_permissao('financeiro', 'ler'));
grant select on public.munck_valores, public.munck_agendamentos, public.munck_apontamentos, public.munck_pacotes to authenticated;

-- Fechar pacote: permissão individual (não vale o acesso total), resposta 4 do Gabriel.
create or replace function public.munck_pode_fechar() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from usuario_permissoes up join permissoes pm on pm.id = up.permissao_id join usuarios u on u.id = up.usuario_id
                  where up.usuario_id = auth.uid() and u.ativo and up.concedida and pm.modulo = 'munck' and pm.acao = 'aprovar');
$$;

-- Horário do agendamento no fuso de Brasília.
create or replace function public.munck_inicio(p_data date, p_hora time) returns timestamptz
language sql immutable as $$ select ((p_data + coalesce(p_hora, '07:00'::time))::timestamp at time zone 'America/Sao_Paulo') $$;

-- Agendar (novo ou alterar). Também cria ou atualiza o compromisso na Agenda do operador (e de quem agendou).
create or replace function public.munck_agendar(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v munck_agendamentos; v_id uuid := nullif(p_dados->>'id', '')::uuid; e empresas; v_comp uuid; v_titulo text; v_ini timestamptz;
  v_hora time := nullif(p_dados->>'hora', '')::time; v_data date := (p_dados->>'data')::date; v_op uuid := nullif(p_dados->>'operador_id', '')::uuid;
  v_emp uuid := nullif(p_dados->>'empresa_id', '')::uuid; v_cli text;
begin
  if not tem_permissao('munck', 'criar') then raise exception 'Sem permissão para agendar o munck.'; end if;
  if v_data is null then raise exception 'Informe o dia.'; end if;
  if v_emp is not null then select * into e from empresas where id = v_emp; end if;
  v_cli := coalesce(nullif(trim(p_dados->>'cliente_nome'), ''), e.nome_fantasia, '');
  if v_cli = '' then raise exception 'Informe o cliente.'; end if;
  if v_id is null then
    insert into munck_agendamentos (empresa_id, cliente_nome, local, data, hora, operador_id, veiculo_id, descricao)
    values (v_emp, v_cli, coalesce(p_dados->>'local', ''), v_data, v_hora, v_op, nullif(p_dados->>'veiculo_id', '')::uuid, coalesce(p_dados->>'descricao', ''))
    returning * into v;
  else
    update munck_agendamentos set empresa_id = v_emp, cliente_nome = v_cli, local = coalesce(p_dados->>'local', ''), data = v_data, hora = v_hora,
      operador_id = v_op, veiculo_id = nullif(p_dados->>'veiculo_id', '')::uuid, descricao = coalesce(p_dados->>'descricao', '')
    where id = v_id and status = 'agendado' returning * into v;
    if not found then raise exception 'Agendamento não encontrado ou já realizado/cancelado.'; end if;
  end if;
  -- Agenda: um compromisso com o operador e quem agendou (os lembretes da Agenda avisam).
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

create or replace function public.munck_cancelar_agendamento(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare v munck_agendamentos;
begin
  if not tem_permissao('munck', 'criar') then raise exception 'Sem permissão.'; end if;
  update munck_agendamentos set status = 'cancelado', cancelado_motivo = coalesce(p_motivo, '') where id = p_id and status = 'agendado' returning * into v;
  if not found then raise exception 'Agendamento não encontrado ou já realizado.'; end if;
  if v.compromisso_id is not null then update compromissos set excluido_em = now() where id = v.compromisso_id; end if;
end $$;

-- Apontamento em campo (pode chegar horas depois, quando o celular pega sinal). Reenviar o mesmo id não duplica.
create or replace function public.munck_registrar_apontamento(p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p_dados->>'id')::uuid; v_ag uuid := nullif(p_dados->>'agendamento_id', '')::uuid; a munck_agendamentos; e empresas;
  v_emp uuid := nullif(p_dados->>'empresa_id', '')::uuid; v_cli text;
begin
  if not tem_permissao('munck', 'criar') then raise exception 'Sem permissão para apontar serviço de munck.'; end if;
  if v_id is null then raise exception 'Apontamento sem identificação.'; end if;
  if exists (select 1 from munck_apontamentos where id = v_id) then return v_id; end if;
  if v_ag is not null then
    select * into a from munck_agendamentos where id = v_ag;
    if not found then v_ag := null; end if;
    v_emp := coalesce(v_emp, a.empresa_id);
  end if;
  if v_emp is not null then select * into e from empresas where id = v_emp; end if;
  v_cli := coalesce(nullif(trim(p_dados->>'cliente_nome'), ''), a.cliente_nome, e.nome_fantasia, '');
  if v_cli = '' then raise exception 'Informe o cliente.'; end if;
  if coalesce(p_dados->>'assinatura', '') = '' then raise exception 'Falta a assinatura do responsável.'; end if;
  insert into munck_apontamentos (id, agendamento_id, empresa_id, cliente_nome, local, data, inicio, fim, intervalo_min, horas, descricao,
    responsavel_nome, responsavel_documento, assinatura, assinado_em, operador_id, veiculo_id)
  values (v_id, v_ag, v_emp, v_cli, coalesce(p_dados->>'local', a.local, ''), (p_dados->>'data')::date, nullif(p_dados->>'inicio', '')::time,
    nullif(p_dados->>'fim', '')::time, coalesce(nullif(p_dados->>'intervalo_min', '')::integer, 0), (p_dados->>'horas')::numeric,
    coalesce(p_dados->>'descricao', ''), trim(p_dados->>'responsavel_nome'), coalesce(p_dados->>'responsavel_documento', ''),
    p_dados->>'assinatura', coalesce(nullif(p_dados->>'assinado_em', '')::timestamptz, now()), auth.uid(), coalesce(nullif(p_dados->>'veiculo_id', '')::uuid, a.veiculo_id));
  if v_ag is not null then update munck_agendamentos set status = 'realizado' where id = v_ag and status = 'agendado'; end if;
  return v_id;
end $$;

-- Correção (só a Administração do Munck, apontamento ainda aberto). A auditoria guarda o antes e o depois.
create or replace function public.munck_corrigir_apontamento(p_id uuid, p_dados jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tem_permissao('munck', 'editar') then raise exception 'Sem permissão para corrigir apontamentos.'; end if;
  update munck_apontamentos set
    data = coalesce(nullif(p_dados->>'data', '')::date, data),
    inicio = case when p_dados ? 'inicio' then nullif(p_dados->>'inicio', '')::time else inicio end,
    fim = case when p_dados ? 'fim' then nullif(p_dados->>'fim', '')::time else fim end,
    intervalo_min = coalesce(nullif(p_dados->>'intervalo_min', '')::integer, intervalo_min),
    horas = coalesce(nullif(p_dados->>'horas', '')::numeric, horas),
    descricao = coalesce(p_dados->>'descricao', descricao),
    local = coalesce(p_dados->>'local', local),
    empresa_id = case when p_dados ? 'empresa_id' then nullif(p_dados->>'empresa_id', '')::uuid else empresa_id end,
    cliente_nome = coalesce(nullif(trim(p_dados->>'cliente_nome'), ''), cliente_nome)
  where id = p_id and status = 'aberto';
  if not found then raise exception 'Só dá para corrigir apontamento aberto (ainda não fechado em pacote).'; end if;
end $$;

create or replace function public.munck_cancelar_apontamento(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not tem_permissao('munck', 'editar') then raise exception 'Sem permissão.'; end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then raise exception 'Escreva o motivo.'; end if;
  update munck_apontamentos set status = 'cancelado', cancelado_motivo = trim(p_motivo) where id = p_id and status = 'aberto';
  if not found then raise exception 'Só dá para cancelar apontamento aberto.'; end if;
end $$;

create or replace function public.munck_definir_valor(p_empresa uuid, p_valor numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (munck_pode_fechar() or tem_permissao('munck', 'editar')) then raise exception 'Sem permissão.'; end if;
  if p_valor is null or p_valor < 0 then raise exception 'Valor inválido.'; end if;
  insert into munck_valores (empresa_id, valor_hora) values (p_empresa, p_valor)
  on conflict (empresa_id) do update set valor_hora = excluded.valor_hora, atualizado_por = auth.uid(), atualizado_em = now();
end $$;

-- Fechar o pacote de um cliente: soma as horas, multiplica pelo valor da hora, soma extras e manda para o Financeiro
-- como faturamento avulso (À receber), com os dias na descrição.
create or replace function public.munck_fechar_pacote(p_ids uuid[], p_dados jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_emp uuid; v_cli text; v_n integer; v_horas numeric; v_valor numeric := (p_dados->>'valor_hora')::numeric;
  v_extras numeric := coalesce(nullif(p_dados->>'extras', '')::numeric, 0); v_total numeric; v_dias text; v_titulo text;
  e empresas; cf clientes_faturamento; v_rec uuid; v_pac uuid;
begin
  if not munck_pode_fechar() then raise exception 'Só Gabriel, Pedro e Fabiano fecham o pacote do munck (permissão "Munck: aprovar").'; end if;
  if p_ids is null or array_length(p_ids, 1) is null then raise exception 'Escolha os apontamentos.'; end if;
  perform 1 from munck_apontamentos where id = any(p_ids) for update;
  select count(*), count(distinct coalesce(empresa_id::text, lower(trim(cliente_nome)))), sum(horas), min(empresa_id::text)::uuid, min(cliente_nome)
    into v_n, v_n, v_horas, v_emp, v_cli
    from munck_apontamentos where id = any(p_ids) and status = 'aberto';
  if (select count(*) from munck_apontamentos where id = any(p_ids) and status = 'aberto') <> array_length(p_ids, 1) then
    raise exception 'Algum apontamento já foi fechado ou cancelado. Atualize a tela.';
  end if;
  if v_n <> 1 then raise exception 'O pacote é de um cliente só.'; end if;
  if v_valor is null or v_valor < 0 then raise exception 'Informe o valor da hora.'; end if;
  if v_extras < 0 then raise exception 'Extras inválidos.'; end if;
  v_total := round(v_horas * v_valor + v_extras, 2);
  if v_total <= 0 then raise exception 'O pacote ficou sem valor.'; end if;
  if v_emp is not null then
    select * into e from empresas where id = v_emp;
    select * into cf from clientes_faturamento where empresa_id = v_emp;
    v_cli := coalesce(nullif(e.razao_social, ''), e.nome_fantasia, v_cli);
  end if;
  select string_agg(to_char(d, 'DD/MM'), ', ' order by d) into v_dias from (select distinct data d from munck_apontamentos where id = any(p_ids)) x;
  v_titulo := 'Serviço de munck: ' || num_br(v_horas) || 'h a R$ ' || reais(v_valor) || '/h (dias ' || v_dias || ')'
    || case when v_extras > 0 then ' + ' || coalesce(nullif(trim(p_dados->>'extras_descricao'), ''), 'extras') || ' R$ ' || reais(v_extras) else '' end;
  insert into fin_receber (origem, empresa_id, cliente_nome, cliente_cnpj, titulo, pedido_cliente, valor_total, prazo_dias)
  values ('avulso', v_emp, v_cli, coalesce(e.cnpj, ''), left(v_titulo, 500), coalesce(p_dados->>'pedido_cliente', ''), v_total, cf.prazo_dias)
  returning id into v_rec;
  insert into fin_receber_eventos (receber_id, tipo, descricao, dados)
  values (v_rec, 'criado', 'Pacote de munck fechado (' || array_length(p_ids, 1) || ' apontamento(s))', jsonb_build_object('valor', v_total, 'horas', v_horas));
  insert into munck_pacotes (empresa_id, cliente_nome, horas, valor_hora, extras, extras_descricao, valor_total, observacoes, receber_id)
  values (v_emp, v_cli, v_horas, v_valor, v_extras, coalesce(p_dados->>'extras_descricao', ''), v_total, coalesce(p_dados->>'observacoes', ''), v_rec)
  returning id into v_pac;
  update munck_apontamentos set status = 'fechado', pacote_id = v_pac where id = any(p_ids);
  if v_emp is not null and not exists (select 1 from munck_valores where empresa_id = v_emp) then
    insert into munck_valores (empresa_id, valor_hora) values (v_emp, v_valor);
  end if;
  return v_pac;
end $$;

-- Pacotes com a situação que vem do Financeiro (quem fecha o pacote não precisa ler o Financeiro).
create or replace function public.munck_pacotes_listar()
returns table (id uuid, empresa_id uuid, cliente_nome text, horas numeric, valor_hora numeric, extras numeric, extras_descricao text,
  valor_total numeric, criado_em timestamptz, criado_por_nome text, receber_id uuid, situacao text, apontamentos integer)
language sql stable security definer set search_path = public as $$
  select p.id, p.empresa_id, p.cliente_nome, p.horas, p.valor_hora, p.extras, p.extras_descricao, p.valor_total, p.criado_em, u.nome, p.receber_id,
    case when r.status = 'cancelado' then 'Cancelado no Financeiro'
         when r.status = 'concluido' then 'Pago'
         when exists (select 1 from fin_notas n where n.receber_id = r.id and n.status = 'emitida') then 'NF emitida'
         when exists (select 1 from fin_notas n where n.receber_id = r.id and n.status = 'solicitada') then 'NF pedida ao escritório'
         else 'Aguardando NF' end,
    (select count(*)::integer from munck_apontamentos a where a.pacote_id = p.id)
  from munck_pacotes p
  left join fin_receber r on r.id = p.receber_id
  left join usuarios u on u.id = p.criado_por
  where tem_permissao('munck', 'ler') or tem_permissao('financeiro', 'ler')
  order by p.criado_em desc;
$$;

revoke execute on function public.munck_pode_fechar(), public.munck_agendar(jsonb), public.munck_cancelar_agendamento(uuid, text),
  public.munck_registrar_apontamento(jsonb), public.munck_corrigir_apontamento(uuid, jsonb), public.munck_cancelar_apontamento(uuid, text),
  public.munck_definir_valor(uuid, numeric), public.munck_fechar_pacote(uuid[], jsonb), public.munck_pacotes_listar() from public, anon;
grant execute on function public.munck_pode_fechar(), public.munck_agendar(jsonb), public.munck_cancelar_agendamento(uuid, text),
  public.munck_registrar_apontamento(jsonb), public.munck_corrigir_apontamento(uuid, jsonb), public.munck_cancelar_apontamento(uuid, text),
  public.munck_definir_valor(uuid, numeric), public.munck_fechar_pacote(uuid[], jsonb), public.munck_pacotes_listar() to authenticated;

-- Ajuste da decisão 149: a descrição de "feito parcial" arredondava (to_char com # não vale no Postgres).
create or replace function public.prod_apontar(p_peca uuid, p_quantidade numeric) returns void
language plpgsql security definer set search_path = public as $$
declare p prod_pecas; v_total numeric;
begin
  select * into p from prod_pecas where id = p_peca and excluido_em is null for update;
  if not found then raise exception 'Peça não encontrada.'; end if;
  if not tem_permissao(p.setor, 'editar') then raise exception 'Sem permissão para marcar peças deste setor.'; end if;
  if p.status <> 'liberada' or p.destino <> 'interno' then raise exception 'A peça não está na fila.'; end if;
  if p_quantidade is null or p_quantidade <= 0 then raise exception 'Informe a quantidade feita.'; end if;
  v_total := least(p.quantidade, p.feito + p_quantidade);
  perform set_config('erp.rpc', 'on', true);
  update prod_pecas set feito = v_total, revisado = false,
    status = case when v_total >= p.quantidade then 'concluida' else 'liberada' end,
    concluida_em = case when v_total >= p.quantidade then now() else null end
  where id = p.id;
  perform set_config('erp.rpc', 'off', true);
  insert into prod_peca_eventos (peca_id, tipo, quantidade, descricao) values (p.id, 'feito', v_total - p.feito,
    case when v_total >= p.quantidade then 'Concluída' else 'Feito ' || num_br(v_total) || ' de ' || num_br(p.quantidade) end);
end $$;

-- Fecham o pacote: Gabriel e Pedro (o Fabiano ainda não tem login; o RH dá a permissão "Munck: aprovar" quando criar).
insert into public.usuario_permissoes (usuario_id, permissao_id, concedida)
select u.id, pm.id, true from usuarios u join permissoes pm on pm.modulo = 'munck' and pm.acao = 'aprovar'
where u.email in ('gabriel.alves@fabriacobrasil.com.br', 'pedro.vinicius@fabriacobrasil.com.br')
on conflict do nothing;
